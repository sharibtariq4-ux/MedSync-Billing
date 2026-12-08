// API › Revenue cycle › billing · helper · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Money arithmetic and the billing rules shared by claims, payments and statements.
import { ClaimStatus, Prisma } from "@prisma/client";
import { isValidNpi as isValidNpiDigits } from "../../front-desk/providers/provider.service";

/** Exact decimal arithmetic for money; never use floating point for balances. */
export const Money = Prisma.Decimal;
export type Money = Prisma.Decimal;
export const ZERO = new Prisma.Decimal(0);

export function money(value: Prisma.Decimal | number | string | null | undefined): Prisma.Decimal {
  return new Prisma.Decimal(value ?? 0);
}

export function sum(values: Array<Prisma.Decimal | number | string>): Prisma.Decimal {
  return values.reduce<Prisma.Decimal>((total, value) => total.plus(value), ZERO);
}

/** Two-decimal string for API responses (keeps cents exact in JSON). */
export function amount(value: Prisma.Decimal): string {
  return value.toFixed(2);
}

const S = ClaimStatus;

/** Claims whose lines and charges may still change. */
export const EDITABLE_CLAIM_STATUSES: ClaimStatus[] = [S.DRAFT, S.VALIDATION_FAILED, S.READY_FOR_REVIEW, S.APPROVED, S.CORRECTED];
/** With the payer: the claim was submitted and is awaiting or has an outcome. */
export const SUBMITTED_CLAIM_STATUSES: ClaimStatus[] = [S.SUBMITTED, S.ACKNOWLEDGED, S.IN_ADJUDICATION, S.PARTIALLY_PAID, S.PAID, S.DENIED];
/** Statuses set only by posted payments. */
export const PAYMENT_STATUSES: ClaimStatus[] = [S.PARTIALLY_PAID, S.PAID];

/** Payer responses staff may record from a portal, letter or EOB, and the statuses they apply to. */
export const RESPONSE_TRANSITIONS: Record<"ACKNOWLEDGED" | "IN_ADJUDICATION" | "REJECTED" | "DENIED", ClaimStatus[]> = {
  ACKNOWLEDGED: [S.SUBMITTED],
  IN_ADJUDICATION: [S.SUBMITTED, S.ACKNOWLEDGED],
  REJECTED: [S.SUBMITTED, S.ACKNOWLEDGED],
  DENIED: [S.SUBMITTED, S.ACKNOWLEDGED, S.IN_ADJUDICATION, S.PARTIALLY_PAID],
};

export const CLOSABLE_CLAIM_STATUSES: ClaimStatus[] = [
  S.DRAFT, S.VALIDATION_FAILED, S.READY_FOR_REVIEW, S.APPROVED, S.CORRECTED, S.REJECTED, S.DENIED, S.PARTIALLY_PAID,
];

/** Remittance adjustment group codes (X12 835 CAS). */
export const ADJUSTMENT_GROUPS = ["CO", "PR", "OA", "PI", "CR"] as const;

export const APPEAL_STATUSES = ["NOT_STARTED", "IN_PROGRESS", "SUBMITTED", "WON", "PARTIALLY_WON", "LOST", "WRITTEN_OFF"] as const;
export type AppealStatus = (typeof APPEAL_STATUSES)[number];
export const RESOLVED_APPEAL_STATUSES: AppealStatus[] = ["WON", "PARTIALLY_WON", "LOST", "WRITTEN_OFF"];
/** Outcomes that recover money; the recovered amount is recorded with them. */
export const RECOVERY_APPEAL_STATUSES: AppealStatus[] = ["WON", "PARTIALLY_WON"];

/** A present NPI that passes the check digit (see providers/provider.service). */
export function isValidNpi(npi: string | null | undefined): boolean {
  return Boolean(npi) && isValidNpiDigits(npi!);
}

/** EIN (12-3456789) or SSN-format tax ID, 9 digits. */
export function isValidTaxId(taxId: string | null | undefined): boolean {
  return Boolean(taxId && /^\d{9}$/.test(taxId.replace(/-/g, "")));
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Health Care Provider Taxonomy code: 10 characters ending in X, e.g. 207Q00000X. */
export function isValidTaxonomy(code: string | null | undefined): boolean {
  return /^[0-9]{3}[0-9A-Z]{6}X$/.test((code ?? "").trim().toUpperCase());
}

export const NDC_UNITS = { UN: "Units", ML: "Milliliters", GR: "Grams", F2: "International units", ME: "Milligrams" } as const;
export type NdcUnit = keyof typeof NDC_UNITS;

/**
 * Converts an NDC as printed on the package (4-4-2, 5-3-2 or 5-4-1 with hyphens, or
 * already 11 digits) into the 11-digit 5-4-2 form claims require. Null when it can't.
 */
export function normalizeNdc(input: string | null | undefined): string | null {
  const value = (input ?? "").trim();
  if (!value) return null;
  if (/^\d{11}$/.test(value)) return value;
  const parts = value.split(/[-\s]/);
  if (parts.length !== 3 || parts.some((part) => !/^\d+$/.test(part))) return null;
  const [labeler, product, pack] = parts;
  const shape = `${labeler.length}-${product.length}-${pack.length}`;
  if (!["4-4-2", "5-3-2", "5-4-1", "5-4-2"].includes(shape)) return null;
  return labeler.padStart(5, "0") + product.padStart(4, "0") + pack.padStart(2, "0");
}

/** 11-digit NDC shown as 5-4-2. */
export function formatNdc(ndc: string | null | undefined): string | null {
  return ndc && /^\d{11}$/.test(ndc) ? `${ndc.slice(0, 5)}-${ndc.slice(5, 9)}-${ndc.slice(9)}` : null;
}

export const REFERRING_QUALIFIERS = { DN: "Referring provider", DK: "Ordering provider", DQ: "Supervising provider" } as const;

