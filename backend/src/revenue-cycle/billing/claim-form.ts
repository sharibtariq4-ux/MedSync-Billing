// API › Revenue cycle › billing · helper · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Gathers everything a claim form needs (patient, insured, payer, provider, lines) in one place.
import { NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { amount, EDITABLE_CLAIM_STATUSES, formatNdc, money, sum } from "./billing-rules";
import { cms1500Problems, type PaperForm } from "./cms1500";
import { FACILITY_TYPES, isInpatient, typeOfBill, type InstitutionalDetails } from "./institutional";

/**
 * Everything printed on a CMS-1500 or written into an 837P for one claim, gathered
 * in one place so the paper form and the electronic file always agree.
 */
export const claimFormInclude = {
  organization: {
    select: {
      name: true, streetAddress: true, city: true, region: true, postalCode: true, phone: true, billingNpi: true, taxId: true, billingTaxonomyCode: true,
    },
  },
  patient: {
    select: {
      id: true, firstName: true, lastName: true, dateOfBirth: true, sex: true, phone: true,
      address: true, city: true, region: true, postalCode: true,
    },
  },
  provider: { select: { fullName: true, npi: true, specialty: true, licenseNumber: true, taxonomyCode: true } },
  encounter: { select: { serviceAt: true, diagnoses: { orderBy: { sequence: "asc" }, select: { sequence: true, code: true, description: true } } } },
  insurancePolicy: {
    select: { payerName: true, planName: true, memberId: true, groupNumber: true, policyHolder: true, relationship: true, isPrimary: true },
  },
  payer: { select: { name: true, payerCode: true, claimsAddress: true, type: true } },
  lines: { orderBy: { lineNumber: "asc" } },
  attachments: { select: { id: true, reportType: true, fileName: true } },
} satisfies Prisma.ClaimInclude;

export type ClaimFormSource = Prisma.ClaimGetPayload<{ include: typeof claimFormInclude }>;

export type CobDetails = {
  payerName: string;
  payerCode: string | null;
  payerSequence: string;
  memberId: string | null;
  groupNumber: string | null;
  policyHolder: string | null;
  relationship: string | null;
  paidDate: string | null;
  paid: string;
  /** Claim-level adjustments the earlier payer made, by X12 group (CO, PR, OA, PI, CR). */
  adjustments: Array<{ group: string; reason: string; amount: string }>;
  /** The earlier payer's own type (for its claim filing indicator). Missing on older claims. */
  payerType?: string | null;
  /**
   * What the earlier payer paid and adjusted on each claim line, when its remittance
   * matches the claim exactly. `claimAdjustments` are then the adjustments made to the
   * whole claim, so nothing is reported twice.
   */
  lines?: CobLine[];
  claimAdjustments?: Array<{ group: string; reason: string; amount: string }>;
  /** Tertiary claims: what the payer before this one did. */
  previous?: CobDetails | null;
};

export type CobLine = {
  lineNumber: number;
  code: string;
  modifiers: string[];
  units: number;
  paid: string;
  adjustments: Array<{ group: string; reason: string; amount: string }>;
};

/** Split "Last, First" or "First Middle Last" into parts. */
export function splitName(full: string | null | undefined): { first: string; last: string } {
  const value = (full ?? "").trim();
  if (!value) return { first: "", last: "" };
  if (value.includes(",")) {
    const [last, first] = value.split(",", 2).map((part) => part.trim());
    return { first: first ?? "", last };
  }
  const parts = value.split(/\s+/);
  if (parts.length === 1) return { first: "", last: parts[0] };
  return { first: parts.slice(0, -1).join(" "), last: parts[parts.length - 1] };
}

/** Free-text relationship → X12 individual relationship code (18 self, 01 spouse, 19 child, G8 other). */
export function relationshipCode(relationship: string | null | undefined): "18" | "01" | "19" | "G8" {
  const value = (relationship ?? "").trim().toLowerCase();
  if (!value || value === "self" || value === "patient" || value === "18") return "18";
  if (/(spouse|wife|husband|partner)/.test(value)) return "01";
  if (/(child|son|daughter|dependent)/.test(value)) return "19";
  return "G8";
}

/** Free-text sex → X12 gender code. */
export function sexCode(sex: string | null | undefined): "M" | "F" | "U" {
  const value = (sex ?? "").trim().toLowerCase();
  if (value.startsWith("m")) return "M";
  if (value.startsWith("f") || value.startsWith("w")) return "F";
  return "U";
}

export function claimFrequencyCode(claim: { status: string; externalReference: string | null; statusEvents?: Array<{ toStatus: string }> }) {
  // 7 = replacement of a prior claim, used once the payer has a claim number for a corrected claim.
  const corrected = claim.statusEvents?.some((event) => event.toStatus === "CORRECTED");
  return corrected && claim.externalReference ? "7" : "1";
}

export async function loadClaimForm(prisma: PrismaService | Prisma.TransactionClient, organizationId: string, claimId: string) {
  const claim = await prisma.claim.findFirst({
    where: { id: claimId, organizationId },
    include: { ...claimFormInclude, statusEvents: { select: { toStatus: true } } },
  });
  if (!claim) throw new NotFoundException("Claim not found.");
  return claim;
}

export type LoadedClaimForm = Awaited<ReturnType<typeof loadClaimForm>>;

/** A plain, print-ready view of the claim: the CMS-1500 boxes in order. */
export function presentClaimForm(claim: LoadedClaimForm) {
  const diagnoses = claim.encounter?.diagnoses ?? [];
  const pointerOf = (code: string) => {
    const index = diagnoses.findIndex((diagnosis) => diagnosis.code === code);
    return index >= 0 ? String.fromCharCode(65 + index) : "";
  };
  const totalCharges = sum(claim.lines.map((line) => line.chargeAmount));
  const policy = claim.insurancePolicy;
  const relationship = relationshipCode(policy?.relationship);
  const holder = relationship === "18" ? { first: claim.patient.firstName, last: claim.patient.lastName } : splitName(policy?.policyHolder);
  const cob = (claim.cobDetails as CobDetails | null) ?? null;

  const frequencyCode = claimFrequencyCode(claim);
  const institutional = claim.institutional as InstitutionalDetails | null;

  return {
    id: claim.id,
    claimNumber: claim.claimNumber,
    payerSequence: claim.payerSequence,
    frequencyCode,
    claimType: claim.claimType as "PROFESSIONAL" | "INSTITUTIONAL",
    /** UB-04 / 837I details (only meaningful when claimType is INSTITUTIONAL). */
    institutional: institutional
      ? {
          ...institutional,
          typeOfBill: typeOfBill(institutional, frequencyCode),
          inpatient: isInpatient(institutional.facilityCode),
          facilityLabel: FACILITY_TYPES[institutional.facilityCode] ?? null,
        }
      : null,
    /** Medical record number printed on the UB-04 (box 3b). */
    medicalRecordNumber: claim.patient.id.slice(-10).toUpperCase(),
    payerClaimNumber: claim.externalReference,
    priorAuthNumber: claim.priorAuthNumber,
    referringProvider: claim.referringProviderName
      ? { name: claim.referringProviderName, npi: claim.referringProviderNpi, qualifier: claim.referringProviderQualifier ?? "DN" }
      : null,
    payer: {
      name: claim.payer?.name ?? claim.payerName,
      payerCode: claim.payer?.payerCode ?? null,
      address: claim.payer?.claimsAddress ?? null,
      type: claim.payer?.type ?? null,
    },
    insured: {
      memberId: policy?.memberId ?? null,
      groupNumber: policy?.groupNumber ?? null,
      planName: policy?.planName ?? null,
      firstName: holder.first,
      lastName: holder.last,
      relationship,
      relationshipText: policy?.relationship ?? "Self",
    },
    patient: {
      firstName: claim.patient.firstName,
      lastName: claim.patient.lastName,
      dateOfBirth: claim.patient.dateOfBirth,
      sex: sexCode(claim.patient.sex),
      address: claim.patient.address,
      city: claim.patient.city,
      region: claim.patient.region,
      postalCode: claim.patient.postalCode,
      phone: claim.patient.phone,
    },
    otherInsurance: cob,
    diagnoses: diagnoses.map((diagnosis, index) => ({
      letter: String.fromCharCode(65 + index),
      code: diagnosis.code,
      description: diagnosis.description,
    })),
    lines: claim.lines.map((line) => ({
      lineNumber: line.lineNumber,
      serviceDate: claim.serviceDate,
      placeOfService: line.placeOfService ?? "11",
      codeSystem: line.serviceCodeSystem,
      code: line.serviceCode,
      modifiers: line.modifiers,
      description: line.description,
      pointers: line.diagnosisCodes.map(pointerOf).filter(Boolean),
      charge: amount(money(line.chargeAmount)),
      units: Number(line.units),
      renderingNpi: claim.provider.npi,
      renderingTaxonomy: claim.provider.taxonomyCode,
      ndc: line.ndcCode
        ? { code: line.ndcCode, display: formatNdc(line.ndcCode), unit: line.ndcUnit ?? "UN", quantity: line.ndcQuantity === null ? null : Number(line.ndcQuantity) }
        : null,
      revenueCode: line.revenueCode,
    })),
    totalCharges: amount(totalCharges),
    amountPaid: amount(money(claim.priorPayerPaid)),
    renderingProvider: { name: claim.provider.fullName, npi: claim.provider.npi, taxonomy: claim.provider.taxonomyCode },
    billingProvider: {
      name: claim.organization.name,
      address: claim.organization.streetAddress,
      city: claim.organization.city,
      region: claim.organization.region,
      postalCode: claim.organization.postalCode,
      phone: claim.organization.phone,
      npi: claim.organization.billingNpi,
      taxId: claim.organization.taxId,
      taxonomy: claim.organization.billingTaxonomyCode,
    },
    serviceFacility: {
      name: claim.organization.name,
      address: claim.organization.streetAddress,
      city: claim.organization.city,
      region: claim.organization.region,
      postalCode: claim.organization.postalCode,
      npi: claim.organization.billingNpi,
    },
    acceptAssignment: (claim.paperForm as PaperForm | null)?.acceptAssignment ?? true,
    attachments: claim.attachments.map((attachment) => ({ id: attachment.id, reportType: attachment.reportType, fileName: attachment.fileName })),
    /** CMS-1500 boxes kept only for the paper form (10a-d, 11a-b, 14-16, 18-20, 22, 24C, 31, 32). */
    paper: (claim.paperForm as PaperForm | null) ?? {},
    status: claim.status,
    serviceDate: claim.serviceDate,
  };
}

export type ClaimFormView = ReturnType<typeof presentClaimForm>;

/** The form plus the required boxes that are still empty, for the CMS-1500 page. */
export function presentCms1500(claim: LoadedClaimForm) {
  const form = presentClaimForm(claim);
  return { ...form, problems: cms1500Problems(form), editable: EDITABLE_CLAIM_STATUSES.includes(claim.status) };
}
