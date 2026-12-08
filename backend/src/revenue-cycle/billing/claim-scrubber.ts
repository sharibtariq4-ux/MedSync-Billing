// API › Revenue cycle › billing · helper · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: The built-in claim check (scrubber): finds missing or wrong data before a claim is sent.
import { CodingStatus, Prisma } from "@prisma/client";
import { isCptFormat, isHcpcsFormat, isModifierFormat, MAX_DIAGNOSES, MAX_MODIFIERS, MAX_POINTERS } from "../../clinical-care/encounters/code-format";
import { addDays, isoDate, isValidNpi, isValidTaxId, isValidTaxonomy, money, NDC_UNITS, sum, ZERO } from "./billing-rules";
import { institutionalProblems, type InstitutionalDetails } from "./institutional";

export type ClaimIssue = { level: "error" | "warning"; field: string; message: string };

/** Everything the scrubber looks at, loaded once per check. */
export const scrubInclude = {
  organization: {
    select: { name: true, streetAddress: true, city: true, region: true, postalCode: true, billingNpi: true, taxId: true, billingTaxonomyCode: true },
  },
  patient: {
    select: {
      firstName: true, lastName: true, dateOfBirth: true, sex: true, address: true, city: true, region: true, postalCode: true,
    },
  },
  provider: { select: { fullName: true, npi: true, taxonomyCode: true } },
  encounter: { select: { status: true, codingStatus: true, diagnoses: { select: { sequence: true, code: true } } } },
  insurancePolicy: {
    select: { memberId: true, policyHolder: true, relationship: true, effectiveFrom: true, effectiveTo: true, payerName: true },
  },
  payer: { select: { name: true, active: true, payerCode: true, timelyFilingDays: true } },
  lines: { orderBy: { lineNumber: "asc" } },
} satisfies Prisma.ClaimInclude;

export type ScrubClaim = Prisma.ClaimGetPayload<{ include: typeof scrubInclude }>;

/**
 * Checks a claim for what a payer would reject or a reviewer would query. Errors
 * block approval; warnings are shown for review. Passing these checks does not mean
 * the payer will accept or pay the claim.
 */
export function scrubClaim(claim: ScrubClaim, duplicates: number, now = new Date()): ClaimIssue[] {
  const issues: ClaimIssue[] = [];
  const error = (field: string, message: string) => issues.push({ level: "error", field, message });
  const warning = (field: string, message: string) => issues.push({ level: "warning", field, message });

  // Billing provider (the practice).
  const org = claim.organization;
  if (!org.streetAddress || !org.city || !org.region || !org.postalCode) {
    error("organization.address", "The practice's billing address is incomplete (Organization Settings).");
  }
  if (!isValidNpi(org.billingNpi)) error("organization.billingNpi", "The practice's billing NPI is missing or invalid (Organization Settings).");
  if (!isValidTaxId(org.taxId)) error("organization.taxId", "The practice's tax ID (EIN) is missing or invalid (Organization Settings).");

  if (!org.billingTaxonomyCode) {
    warning("organization.taxonomy", "The practice has no billing taxonomy code (Organization Settings). Many payers, including Medicare, need it.");
  } else if (!isValidTaxonomy(org.billingTaxonomyCode)) {
    error("organization.taxonomy", "The practice's billing taxonomy code isn't valid (Organization Settings).");
  }

  // Rendering provider.
  if (!isValidNpi(claim.provider.npi)) error("provider.npi", `${claim.provider.fullName} has no valid NPI (Providers).`);
  if (!claim.provider.taxonomyCode) {
    warning("provider.taxonomy", `${claim.provider.fullName} has no taxonomy code (Providers). Many payers need it for the rendering provider.`);
  } else if (!isValidTaxonomy(claim.provider.taxonomyCode)) {
    error("provider.taxonomy", `${claim.provider.fullName}'s taxonomy code isn't valid (Providers).`);
  }

  // Referring provider (box 17).
  if (claim.referringProviderName && !isValidNpi(claim.referringProviderNpi)) {
    error("referringProvider", "The referring provider's NPI is missing or invalid.");
  }

  // Patient demographics.
  const patient = claim.patient;
  if (!patient.dateOfBirth) error("patient.dateOfBirth", "The patient's date of birth is missing.");
  if (!patient.sex) error("patient.sex", "The patient's sex is missing.");
  if (!patient.address || !patient.city || !patient.region || !patient.postalCode) {
    error("patient.address", "The patient's address is incomplete.");
  }

  // Coverage.
  const policy = claim.insurancePolicy;
  if (!policy) {
    error("policy", "No insurance policy is attached. Self-pay visits are billed to the patient, not as claims.");
  } else {
    if (!policy.memberId?.trim()) error("policy.memberId", "The insurance member ID is missing.");
    if (!policy.policyHolder?.trim() || !policy.relationship?.trim()) {
      warning("policy.holder", "Policy holder or relationship isn't recorded; the claim will assume the patient is the subscriber.");
    }
    const day = isoDate(claim.serviceDate);
    if (policy.effectiveFrom && isoDate(policy.effectiveFrom) > day) error("policy.effective", "Coverage starts after the date of service.");
    if (policy.effectiveTo && isoDate(policy.effectiveTo) < day) error("policy.effective", "Coverage ended before the date of service.");
  }
  if (!claim.payer) {
    error("payer", "The claim isn't linked to a payer.");
  } else {
    if (!claim.payer.active) error("payer", `${claim.payer.name} is marked inactive (Billing configuration).`);
    if (!claim.payer.payerCode) warning("payer.payerCode", `${claim.payer.name} has no electronic payer ID; it's needed for electronic submission.`);
    const deadline = addDays(claim.serviceDate, claim.payer.timelyFilingDays);
    if (deadline < now) {
      error("timelyFiling", `The payer's filing limit (${claim.payer.timelyFilingDays} days) passed on ${isoDate(deadline)}.`);
    } else if (deadline < addDays(now, 30)) {
      warning("timelyFiling", `File by ${isoDate(deadline)} to meet the payer's ${claim.payer.timelyFilingDays}-day limit.`);
    }
  }

  // Documentation and coding.
  if (claim.encounter) {
    if (claim.encounter.codingStatus !== CodingStatus.CODED) {
      error("encounter.coding", "The encounter's coding was reopened. Approve coding again, then update this claim.");
    }
  } else {
    warning("encounter", "The claim isn't linked to a documented encounter.");
  }
  const diagnoses = claim.encounter?.diagnoses ?? [];
  if (!diagnoses.length) error("diagnoses", "The claim has no diagnoses.");
  if (diagnoses.length > MAX_DIAGNOSES) error("diagnoses", `A claim can carry at most ${MAX_DIAGNOSES} diagnoses.`);

  // By day: the date of service is stored at noon UTC.
  if (isoDate(claim.serviceDate) > isoDate(now)) error("serviceDate", "The date of service is in the future.");

  // Lines.
  if (!claim.lines.length) error("lines", "The claim has no service lines.");
  for (const line of claim.lines) {
    const label = `Line ${line.lineNumber} (${line.serviceCode})`;
    if (line.serviceCodeSystem === "CPT" && !isCptFormat(line.serviceCode)) error(`line.${line.lineNumber}`, `${label}: not a valid CPT code.`);
    if (line.serviceCodeSystem === "HCPCS" && !isHcpcsFormat(line.serviceCode)) error(`line.${line.lineNumber}`, `${label}: not a valid HCPCS code.`);
    if (money(line.chargeAmount).lte(ZERO)) error(`line.${line.lineNumber}`, `${label}: no charge. Add the service to the fee schedule or enter a charge.`);
    if (money(line.units).lte(ZERO)) error(`line.${line.lineNumber}`, `${label}: units must be more than zero.`);
    if (!line.diagnosisCodes.length) error(`line.${line.lineNumber}`, `${label}: not linked to a diagnosis.`);
    if (line.diagnosisCodes.length > MAX_POINTERS) error(`line.${line.lineNumber}`, `${label}: more than ${MAX_POINTERS} diagnosis pointers.`);
    if (line.modifiers.length > MAX_MODIFIERS) error(`line.${line.lineNumber}`, `${label}: more than ${MAX_MODIFIERS} modifiers.`);
    if (line.modifiers.some((modifier) => !isModifierFormat(modifier))) error(`line.${line.lineNumber}`, `${label}: invalid modifier.`);
    if (line.ndcCode) {
      if (!/^\d{11}$/.test(line.ndcCode)) error(`line.${line.lineNumber}`, `${label}: the NDC must be 11 digits.`);
      if (!line.ndcUnit || !(line.ndcUnit in NDC_UNITS) || !line.ndcQuantity || money(line.ndcQuantity).lte(ZERO)) {
        error(`line.${line.lineNumber}`, `${label}: the NDC needs a unit and quantity.`);
      }
    } else if (line.serviceCodeSystem === "HCPCS" && /^J/i.test(line.serviceCode)) {
      warning(`line.${line.lineNumber}`, `${label}: drug codes usually need the NDC from the vial or package.`);
    }
  }
  if (claim.claimType === "INSTITUTIONAL") {
    for (const issue of institutionalProblems(claim.institutional as InstitutionalDetails | null, claim)) {
      (issue.level === "error" ? error : warning)("institutional", issue.message);
    }
  }
  const billed = sum(claim.lines.map((line) => line.chargeAmount));
  if (claim.payerSequence === "PRIMARY") {
    if (!billed.equals(claim.billedAmount)) error("billedAmount", "The billed total doesn't match the line charges.");
  } else {
    // A secondary claim bills what the earlier payer left; the lines still show full charges.
    if (money(claim.billedAmount).gt(billed)) error("billedAmount", "The amount billed to this payer is more than the line charges.");
    if (!claim.cobDetails) error("cob", "The earlier payer's payment details are missing.");
  }

  if (duplicates > 0) {
    warning("duplicate", `${duplicates} other open claim${duplicates === 1 ? "" : "s"} for this patient on the same date share a service code. Check for a duplicate.`);
  }

  return issues;
}

/**
 * Posted money on a claim. Insurance balance is what the payer still owes; patient
 * balance is what the patient owes (negative when they have a credit). Issued refunds
 * give a credit back, so they raise the patient balance toward zero.
 */
export function claimFinancials(
  billedAmount: Prisma.Decimal,
  allocations: Array<{
    amount: Prisma.Decimal;
    adjustment: Prisma.Decimal;
    patientResponsibility: Prisma.Decimal;
    payment: { source: string; status: string };
  }>,
  refunds: Array<{ amount: Prisma.Decimal; status: string }> = [],
  /** Patient responsibility billed on to a secondary payer (it isn't the patient's to pay unless that claim closes). */
  transferredToSecondary: Prisma.Decimal | number | string = ZERO,
) {
  // Posted and reconciled payments both count; RECEIVED and REVERSED don't.
  const counted = (status: string) => status === "POSTED" || status === "RECONCILED";
  const posted = allocations.filter((allocation) => counted(allocation.payment.status));
  const refunded = sum(refunds.filter((refund) => refund.status === "ISSUED").map((refund) => refund.amount));
  const payer = posted.filter((allocation) => allocation.payment.source === "PAYER");
  const patient = posted.filter((allocation) => allocation.payment.source === "PATIENT");
  const payerPaid = sum(payer.map((allocation) => allocation.amount));
  const adjustments = sum(payer.map((allocation) => allocation.adjustment));
  const patientResponsibility = sum(payer.map((allocation) => allocation.patientResponsibility));
  const patientPaid = sum(patient.map((allocation) => allocation.amount));
  // Patient write-offs (small balance, courtesy, hardship, bad debt) post as patient adjustments.
  const patientAdjustments = sum(patient.map((allocation) => allocation.adjustment));
  return {
    billed: money(billedAmount),
    payerPaid,
    adjustments,
    patientResponsibility,
    patientPaid,
    patientAdjustments,
    insuranceBalance: money(billedAmount).minus(payerPaid).minus(adjustments).minus(patientResponsibility),
    refunded,
    transferredToSecondary: money(transferredToSecondary),
    patientBalance: patientResponsibility.minus(transferredToSecondary).minus(patientPaid).minus(patientAdjustments).plus(refunded),
    /** The payer has processed the claim (paid, adjusted or assigned patient responsibility). */
    processed: payer.length > 0,
  };
}
