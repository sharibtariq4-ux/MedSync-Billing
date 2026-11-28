import type { ClaimFormView } from "./claim-form";

/**
 * Builds an ANSI X12 5010 837P (professional claim) file, the format clearinghouses
 * such as Office Ally accept for upload or SFTP. One interchange, one transaction set,
 * one billing provider, any number of claims.
 *
 * Includes taxonomy codes (PRV), the referring provider (2310A) and drug NDCs (2410)
 * when they're recorded. Situational segments we don't have data for (ambulance,
 * vision, spinal manipulation details) are left out rather than guessed.
 */

export type Envelope = {
  submitterId: string;
  submitterName: string;
  contactName: string;
  contactPhone: string;
  receiverId: string;
  receiverName: string;
  controlNumber: number;
  production: boolean;
  now?: Date;
};

export const SEQUENCE_CODE: Record<string, string> = { PRIMARY: "P", SECONDARY: "S", TERTIARY: "T" };

/** SBR09 claim filing indicator from our payer type. */
export const FILING_INDICATOR: Record<string, string> = {
  COMMERCIAL: "CI",
  MEDICARE: "MB",
  MEDICAID: "MC",
  OTHER_GOVERNMENT: "OF",
  WORKERS_COMP: "WC",
  OTHER: "ZZ",
};

/** Upper-case and strip X12 delimiters so free text can't break the file. */
export function clean(value: string | number | null | undefined, max = 60): string {
  return String(value ?? "")
    .toUpperCase()
    .replace(/[*~:^\r\n]/g, " ")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export const digits = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "");
export const pad = (value: string, length: number) => value.padEnd(length, " ").slice(0, length);
export const ymd = (date: Date) => date.toISOString().slice(0, 10).replace(/-/g, "");
export const hm = (date: Date) => date.toISOString().slice(11, 16).replace(":", "");
export const icd = (code: string) => code.replace(/\./g, "").toUpperCase();
export const money = (value: string | number) => {
  const fixed = Number(value).toFixed(2);
  // X12 drops trailing zeros: 100.00 -> 100, 12.50 -> 12.5
  return fixed.replace(/\.?0+$/, "") || "0";
};

export type EdiProblem = { claimNumber: string; message: string };

/** Data an 837P can't be sent without. Returned as readable problems instead of a bad file. */
export function check837(claim: ClaimFormView): string[] {
  const problems: string[] = [];
  const bp = claim.billingProvider;
  if (!bp.npi) problems.push("The practice's billing NPI is missing.");
  if (!digits(bp.taxId)) problems.push("The practice's tax ID is missing.");
  if (!bp.address || !bp.city || !bp.region || !bp.postalCode) problems.push("The practice's billing address is incomplete.");
  if (!claim.payer.payerCode) problems.push(`${claim.payer.name} has no electronic payer ID (Billing configuration).`);
  if (!claim.insured.memberId) problems.push("The insurance member ID is missing.");
  if (!claim.patient.dateOfBirth) problems.push("The patient's date of birth is missing.");
  if (!claim.patient.address || !claim.patient.city || !claim.patient.region || !claim.patient.postalCode) {
    problems.push("The patient's address is incomplete.");
  }
  if (!claim.renderingProvider.npi) problems.push("The rendering provider's NPI is missing.");
  if (!claim.diagnoses.length) problems.push("The claim has no diagnoses.");
  if (claim.referringProvider && digits(claim.referringProvider.npi).length !== 10) problems.push("The referring provider's NPI is missing.");
  for (const line of claim.lines) {
    if (line.ndc && (!line.ndc.quantity || !line.ndc.unit)) problems.push(`Line ${line.lineNumber}: the NDC needs a unit and quantity.`);
  }
  if (!claim.lines.length) problems.push("The claim has no service lines.");
  if (claim.payerSequence !== "PRIMARY" && !claim.otherInsurance) problems.push("The earlier payer's details are missing for this secondary claim.");
  return problems;
}

export function build837P(claims: ClaimFormView[], envelope: Envelope): string {
  const now = envelope.now ?? new Date();
  const control = String(envelope.controlNumber).padStart(9, "0");
  const groupControl = String(envelope.controlNumber);
  const sender = clean(envelope.submitterId, 15);
  const receiver = clean(envelope.receiverId, 15);

  const segments: string[] = [];
  const seg = (...elements: Array<string | number | null | undefined>) => {
    // Drop trailing empty elements, as X12 requires.
    const values = elements.map((element) => (element === null || element === undefined ? "" : String(element)));
    while (values.length > 1 && values[values.length - 1] === "") values.pop();
    segments.push(values.join("*"));
  };

  const isa = [
    "ISA", "00", pad("", 10), "00", pad("", 10),
    "ZZ", pad(sender, 15), "ZZ", pad(receiver, 15),
    ymd(now).slice(2), hm(now), "^", "00501", control, "0", envelope.production ? "P" : "T", ":",
  ].join("*");

  seg("GS", "HC", sender, receiver, ymd(now), hm(now), groupControl, "X", "005010X222A1");
  const stIndex = segments.length;
  seg("ST", "837", "0001", "005010X222A1");
  seg("BHT", "0019", "00", groupControl, ymd(now), hm(now), "CH");

  // 1000A submitter, 1000B receiver.
  seg("NM1", "41", "2", clean(envelope.submitterName), "", "", "", "", "46", sender);
  seg("PER", "IC", clean(envelope.contactName), "TE", digits(envelope.contactPhone) || "0000000000");
  seg("NM1", "40", "2", clean(envelope.receiverName), "", "", "", "", "46", receiver);

  // 2000A / 2010AA billing provider (taken from the first claim; all claims share the practice).
  const bp = claims[0].billingProvider;
  let hl = 1;
  seg("HL", hl, "", "20", "1");
  if (bp.taxonomy) seg("PRV", "BI", "PXC", clean(bp.taxonomy, 10));
  seg("NM1", "85", "2", clean(bp.name), "", "", "", "", "XX", digits(bp.npi));
  seg("N3", clean(bp.address, 55));
  seg("N4", clean(bp.city, 30), clean(bp.region, 2), digits(bp.postalCode).slice(0, 9));
  seg("REF", "EI", digits(bp.taxId));
  const billingHl = hl;

  for (const claim of claims) {
    const self = claim.insured.relationship === "18";
    const sequence = SEQUENCE_CODE[claim.payerSequence] ?? "P";
    const filing = FILING_INDICATOR[claim.payer.type ?? "COMMERCIAL"] ?? "CI";

    // 2000B subscriber.
    hl += 1;
    const subscriberHl = hl;
    seg("HL", subscriberHl, billingHl, "22", self ? "0" : "1");
    seg("SBR", sequence, self ? "18" : "", clean(claim.insured.groupNumber, 50), self ? "" : clean(claim.insured.planName, 60), "", "", "", "", filing);
    seg("NM1", "IL", "1", clean(claim.insured.lastName || claim.patient.lastName), clean(claim.insured.firstName || claim.patient.firstName, 35), "", "", "", "MI", clean(claim.insured.memberId, 80));
    if (self) {
      seg("N3", clean(claim.patient.address, 55));
      seg("N4", clean(claim.patient.city, 30), clean(claim.patient.region, 2), digits(claim.patient.postalCode).slice(0, 9));
      seg("DMG", "D8", claim.patient.dateOfBirth ? ymd(new Date(claim.patient.dateOfBirth)) : "", claim.patient.sex);
    }
    seg("NM1", "PR", "2", clean(claim.payer.name), "", "", "", "", "PI", clean(claim.payer.payerCode, 80));

    // 2000C patient, when the patient isn't the subscriber.
    if (!self) {
      hl += 1;
      seg("HL", hl, subscriberHl, "23", "0");
      seg("PAT", claim.insured.relationship);
      seg("NM1", "QC", "1", clean(claim.patient.lastName), clean(claim.patient.firstName, 35));
      seg("N3", clean(claim.patient.address, 55));
      seg("N4", clean(claim.patient.city, 30), clean(claim.patient.region, 2), digits(claim.patient.postalCode).slice(0, 9));
      seg("DMG", "D8", claim.patient.dateOfBirth ? ymd(new Date(claim.patient.dateOfBirth)) : "", claim.patient.sex);
    }

    // 2300 claim.
    const pos = claim.lines[0]?.placeOfService ?? "11";
    seg("CLM", clean(claim.claimNumber, 38), money(claim.totalCharges), "", "", `${pos}:B:${claim.frequencyCode}`, "Y", "A", "Y", "Y");
    for (const attachment of claim.attachments) {
      // Attachment sent electronically (EL) under its control number (AC).
      seg("PWK", clean(attachment.reportType, 2), "EL", "", "", "AC", clean(attachment.id, 50));
    }
    if (claim.frequencyCode === "7" && claim.payerClaimNumber) seg("REF", "F8", clean(claim.payerClaimNumber, 50));
    if (claim.priorAuthNumber) seg("REF", "G1", clean(claim.priorAuthNumber, 50));
    seg(
      "HI",
      ...claim.diagnoses.slice(0, 12).map((diagnosis, index) => `${index === 0 ? "ABK" : "ABF"}:${icd(diagnosis.code)}`),
    );

    // 2310A referring provider (box 17). Ordering/supervising use their own qualifiers.
    if (claim.referringProvider) {
      const referring = splitPerson(claim.referringProvider.name);
      seg("NM1", clean(claim.referringProvider.qualifier, 2) || "DN", "1", clean(referring.last), clean(referring.first, 35), "", "", "", "XX", digits(claim.referringProvider.npi));
    }

    // 2310B rendering provider.
    const rendering = splitPerson(claim.renderingProvider.name);
    seg("NM1", "82", "1", clean(rendering.last), clean(rendering.first, 35), "", "", "", "XX", digits(claim.renderingProvider.npi));
    if (claim.renderingProvider.taxonomy) seg("PRV", "PE", "PXC", clean(claim.renderingProvider.taxonomy, 10));

    // 2320 / 2330 other payer (coordination of benefits) for secondary and tertiary claims.
    const cob = claim.otherInsurance;
    if (cob) {
      const otherSelf = (cob.relationship ?? "18") === "18";
      seg("SBR", SEQUENCE_CODE[cob.payerSequence] ?? "P", otherSelf ? "18" : "G8", clean(cob.groupNumber, 50), "", "", "", "", "", filing);
      const byGroup = new Map<string, Array<{ reason: string; amount: string }>>();
      for (const adjustment of cob.adjustments) {
        if (Number(adjustment.amount) === 0) continue;
        byGroup.set(adjustment.group, [...(byGroup.get(adjustment.group) ?? []), adjustment]);
      }
      for (const [group, rows] of byGroup) {
        // CAS carries up to six reason/amount pairs.
        seg("CAS", group, ...rows.slice(0, 6).flatMap((row) => [clean(row.reason, 5), money(row.amount), ""]));
      }
      seg("AMT", "D", money(cob.paid));
      seg("OI", "", "", "Y", "", "", "Y");
      const otherHolder = otherSelf ? { first: claim.patient.firstName, last: claim.patient.lastName } : splitPerson(cob.policyHolder ?? "");
      seg("NM1", "IL", "1", clean(otherHolder.last || claim.patient.lastName), clean(otherHolder.first || claim.patient.firstName, 35), "", "", "", "MI", clean(cob.memberId ?? "UNKNOWN", 80));
      seg("NM1", "PR", "2", clean(cob.payerName), "", "", "", "", "PI", clean(cob.payerCode ?? "UNKNOWN", 80));
      if (cob.paidDate) seg("DTP", "573", "D8", cob.paidDate.replace(/-/g, ""));
    }

    // 2400 service lines.
    claim.lines.forEach((line, index) => {
      const procedure = ["HC", clean(line.code, 48), ...line.modifiers.slice(0, 4).map((modifier) => clean(modifier, 2))].join(":");
      const pointers = line.pointers.slice(0, 4).map((letter) => String(letter.charCodeAt(0) - 64)).join(":");
      seg("LX", index + 1);
      seg("SV1", procedure, money(line.charge), "UN", money(line.units), line.placeOfService === pos ? "" : line.placeOfService, "", pointers);
      seg("DTP", "472", "D8", ymd(new Date(line.serviceDate)));
      // 2410 drug identification: NDC in 5-4-2 (N4) form with the quantity given.
      if (line.ndc?.quantity) {
        seg("LIN", "", "N4", clean(line.ndc.code, 11));
        seg("CTP", "", "", "", Number(line.ndc.quantity.toFixed(3)), clean(line.ndc.unit, 2));
      }
    });
  }

  const transactionCount = segments.length - stIndex + 1; // ST..SE inclusive
  seg("SE", transactionCount, "0001");
  seg("GE", "1", groupControl);
  seg("IEA", "1", control);
  return [isa, ...segments].join("~\n") + "~\n";
}

export function splitPerson(full: string): { first: string; last: string } {
  const value = full.replace(/^(dr\.?|doctor)\s+/i, "").replace(/,?\s+(md|do|np|pa|dds|phd|rn)\.?$/i, "").trim();
  if (value.includes(",")) {
    const [last, first] = value.split(",", 2).map((part) => part.trim());
    return { first: first ?? "", last };
  }
  const parts = value.split(/\s+/);
  return parts.length === 1 ? { first: "", last: parts[0] } : { first: parts.slice(0, -1).join(" "), last: parts[parts.length - 1] };
}
