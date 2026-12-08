// API › Revenue cycle › billing · helper · used by: Biller and Admin; Patient (bills, statements, autopay)
/**
 * Parsers for clearinghouse response files other than the 835:
 *   999   implementation acknowledgment (was our 837/270/276 file accepted?)
 *   277   claim status (277CA claim acknowledgment, or a response to a 276 inquiry)
 *   271   eligibility and benefits response (answer to a 270)
 */

export class X12Error extends Error {}

export type X12 = { segments: string[][]; component: string; type: string };

/** Splits an X12 interchange using the delimiters declared in its ISA segment. */
export function tokenize(raw: string): X12 {
  const text = raw.replace(/^﻿/, "").trimStart();
  if (!text.startsWith("ISA")) throw new X12Error("This isn't an X12 file: it should start with an ISA segment.");
  if (text.length < 106) throw new X12Error("The file is too short to be an X12 file.");
  const element = text[3];
  const component = text[104];
  const terminator = text[105];
  const segments = text
    .split(terminator)
    .map((segment) => segment.replace(/^[\r\n]+|[\r\n]+$/g, "").trim())
    .filter(Boolean)
    .map((segment) => segment.split(element));
  const st = segments.find((segment) => segment[0] === "ST");
  if (!st) throw new X12Error("No transaction set (ST) was found in the file.");
  return { segments, component, type: st[1] ?? "" };
}

const num = (value: string | undefined) => {
  const parsed = Number(value ?? "");
  return Number.isFinite(parsed) ? parsed : 0;
};
const dateOf = (value: string | undefined) => (value && /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` : null);

/* ---------- 999 ---------- */

export type Ack999 = {
  /** Group control number of the file being acknowledged (AK1-02). */
  groupControlNumber: string;
  functionalCode: string;
  /** A accepted, E accepted with errors, P partially accepted, R rejected (AK9-01). */
  status: "A" | "E" | "P" | "R";
  transactions: Array<{ setControlNumber: string; status: string; errors: string[] }>;
};

const IK5_TEXT: Record<string, string> = { A: "Accepted", E: "Accepted with errors", R: "Rejected", M: "Rejected (message authentication)", W: "Rejected (assurance failed)", X: "Rejected (content could not be analyzed)" };

export function parse999(x12: X12): Ack999 {
  const ak1 = x12.segments.find((segment) => segment[0] === "AK1");
  const ak9 = x12.segments.find((segment) => segment[0] === "AK9");
  if (!ak1 || !ak9) throw new X12Error("The 999 has no AK1/AK9 segments.");
  const transactions: Ack999["transactions"] = [];
  let current: Ack999["transactions"][number] | null = null;
  for (const segment of x12.segments) {
    if (segment[0] === "AK2") {
      current = { setControlNumber: segment[2] ?? "", status: "", errors: [] };
      transactions.push(current);
    } else if (segment[0] === "IK3" && current) {
      current.errors.push(`Segment ${segment[1]} at position ${segment[2]}${segment[4] ? ` (error ${segment[4]})` : ""}`);
    } else if (segment[0] === "IK4" && current) {
      current.errors.push(`Element ${segment[1]}${segment[3] ? ` (error ${segment[3]})` : ""}${segment[4] ? `: "${segment[4]}"` : ""}`);
    } else if (segment[0] === "IK5" && current) {
      current.status = IK5_TEXT[segment[1]] ?? segment[1];
    }
  }
  return { groupControlNumber: ak1[2] ?? "", functionalCode: ak1[1] ?? "", status: (ak9[1] as Ack999["status"]) ?? "R", transactions };
}

/* ---------- 277 / 277CA ---------- */

/** STC01-1 claim status category codes (the ones that drive our claim status). */
export const STATUS_CATEGORY: Record<string, { text: string; outcome: "ACKNOWLEDGED" | "REJECTED" | "IN_ADJUDICATION" | "FINALIZED_PAID" | "FINALIZED_DENIED" | "INFO" }> = {
  A0: { text: "Forwarded to another entity", outcome: "ACKNOWLEDGED" },
  A1: { text: "Received", outcome: "ACKNOWLEDGED" },
  A2: { text: "Accepted into the adjudication system", outcome: "ACKNOWLEDGED" },
  A3: { text: "Returned as unprocessable", outcome: "REJECTED" },
  A4: { text: "Not found", outcome: "REJECTED" },
  A5: { text: "Split claim", outcome: "INFO" },
  A6: { text: "Rejected for missing information", outcome: "REJECTED" },
  A7: { text: "Rejected for invalid information", outcome: "REJECTED" },
  A8: { text: "Rejected for relational field in error", outcome: "REJECTED" },
  P0: { text: "Pending: adjudication or payment cycle", outcome: "IN_ADJUDICATION" },
  P1: { text: "Pending: in process", outcome: "IN_ADJUDICATION" },
  P2: { text: "Pending: payer review", outcome: "IN_ADJUDICATION" },
  P3: { text: "Pending: requested information not received", outcome: "IN_ADJUDICATION" },
  P4: { text: "Pending: patient requested information", outcome: "IN_ADJUDICATION" },
  P5: { text: "Pending: payer administrative or system hold", outcome: "IN_ADJUDICATION" },
  F0: { text: "Finalized", outcome: "INFO" },
  F1: { text: "Finalized: payment", outcome: "FINALIZED_PAID" },
  F2: { text: "Finalized: denial", outcome: "FINALIZED_DENIED" },
  F3: { text: "Finalized: revised", outcome: "INFO" },
  F3F: { text: "Finalized: forwarded", outcome: "INFO" },
  F4: { text: "Finalized: adjudication complete, no payment forthcoming", outcome: "FINALIZED_DENIED" },
  E0: { text: "Response not possible: error on submitted request", outcome: "INFO" },
  E1: { text: "Response not possible: system status", outcome: "INFO" },
  E2: { text: "Information holder not responding", outcome: "INFO" },
  R0: { text: "Request for additional information: general", outcome: "IN_ADJUDICATION" },
  R1: { text: "Request for additional information: entity requests", outcome: "IN_ADJUDICATION" },
  R3: { text: "Request for additional information: claim/line", outcome: "IN_ADJUDICATION" },
  R4: { text: "Request for additional information: documentation", outcome: "IN_ADJUDICATION" },
};

export type ClaimStatus277 = {
  /** TRN02 at the claim level: the claim number we sent (CLM01). */
  claimNumber: string;
  payerClaimNumber: string | null;
  category: string;
  statusCode: string;
  statusText: string;
  outcome: (typeof STATUS_CATEGORY)[string]["outcome"];
  effectiveDate: string | null;
  chargeAmount: number;
  paidAmount: number;
};

/** Reads claim-level STC segments, each tied to the TRN (patient control number) above it. */
export function parse277(x12: X12): ClaimStatus277[] {
  const out: ClaimStatus277[] = [];
  let claimNumber: string | null = null;
  let payerClaimNumber: string | null = null;
  let level = "";
  let pending: ClaimStatus277 | null = null;
  for (const segment of x12.segments) {
    const id = segment[0];
    if (id === "HL") {
      level = segment[3] ?? "";
      claimNumber = null;
      payerClaimNumber = null;
      pending = null;
    } else if (id === "TRN" && segment[1] === "2") {
      claimNumber = segment[2] ?? null;
    } else if (id === "REF" && (segment[1] === "1K" || segment[1] === "D9") && pending) {
      if (segment[1] === "1K") pending.payerClaimNumber = segment[2] ?? null;
    } else if (id === "REF" && segment[1] === "1K") {
      payerClaimNumber = segment[2] ?? null;
    } else if (id === "STC" && claimNumber && (level === "PT" || level === "22" || level === "23" || level === "")) {
      const [category = "", code = ""] = (segment[1] ?? "").split(x12.component);
      const known = STATUS_CATEGORY[category];
      pending = {
        claimNumber,
        payerClaimNumber,
        category,
        statusCode: code,
        statusText: known ? `${known.text}${code ? ` (status ${code})` : ""}` : `Status ${category}${code ? `:${code}` : ""}`,
        outcome: known?.outcome ?? "INFO",
        effectiveDate: dateOf(segment[2]),
        chargeAmount: num(segment[4]),
        paidAmount: num(segment[5]),
      };
      out.push(pending);
    }
  }
  return out;
}

/* ---------- 271 ---------- */

export type Eligibility271 = {
  /** TRN02 we put on the 270 (the policy id), when the payer echoes it. */
  trace: string | null;
  memberId: string | null;
  lastName: string | null;
  firstName: string | null;
  /** Active, inactive, or unknown when the payer couldn't find the member (AAA). */
  status: "ACTIVE" | "INACTIVE" | "NOT_FOUND" | "UNKNOWN";
  planName: string | null;
  groupNumber: string | null;
  copay: number | null;
  coinsurancePercent: number | null;
  deductible: number | null;
  deductibleRemaining: number | null;
  outOfPocketRemaining: number | null;
  rejections: string[];
  coverageStart: string | null;
  coverageEnd: string | null;
};

const AAA_TEXT: Record<string, string> = {
  "15": "Required application data missing",
  "41": "Authorization/access restrictions",
  "42": "Unable to respond at current time",
  "43": "Invalid/missing provider identification",
  "56": "Inappropriate date",
  "57": "Invalid/missing date(s) of service",
  "58": "Invalid/missing date of birth",
  "71": "Patient birth date does not match that for the patient on the database",
  "72": "Invalid/missing subscriber/insured ID",
  "73": "Invalid/missing subscriber/insured name",
  "75": "Subscriber/insured not found",
  "76": "Duplicate subscriber/insured ID number",
};

/**
 * Reads each subscriber (or dependent) loop: EB segments give coverage and benefits.
 * Only "in network, individual, health plan (30)" amounts are summarized; the full
 * response stays available in the stored file.
 */
export function parse271(x12: X12): Eligibility271[] {
  const out: Eligibility271[] = [];
  let current: Eligibility271 | null = null;
  let lastEb: string[] | null = null;
  const start = (): Eligibility271 => ({
    trace: null, memberId: null, lastName: null, firstName: null, status: "UNKNOWN", planName: null, groupNumber: null,
    copay: null, coinsurancePercent: null, deductible: null, deductibleRemaining: null, outOfPocketRemaining: null,
    rejections: [], coverageStart: null, coverageEnd: null,
  });

  for (const segment of x12.segments) {
    const id = segment[0];
    if (id === "HL" && (segment[3] === "22" || segment[3] === "23")) {
      // A dependent loop (23) refines the subscriber loop above it.
      if (segment[3] === "22" || !current) {
        current = start();
        out.push(current);
      }
      lastEb = null;
    } else if (!current) {
      continue;
    } else if (id === "TRN" && segment[1] === "2") {
      current.trace = segment[2] ?? null;
    } else if (id === "NM1" && (segment[1] === "IL" || segment[1] === "03")) {
      current.lastName = segment[3] ?? current.lastName;
      current.firstName = segment[4] ?? current.firstName;
      if (segment[8] === "MI" && segment[9]) current.memberId = segment[9];
    } else if (id === "REF" && segment[1] === "6P") {
      current.groupNumber = segment[2] ?? null;
      if (segment[3]) current.planName = segment[3];
    } else if (id === "AAA" && segment[1] === "N") {
      current.rejections.push(AAA_TEXT[segment[3]] ?? `Rejection ${segment[3]}`);
      if (segment[3] === "75" || segment[3] === "72" || segment[3] === "73") current.status = "NOT_FOUND";
    } else if (id === "DTP" && lastEb === null && (segment[1] === "346" || segment[1] === "356" || segment[1] === "291")) {
      const value = segment[3] ?? "";
      const [from, to] = value.includes("-") ? value.split("-") : [value, ""];
      current.coverageStart ??= dateOf(from);
      if (to) current.coverageEnd = dateOf(to);
    } else if (id === "EB") {
      lastEb = segment;
      const info = segment[1];
      const serviceTypes = (segment[3] ?? "").split(x12.component);
      const timePeriod = segment[6];
      const amountValue = segment[7];
      const percent = segment[8];
      const inNetwork = segment[12] !== "N";
      const individual = !segment[2] || segment[2] === "IND";
      const general = !segment[3] || serviceTypes.includes("30");
      if (info === "1") current.status = "ACTIVE";
      else if (info === "6" || info === "7" || info === "8" || info === "V") current.status = current.status === "ACTIVE" ? "ACTIVE" : "INACTIVE";
      if (segment[5] && !current.planName) current.planName = segment[5];
      if (!inNetwork || !individual) continue;
      if (info === "B" && amountValue && (general || serviceTypes.includes("98")) && current.copay === null) current.copay = num(amountValue);
      if (info === "A" && percent && general && current.coinsurancePercent === null) current.coinsurancePercent = Math.round(num(percent) * 100);
      if (info === "C" && amountValue && general) {
        // Time period 29 = remaining; 23/22/24 = calendar year / service year / contract total.
        if (timePeriod === "29") current.deductibleRemaining = num(amountValue);
        else if (current.deductible === null) current.deductible = num(amountValue);
      }
      if (info === "G" && amountValue && general && timePeriod === "29") current.outOfPocketRemaining = num(amountValue);
    }
  }
  return out;
}
