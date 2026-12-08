// API › Revenue cycle › billing · helper · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Writes eligibility (270) and claim status (276) request files.
import { clean, type Envelope } from "./edi-837";

/**
 * X12 5010 request files a clearinghouse such as Office Ally accepts in batch:
 *   270 (005010X279A1) eligibility and benefit inquiry
 *   276 (005010X212)   claim status inquiry
 * Requests are grouped by payer (one information-source loop per payer).
 */

const digits = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "");
const pad = (value: string, length: number) => value.padEnd(length, " ").slice(0, length);
const ymd = (date: Date) => date.toISOString().slice(0, 10).replace(/-/g, "");
const hm = (date: Date) => date.toISOString().slice(11, 16).replace(":", "");

type Practice = { name: string; npi: string; taxId: string };

export type EligibilityRequest = {
  /** Echoed back in the 271 (TRN02) so the answer finds its policy. */
  policyId: string;
  payerName: string;
  payerCode: string;
  memberId: string;
  firstName: string;
  lastName: string;
  dateOfBirth: Date | null;
  sex: "M" | "F" | "U";
  serviceDate: Date;
};

export type StatusRequest = {
  claimNumber: string;
  payerName: string;
  payerCode: string;
  payerClaimNumber: string | null;
  memberId: string;
  firstName: string;
  lastName: string;
  dateOfBirth: Date | null;
  sex: "M" | "F" | "U";
  totalCharges: string;
  serviceDate: Date;
};

function writer(envelope: Envelope, functional: "HS" | "HR", version: string) {
  const now = envelope.now ?? new Date();
  const control = String(envelope.controlNumber).padStart(9, "0");
  const group = String(envelope.controlNumber);
  const sender = clean(envelope.submitterId, 15);
  const receiver = clean(envelope.receiverId, 15);
  const segments: string[] = [];
  const seg = (...elements: Array<string | number | null | undefined>) => {
    const values = elements.map((element) => (element === null || element === undefined ? "" : String(element)));
    while (values.length > 1 && values[values.length - 1] === "") values.pop();
    segments.push(values.join("*"));
  };
  const isa = [
    "ISA", "00", pad("", 10), "00", pad("", 10), "ZZ", pad(sender, 15), "ZZ", pad(receiver, 15),
    ymd(now).slice(2), hm(now), "^", "00501", control, "0", envelope.production ? "P" : "T", ":",
  ].join("*");
  seg("GS", functional, sender, receiver, ymd(now), hm(now), group, "X", version);
  const stIndex = segments.length;
  return {
    seg,
    now,
    group,
    finish() {
      seg("SE", segments.length - stIndex + 1, "0001");
      seg("GE", "1", group);
      seg("IEA", "1", control);
      return [isa, ...segments].join("~\n") + "~\n";
    },
  };
}

function byPayer<T extends { payerCode: string; payerName: string }>(items: T[]) {
  const groups = new Map<string, { payerName: string; payerCode: string; items: T[] }>();
  for (const item of items) {
    const group = groups.get(item.payerCode) ?? { payerName: item.payerName, payerCode: item.payerCode, items: [] };
    group.items.push(item);
    groups.set(item.payerCode, group);
  }
  return [...groups.values()];
}

export function build270(requests: EligibilityRequest[], practice: Practice, envelope: Envelope): string {
  const w = writer(envelope, "HS", "005010X279A1");
  w.seg("ST", "270", "0001", "005010X279A1");
  w.seg("BHT", "0022", "13", w.group, ymd(w.now), hm(w.now));
  let hl = 0;
  // TRN03: "1" + the practice's 9-digit EIN identifies who originated the trace.
  const originator = `1${digits(practice.taxId).padStart(9, "0").slice(-9)}`;
  for (const payer of byPayer(requests)) {
    const source = ++hl;
    w.seg("HL", source, "", "20", "1");
    w.seg("NM1", "PR", "2", clean(payer.payerName), "", "", "", "", "PI", clean(payer.payerCode, 80));
    const receiver = ++hl;
    w.seg("HL", receiver, source, "21", "1");
    w.seg("NM1", "1P", "2", clean(practice.name), "", "", "", "", "XX", digits(practice.npi));
    for (const request of payer.items) {
      w.seg("HL", ++hl, receiver, "22", "0");
      w.seg("TRN", "1", clean(request.policyId, 50), originator);
      w.seg("NM1", "IL", "1", clean(request.lastName), clean(request.firstName, 35), "", "", "", "MI", clean(request.memberId, 80));
      if (request.dateOfBirth) w.seg("DMG", "D8", ymd(request.dateOfBirth), request.sex);
      w.seg("DTP", "291", "D8", ymd(request.serviceDate));
      w.seg("EQ", "30");
    }
  }
  return w.finish();
}

export function build276(requests: StatusRequest[], practice: Practice & { submitterId: string }, envelope: Envelope): string {
  const w = writer(envelope, "HR", "005010X212");
  w.seg("ST", "276", "0001", "005010X212");
  w.seg("BHT", "0010", "13", w.group, ymd(w.now), hm(w.now));
  let hl = 0;
  for (const payer of byPayer(requests)) {
    const source = ++hl;
    w.seg("HL", source, "", "20", "1");
    w.seg("NM1", "PR", "2", clean(payer.payerName), "", "", "", "", "PI", clean(payer.payerCode, 80));
    const receiver = ++hl;
    w.seg("HL", receiver, source, "21", "1");
    w.seg("NM1", "41", "2", clean(practice.name), "", "", "", "", "46", clean(practice.submitterId, 80));
    const provider = ++hl;
    w.seg("HL", provider, receiver, "19", "1");
    w.seg("NM1", "1P", "2", clean(practice.name), "", "", "", "", "XX", digits(practice.npi));
    for (const request of payer.items) {
      w.seg("HL", ++hl, provider, "22", "0");
      if (request.dateOfBirth) w.seg("DMG", "D8", ymd(request.dateOfBirth), request.sex);
      w.seg("NM1", "IL", "1", clean(request.lastName), clean(request.firstName, 35), "", "", "", "MI", clean(request.memberId, 80));
      w.seg("TRN", "1", clean(request.claimNumber, 50));
      if (request.payerClaimNumber) w.seg("REF", "1K", clean(request.payerClaimNumber, 50));
      w.seg("AMT", "T3", Number(request.totalCharges).toFixed(2).replace(/\.?0+$/, "") || "0");
      const day = ymd(request.serviceDate);
      w.seg("DTP", "472", "RD8", `${day}-${day}`);
    }
  }
  return w.finish();
}
