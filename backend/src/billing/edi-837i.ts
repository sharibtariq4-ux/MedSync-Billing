import type { ClaimFormView } from "./claim-form";
import { check837, clean, digits, FILING_INDICATOR, hm, icd, money, pad, SEQUENCE_CODE, splitPerson, ymd, type Envelope } from "./edi-837";

/**
 * Builds an ANSI X12 5010 837I (institutional claim) file: the electronic UB-04, as
 * accepted by clearinghouses such as Office Ally. One interchange, one transaction
 * set, one billing provider (the facility), any number of claims.
 *
 * Situational loops we don't hold data for (DRG, ICD-10-PCS procedures, occurrence
 * spans, service facility other than the billing provider) are left out rather than guessed.
 */

/** Data an 837I can't be sent without, on top of what every claim needs. */
export function check837I(claim: ClaimFormView): string[] {
  // Same patient, payer and practice checks as the 837P. Ordering/supervising providers
  // are professional-claim roles, so only a referring provider is checked here.
  const referring = claim.referringProvider?.qualifier === "DN" ? claim.referringProvider : null;
  const problems = check837({ ...claim, referringProvider: referring });
  const details = claim.institutional;
  if (!details) return [...problems, "The institutional details (type of bill, statement period, patient status) are missing."];
  for (const line of claim.lines) {
    if (!line.revenueCode || !/^0\d{3}$/.test(line.revenueCode)) problems.push(`Line ${line.lineNumber}: a 4-digit revenue code is needed.`);
  }
  if (details.inpatient) {
    if (!details.admissionDate || !details.admissionHour) problems.push("The admission date and hour are missing (inpatient claim).");
    if (!details.admissionType || !details.admissionSource) problems.push("The admission type and point of origin are missing (inpatient claim).");
    if (!details.admittingDiagnosis) problems.push("The admitting diagnosis is missing (inpatient claim).");
  }
  return problems;
}

/** Room-and-board revenue codes (0100-0219) are billed in days (DA); everything else in units. */
const isAccommodation = (revenueCode: string) => /^0(1\d\d|20\d|21\d)$/.test(revenueCode);

/** Home health and hospice report the start of care as the admission date even though they're not inpatient. */
const START_OF_CARE_TYPES = ["32", "33", "34", "81", "82"];

export function build837I(claims: ClaimFormView[], envelope: Envelope): string {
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
  /** An HI segment carries at most 12 code composites. */
  const hi = (composites: string[]) => {
    for (let start = 0; start < composites.length; start += 12) seg("HI", ...composites.slice(start, start + 12));
  };

  const isa = [
    "ISA", "00", pad("", 10), "00", pad("", 10),
    "ZZ", pad(sender, 15), "ZZ", pad(receiver, 15),
    ymd(now).slice(2), hm(now), "^", "00501", control, "0", envelope.production ? "P" : "T", ":",
  ].join("*");

  seg("GS", "HC", sender, receiver, ymd(now), hm(now), groupControl, "X", "005010X223A2");
  const stIndex = segments.length;
  seg("ST", "837", "0001", "005010X223A2");
  seg("BHT", "0019", "00", groupControl, ymd(now), hm(now), "CH");

  // 1000A submitter, 1000B receiver.
  seg("NM1", "41", "2", clean(envelope.submitterName), "", "", "", "", "46", sender);
  seg("PER", "IC", clean(envelope.contactName), "TE", digits(envelope.contactPhone) || "0000000000");
  seg("NM1", "40", "2", clean(envelope.receiverName), "", "", "", "", "46", receiver);

  // 2000A / 2010AA billing provider: the facility.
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
    const details = claim.institutional;
    if (!details) throw new Error(`Claim ${claim.claimNumber} has no institutional details.`);
    const self = claim.insured.relationship === "18";
    const sequence = SEQUENCE_CODE[claim.payerSequence] ?? "P";
    // Medicare files institutional claims as Part A (MA).
    const filing = claim.payer.type === "MEDICARE" ? "MA" : FILING_INDICATOR[claim.payer.type ?? "COMMERCIAL"] ?? "CI";

    // 2000B subscriber.
    hl += 1;
    const subscriberHl = hl;
    seg("HL", subscriberHl, billingHl, "22", self ? "0" : "1");
    const group = clean(claim.insured.groupNumber, 50);
    seg("SBR", sequence, self ? "18" : "", group, group ? "" : clean(claim.insured.planName, 60), "", "", "", "", filing);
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

    // 2300 claim: facility type code : A : frequency, then assignment, benefits and release of information.
    seg("CLM", clean(claim.claimNumber, 38), money(claim.totalCharges), "", "", `${details.facilityCode}:A:${claim.frequencyCode}`, "", "A", "Y", "Y");
    if (details.inpatient && details.dischargeHour) seg("DTP", "096", "TM", `${details.dischargeHour}00`);
    seg("DTP", "434", "RD8", `${details.statementFrom.replace(/-/g, "")}-${details.statementTo.replace(/-/g, "")}`);
    if (details.admissionDate && (details.inpatient || START_OF_CARE_TYPES.includes(details.facilityCode))) {
      const day = details.admissionDate.replace(/-/g, "");
      if (details.admissionHour) seg("DTP", "435", "DT", `${day}${details.admissionHour}00`);
      else seg("DTP", "435", "D8", day);
    }
    seg("CL1", details.admissionType ?? "", details.admissionSource ?? "", details.patientStatus);
    for (const attachment of claim.attachments) {
      seg("PWK", clean(attachment.reportType, 2), "EL", "", "", "AC", clean(attachment.id, 50));
    }
    if (claim.frequencyCode === "7" && claim.payerClaimNumber) seg("REF", "F8", clean(claim.payerClaimNumber, 50));
    if (claim.priorAuthNumber) seg("REF", "G1", clean(claim.priorAuthNumber, 50));

    // Diagnoses: principal, admitting, reasons for visit, then the others (up to 24).
    const [principal, ...others] = claim.diagnoses;
    if (principal) seg("HI", `ABK:${icd(principal.code)}`);
    if (details.admittingDiagnosis) seg("HI", `ABJ:${icd(details.admittingDiagnosis)}`);
    if (details.reasonForVisit.length) seg("HI", ...details.reasonForVisit.slice(0, 3).map((code) => `APR:${icd(code)}`));
    hi(others.slice(0, 24).map((diagnosis) => `ABF:${icd(diagnosis.code)}`));
    // Occurrence (UB-04 31-34), value (39-41) and condition (18-28) codes.
    hi(details.occurrenceCodes.map((row) => `BH:${clean(row.code, 2)}:D8:${row.date.replace(/-/g, "")}`));
    hi(details.valueCodes.map((row) => `BE:${clean(row.code, 2)}:::${money(row.amount)}`));
    hi(details.conditionCodes.map((code) => `BG:${clean(code, 2)}`));

    // 2310A attending provider: the clinician on the visit.
    const attending = splitPerson(claim.renderingProvider.name);
    seg("NM1", "71", "1", clean(attending.last), clean(attending.first, 35), "", "", "", "XX", digits(claim.renderingProvider.npi));
    if (claim.renderingProvider.taxonomy) seg("PRV", "AT", "PXC", clean(claim.renderingProvider.taxonomy, 10));
    // 2310B operating physician.
    if (details.operatingProvider) {
      const operating = splitPerson(details.operatingProvider.name);
      seg("NM1", "72", "1", clean(operating.last), clean(operating.first, 35), "", "", "", "XX", digits(details.operatingProvider.npi));
    }
    // 2310F referring provider.
    if (claim.referringProvider?.qualifier === "DN") {
      const referring = splitPerson(claim.referringProvider.name);
      seg("NM1", "DN", "1", clean(referring.last), clean(referring.first, 35), "", "", "", "XX", digits(claim.referringProvider.npi));
    }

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
      for (const [groupCode, rows] of byGroup) {
        seg("CAS", groupCode, ...rows.slice(0, 6).flatMap((row) => [clean(row.reason, 5), money(row.amount), ""]));
      }
      seg("AMT", "D", money(cob.paid));
      seg("OI", "", "", "Y", "", "", "Y");
      const otherHolder = otherSelf ? { first: claim.patient.firstName, last: claim.patient.lastName } : splitPerson(cob.policyHolder ?? "");
      seg("NM1", "IL", "1", clean(otherHolder.last || claim.patient.lastName), clean(otherHolder.first || claim.patient.firstName, 35), "", "", "", "MI", clean(cob.memberId ?? "UNKNOWN", 80));
      seg("NM1", "PR", "2", clean(cob.payerName), "", "", "", "", "PI", clean(cob.payerCode ?? "UNKNOWN", 80));
      if (cob.paidDate) seg("DTP", "573", "D8", cob.paidDate.replace(/-/g, ""));
    }

    // 2400 service lines: revenue code, CPT/HCPCS with modifiers, charge, unit basis, quantity.
    claim.lines.forEach((line, index) => {
      const revenue = clean(line.revenueCode, 4);
      const days = isAccommodation(revenue);
      const procedure = line.code && !days ? ["HC", clean(line.code, 48), ...line.modifiers.slice(0, 4).map((modifier) => clean(modifier, 2))].join(":") : "";
      seg("LX", index + 1);
      seg("SV2", revenue, procedure, money(line.charge), days ? "DA" : "UN", money(line.units));
      // Outpatient claims report each line's date of service.
      if (!details.inpatient) seg("DTP", "472", "D8", ymd(new Date(line.serviceDate)));
      // 2410 drug identification.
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
