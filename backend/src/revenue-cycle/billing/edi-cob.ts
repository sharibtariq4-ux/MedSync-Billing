// API › Revenue cycle › billing · helper · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: The other-payer parts of an electronic claim (coordination of benefits).
import type { ClaimFormView, CobDetails } from "./claim-form";
import { clean, FILING_INDICATOR, money, SEQUENCE_CODE, splitPerson } from "./edi-837";

type Segment = (...elements: Array<string | number | null | undefined>) => void;
type Row = { group: string; reason: string; amount: string };

/** The payers before this one, first payer first. */
export function earlierPayers(claim: ClaimFormView): CobDetails[] {
  const payers: CobDetails[] = [];
  for (let cob = claim.otherInsurance; cob; cob = cob.previous ?? null) payers.unshift(cob);
  return payers;
}

export const payerIdentifier = (cob: CobDetails) => clean(cob.payerCode ?? "UNKNOWN", 80);

/** CAS segments: one per group code, up to six reasons each. */
function adjustments(seg: Segment, rows: Row[]) {
  const byGroup = new Map<string, Row[]>();
  for (const row of rows) {
    if (Number(row.amount) === 0) continue;
    byGroup.set(row.group, [...(byGroup.get(row.group) ?? []), row]);
  }
  for (const [group, list] of byGroup) {
    for (let start = 0; start < list.length; start += 6) {
      seg("CAS", group, ...list.slice(start, start + 6).flatMap((row) => [clean(row.reason, 5), money(row.amount), ""]));
    }
  }
}

/** Loops 2320 / 2330: who paid before, how much, and its adjustments to the whole claim. */
export function otherPayerLoops(seg: Segment, claim: ClaimFormView, { institutional = false } = {}) {
  for (const cob of earlierPayers(claim)) {
    const self = (cob.relationship ?? "18") === "18";
    // The earlier payer's own type (not the payer this claim goes to). Claims made before it
    // was recorded use ZZ (mutually defined) instead of a guess. Medicare is MA on institutional claims.
    const own = cob.payerType ? FILING_INDICATOR[cob.payerType] ?? "ZZ" : "ZZ";
    const filing = institutional && own === "MB" ? "MA" : own;
    seg("SBR", SEQUENCE_CODE[cob.payerSequence] ?? "P", self ? "18" : "G8", clean(cob.groupNumber, 50), "", "", "", "", "", filing);
    adjustments(seg, cob.lines ? cob.claimAdjustments ?? [] : cob.adjustments);
    seg("AMT", "D", money(cob.paid));
    seg("OI", "", "", "Y", "", "", "Y");
    const holder = self ? { first: claim.patient.firstName, last: claim.patient.lastName } : splitPerson(cob.policyHolder ?? "");
    seg("NM1", "IL", "1", clean(holder.last || claim.patient.lastName), clean(holder.first || claim.patient.firstName, 35), "", "", "", "MI", clean(cob.memberId ?? "UNKNOWN", 80));
    seg("NM1", "PR", "2", clean(cob.payerName), "", "", "", "", "PI", payerIdentifier(cob));
    // With line detail, the payment date goes on each line instead.
    if (cob.paidDate && !cob.lines) seg("DTP", "573", "D8", cob.paidDate.replace(/-/g, ""));
  }
}

/** Loop 2430: what each earlier payer paid and adjusted on one service line. */
export function lineAdjudication(seg: Segment, claim: ClaimFormView, lineNumber: number, revenueCode = "") {
  for (const cob of earlierPayers(claim)) {
    const line = cob.lines?.find((row) => row.lineNumber === lineNumber);
    if (!line || !cob.paidDate) continue;
    const procedure = ["HC", clean(line.code, 48), ...line.modifiers.slice(0, 4).map((modifier) => clean(modifier, 2))].join(":");
    seg("SVD", payerIdentifier(cob), money(line.paid), procedure, revenueCode, money(line.units));
    adjustments(seg, line.adjustments);
    seg("DTP", "573", "D8", cob.paidDate.replace(/-/g, ""));
  }
}
