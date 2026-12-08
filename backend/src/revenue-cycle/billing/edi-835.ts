// API › Revenue cycle › billing · helper · used by: Biller and Admin; Patient (bills, statements, autopay)
/**
 * Parses an ANSI X12 5010 835 (health care claim payment/advice) file: the electronic
 * remittance advice (ERA) payers and clearinghouses such as Office Ally send back.
 * A file may hold several remittances (one per ST/BPR); each is returned separately.
 */

export type Adjustment = { group: string; reason: string; amount: number };

export type RemitService = {
  code: string;
  modifiers: string[];
  charge: number;
  paid: number;
  units: number;
  adjustments: Adjustment[];
};

export type RemitClaim = {
  /** CLP01: the patient control number we sent in CLM01 (our claim number). */
  claimNumber: string;
  /** CLP02: 1 processed as primary, 2 secondary, 3 tertiary, 4 denied, 19-21 forwarded, 22 reversal, 23 not our claim. */
  statusCode: string;
  charge: number;
  paid: number;
  patientResponsibility: number;
  payerClaimNumber: string | null;
  patientName: string | null;
  /** Claim-level plus service-level adjustments. */
  adjustments: Adjustment[];
  /** Only the adjustments made to the whole claim (not to one service line). */
  claimAdjustments: Adjustment[];
  services: RemitService[];
};

export type Remittance = {
  payerName: string;
  payerIdentifier: string | null;
  payeeName: string | null;
  payeeNpi: string | null;
  traceNumber: string;
  /** EFT (ACH), CHECK, NONE (no payment, e.g. all denials), or OTHER. */
  paymentMethod: "EFT" | "CHECK" | "NONE" | "OTHER";
  paymentDate: string | null;
  totalPaid: number;
  claims: RemitClaim[];
  /** PLB provider-level adjustments (interest, recoupments, forwarding balances). */
  providerAdjustments: Array<{ reason: string; reference: string; amount: number }>;
};

export class Edi835Error extends Error {}

const num = (value: string | undefined) => {
  const parsed = Number(value ?? "");
  return Number.isFinite(parsed) ? parsed : 0;
};

const dateOf = (value: string | undefined) => (value && /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` : null);

/** Reads CAS: group, then up to six reason/amount/quantity triples. */
function casAdjustments(elements: string[]): Adjustment[] {
  const group = elements[1];
  const out: Adjustment[] = [];
  for (let index = 2; index + 1 < elements.length; index += 3) {
    const reason = elements[index];
    if (!reason) continue;
    out.push({ group, reason, amount: num(elements[index + 1]) });
  }
  return out;
}

export function parse835(raw: string): Remittance[] {
  const text = raw.replace(/^﻿/, "").trimStart();
  if (!text.startsWith("ISA")) throw new Edi835Error("This isn't an X12 file: it should start with an ISA segment.");
  if (text.length < 106) throw new Edi835Error("The file is too short to be an 835.");
  // ISA is fixed width: element separator at 3, component separator at 104, segment terminator at 105.
  const elementSep = text[3];
  const componentSep = text[104];
  const segmentTerm = text[105];
  const segments = text
    .split(segmentTerm)
    .map((segment) => segment.replace(/^[\r\n]+|[\r\n]+$/g, "").trim())
    .filter(Boolean)
    .map((segment) => segment.split(elementSep));

  const st = segments.find((segment) => segment[0] === "ST");
  if (!st || st[1] !== "835") throw new Edi835Error(`This is an X12 ${st?.[1] ?? "unknown"} file, not an 835 remittance.`);

  const remittances: Remittance[] = [];
  let current: Remittance | null = null;
  let claim: RemitClaim | null = null;
  let service: RemitService | null = null;
  let n1Context: string | null = null;

  for (const e of segments) {
    switch (e[0]) {
      case "ST":
        current = {
          payerName: "", payerIdentifier: null, payeeName: null, payeeNpi: null,
          traceNumber: "", paymentMethod: "OTHER", paymentDate: null, totalPaid: 0, claims: [], providerAdjustments: [],
        };
        remittances.push(current);
        claim = null;
        service = null;
        break;
      case "BPR":
        if (!current) break;
        current.totalPaid = num(e[2]);
        current.paymentMethod = e[4] === "ACH" ? "EFT" : e[4] === "CHK" ? "CHECK" : e[4] === "NON" ? "NONE" : "OTHER";
        current.paymentDate = dateOf(e[16]);
        break;
      case "TRN":
        if (current && e[1] === "1") current.traceNumber = e[2] ?? "";
        break;
      case "N1":
        n1Context = e[1];
        if (!current) break;
        if (e[1] === "PR") {
          current.payerName = e[2] ?? "";
          if (e[4]) current.payerIdentifier = e[4];
        }
        if (e[1] === "PE") {
          current.payeeName = e[2] ?? null;
          if (e[3] === "XX") current.payeeNpi = e[4] ?? null;
        }
        break;
      case "REF":
        // Payer identification (REF*2U) under the payer N1.
        if (current && n1Context === "PR" && e[1] === "2U" && !current.payerIdentifier) current.payerIdentifier = e[2] ?? null;
        break;
      case "CLP":
        if (!current) break;
        claim = {
          claimNumber: e[1] ?? "",
          statusCode: e[2] ?? "",
          charge: num(e[3]),
          paid: num(e[4]),
          patientResponsibility: num(e[5]),
          payerClaimNumber: e[7] || null,
          patientName: null,
          adjustments: [],
          claimAdjustments: [],
          services: [],
        };
        current.claims.push(claim);
        service = null;
        break;
      case "NM1":
        if (claim && e[1] === "QC") claim.patientName = [e[4], e[3]].filter(Boolean).join(" ") || null;
        break;
      case "SVC": {
        if (!claim) break;
        const composite = (e[1] ?? "").split(componentSep);
        service = {
          code: composite[1] ?? "",
          modifiers: composite.slice(2).filter(Boolean),
          charge: num(e[2]),
          paid: num(e[3]),
          units: num(e[5]) || 1,
          adjustments: [],
        };
        claim.services.push(service);
        break;
      }
      case "CAS": {
        const adjustments = casAdjustments(e);
        if (service) service.adjustments.push(...adjustments);
        else if (claim) claim.adjustments.push(...adjustments);
        break;
      }
      case "PLB":
        if (!current) break;
        for (let index = 3; index + 1 < e.length; index += 2) {
          if (!e[index]) continue;
          const [reason, reference] = e[index].split(componentSep);
          current.providerAdjustments.push({ reason: reason ?? "", reference: reference ?? "", amount: num(e[index + 1]) });
        }
        break;
      case "SE":
        claim = null;
        service = null;
        break;
      default:
        break;
    }
  }

  for (const remittance of remittances) {
    if (!remittance.traceNumber) throw new Edi835Error("A remittance in the file has no check or EFT trace number (TRN).");
    for (const remitClaim of remittance.claims) {
      remitClaim.claimAdjustments = remitClaim.adjustments;
      // Service-level adjustments roll up to the claim so totals are in one place.
      remitClaim.adjustments = [...remitClaim.adjustments, ...remitClaim.services.flatMap((svc) => svc.adjustments)];
    }
  }
  if (!remittances.length) throw new Edi835Error("No remittances were found in the file.");
  return remittances;
}

/** Totals for one remitted claim: what's patient responsibility vs. other adjustments. */
export function summarizeAdjustments(claim: RemitClaim) {
  const pr = claim.adjustments.filter((adjustment) => adjustment.group === "PR").reduce((total, adjustment) => total + adjustment.amount, 0);
  const other = claim.adjustments.filter((adjustment) => adjustment.group !== "PR");
  const otherTotal = other.reduce((total, adjustment) => total + adjustment.amount, 0);
  // Group with the largest amount, used as the allocation's headline group/reason.
  const main = [...other].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0] ?? null;
  return {
    patientResponsibility: round(pr || claim.patientResponsibility),
    adjustment: round(otherTotal),
    adjustmentGroup: main?.group ?? null,
    adjustmentReason: main?.reason ?? null,
  };
}

export const round = (value: number) => Math.round(value * 100) / 100;
