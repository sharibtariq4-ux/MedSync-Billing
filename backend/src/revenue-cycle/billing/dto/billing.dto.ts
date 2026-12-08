// API › Revenue cycle › billing · request shapes (DTO) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: The checked shapes of request bodies for the billing routes; bad input is rejected before it reaches a service.
import { ClaimStatus, DenialCategory, PayerType } from "@prisma/client";
import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { ADJUSTMENT_GROUPS, APPEAL_STATUSES } from "../billing-rules";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = { message: "Use a YYYY-MM-DD date." };
const MONEY = { maxDecimalPlaces: 2 } as const;

/* ---------- Configuration ---------- */

export class PayerDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsOptional() @IsIn(Object.values(PayerType)) type?: PayerType;
  @IsOptional() @IsString() @MaxLength(20) payerCode?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsString() @MaxLength(300) claimsAddress?: string;
  @IsOptional() @IsInt() @Min(30) @Max(1095) timelyFilingDays?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class UpdatePayerDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsIn(Object.values(PayerType)) type?: PayerType;
  @IsOptional() @IsString() @MaxLength(20) payerCode?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsString() @MaxLength(300) claimsAddress?: string;
  @IsOptional() @IsInt() @Min(30) @Max(1095) timelyFilingDays?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class FeeDto {
  @IsIn(["CPT", "HCPCS"]) codeSystem!: "CPT" | "HCPCS";
  @IsString() @MaxLength(10) code!: string;
  @IsString() @MinLength(3) @MaxLength(200) description!: string;
  @IsNumber(MONEY) @Min(0.01) @Max(99_999_999) amount!: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class UpdateFeeDto {
  @IsOptional() @IsString() @MinLength(3) @MaxLength(200) description?: string;
  @IsOptional() @IsNumber(MONEY) @Min(0.01) @Max(99_999_999) amount?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

/* ---------- Claims ---------- */

export class CreateClaimDto {
  @IsString() @MaxLength(40) encounterId!: string;
  /** Defaults to the patient's primary policy. */
  @IsOptional() @IsString() @MaxLength(40) insurancePolicyId?: string;
  /** Needed when the policy isn't linked to a payer yet; the link is saved on the policy. */
  @IsOptional() @IsString() @MaxLength(40) payerId?: string;
}

export class ClaimLineUpdate {
  @IsString() @MaxLength(40) id!: string;
  @IsNumber(MONEY) @Min(0) @Max(99_999_999) chargeAmount!: number;
  @IsNumber(MONEY) @Min(0.01) @Max(999) units!: number;
  @IsArray() @ArrayMaxSize(4) @IsString({ each: true }) @MaxLength(2, { each: true }) modifiers!: string[];
  @IsOptional() @IsString() @Matches(/^\d{2}$/, { message: "Place of service is a 2-digit code." }) placeOfService?: string;
  /** Drug lines. Empty string clears the NDC. */
  @IsOptional() @IsString() @MaxLength(20) ndcCode?: string;
  @IsOptional() @IsString() @MaxLength(2) ndcUnit?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(99_999) ndcQuantity?: number;
  /** Institutional claims: 4-digit revenue code. Empty string clears it. */
  @IsOptional() @IsString() @Matches(/^(\d{3,4})?$/, { message: "Revenue codes are 4 digits, for example 0510." }) revenueCode?: string;
}

export class OccurrenceCodeDto {
  @IsString() @MaxLength(2) code!: string;
  @IsString() @MaxLength(10) date!: string;
}

export class ValueCodeDto {
  @IsString() @MaxLength(2) code!: string;
  @IsNumber(MONEY) @Min(0) @Max(99_999_999) amount!: number;
}

export class OperatingProviderDto {
  @IsString() @MaxLength(120) name!: string;
  @IsString() @MaxLength(10) npi!: string;
}

export class OccurrenceSpanDto {
  @IsString() @MaxLength(2) code!: string;
  @IsString() @MaxLength(10) from!: string;
  @IsString() @MaxLength(10) to!: string;
}

export class InpatientProcedureDto {
  @IsString() @MaxLength(7) code!: string;
  @IsString() @MaxLength(10) date!: string;
}

/** UB-04 / 837I details. Switching back to PROFESSIONAL keeps them for later. */
export class InstitutionalClaimDto {
  @IsIn(["PROFESSIONAL", "INSTITUTIONAL"]) claimType!: "PROFESSIONAL" | "INSTITUTIONAL";
  @IsOptional() @IsString() @MaxLength(2) facilityCode?: string;
  @IsOptional() @IsString() @MaxLength(10) statementFrom?: string;
  @IsOptional() @IsString() @MaxLength(10) statementTo?: string;
  @IsOptional() @IsString() @MaxLength(10) admissionDate?: string;
  @IsOptional() @IsString() @MaxLength(2) admissionHour?: string;
  @IsOptional() @IsString() @MaxLength(2) dischargeHour?: string;
  @IsOptional() @IsString() @MaxLength(1) admissionType?: string;
  @IsOptional() @IsString() @MaxLength(1) admissionSource?: string;
  @IsOptional() @IsString() @MaxLength(2) patientStatus?: string;
  @IsOptional() @IsString() @MaxLength(10) admittingDiagnosis?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(3) @IsString({ each: true }) @MaxLength(10, { each: true }) reasonForVisit?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(11) @IsString({ each: true }) @MaxLength(2, { each: true }) conditionCodes?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(8) @ValidateNested({ each: true }) @Type(() => OccurrenceCodeDto) occurrenceCodes?: OccurrenceCodeDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => ValueCodeDto) valueCodes?: ValueCodeDto[];
  @IsOptional() @IsString() @MaxLength(3) drg?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(6) @ValidateNested({ each: true }) @Type(() => InpatientProcedureDto) procedures?: InpatientProcedureDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(4) @ValidateNested({ each: true }) @Type(() => OccurrenceSpanDto) occurrenceSpans?: OccurrenceSpanDto[];
  /** Checked entry by entry in normalizeInstitutional. */
  @IsOptional() @IsObject() presentOnAdmission?: Record<string, "Y" | "N" | "U" | "W">;
  /** Null or an empty name clears it. */
  @IsOptional() @ValidateNested() @Type(() => OperatingProviderDto) operatingProvider?: OperatingProviderDto | null;
}

export class ReferringProviderDto {
  /** Empty name clears the referring provider. */
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(10) npi?: string;
  @IsOptional() @IsString() @MaxLength(2) qualifier?: string;
}

export class UpdateClaimLinesDto {
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ClaimLineUpdate) lines!: ClaimLineUpdate[];
}

export class RecordSubmissionDto {
  @IsIn(["PAYER_PORTAL", "PAPER", "OTHER"]) channel!: "PAYER_PORTAL" | "PAPER" | "OTHER";
  @Matches(DATE, DATE_MESSAGE) submittedOn!: string;
  /** Confirmation or tracking number from the payer portal, if any. */
  @IsOptional() @IsString() @MaxLength(80) reference?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class RecordResponseDto {
  @IsIn(["ACKNOWLEDGED", "IN_ADJUDICATION", "REJECTED", "DENIED"]) type!: "ACKNOWLEDGED" | "IN_ADJUDICATION" | "REJECTED" | "DENIED";
  @Matches(DATE, DATE_MESSAGE) receivedOn!: string;
  /** Where the response came from, e.g. "Payer portal" or "EOB dated 11/02". */
  @IsString() @MinLength(3) @MaxLength(120) source!: string;
  @IsOptional() @IsString() @MaxLength(80) payerClaimNumber?: string;
  /** Required for rejections and denials. */
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
  /** CARC, e.g. 16 or CO-197. */
  @IsOptional() @IsString() @MaxLength(12) reasonCode?: string;
  @IsOptional() @IsIn(ADJUSTMENT_GROUPS) groupCode?: (typeof ADJUSTMENT_GROUPS)[number];
  @IsOptional() @IsNumber(MONEY) @Min(0) deniedAmount?: number;
  @IsOptional() @Matches(DATE, DATE_MESSAGE) appealDueOn?: string;
}

export class CloseClaimDto {
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
}

export class ListClaimsDto {
  @IsOptional() @IsString() @MaxLength(40) after?: string;
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.split(",").filter(Boolean) : value))
  @IsIn(Object.values(ClaimStatus), { each: true })
  status?: ClaimStatus[];
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
  @IsOptional() @IsString() @MaxLength(40) payerId?: string;
  /** "me", "none" or a user id. */
  @IsOptional() @IsString() @MaxLength(40) assignee?: string;
  /** Claim number or patient name. */
  @IsOptional() @IsString() @MaxLength(80) q?: string;
  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(500) limit?: number;
}

export class AssignClaimDto {
  /** Empty string clears the assignment. */
  @IsString() @MaxLength(40) assignedToId!: string;
}

/* ---------- Payments ---------- */

export class AllocationDto {
  @IsString() @MaxLength(40) claimId!: string;
  /** Paid toward this claim. */
  @IsNumber(MONEY) @Min(0) amount!: number;
  /** Contractual or other adjustment (payer payments only). */
  @IsOptional() @IsNumber(MONEY) @Min(0) adjustment?: number;
  @IsOptional() @IsIn(ADJUSTMENT_GROUPS) adjustmentGroup?: (typeof ADJUSTMENT_GROUPS)[number];
  @IsOptional() @IsString() @MaxLength(12) adjustmentReason?: string;
  /** Deductible, coinsurance or copay the payer assigned to the patient. */
  @IsOptional() @IsNumber(MONEY) @Min(0) patientResponsibility?: number;
}

export class CreatePaymentDto {
  @IsIn(["PAYER", "PATIENT"]) source!: "PAYER" | "PATIENT";
  @IsOptional() @IsString() @MaxLength(40) payerId?: string;
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
  /** Check, EFT trace or receipt number; unique in the organization. */
  @IsString() @MinLength(2) @MaxLength(60) reference!: string;
  @Matches(DATE, DATE_MESSAGE) paymentDate!: string;
  /** EFT, CHECK, VIRTUAL_CARD, CARD, CASH, OTHER; for patients also GIFT_CARD or one of the practice's own methods. */
  @IsString() @MinLength(2) @MaxLength(40) method!: string;
  /** Required when method is GIFT_CARD. */
  @IsOptional() @IsString() @MaxLength(20) giftCardCode?: string;
  @IsNumber(MONEY) @Min(0.01) @Max(99_999_999) amount!: number;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => AllocationDto) allocations?: AllocationDto[];
}

export class SetAllocationsDto {
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => AllocationDto) allocations!: AllocationDto[];
}

export class ReversePaymentDto {
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
}

export class ListPaymentsDto {
  @IsOptional() @IsString() @MaxLength(40) after?: string;
  @IsOptional() @IsIn(["RECEIVED", "POSTED", "REVERSED"]) status?: "RECEIVED" | "POSTED" | "REVERSED";
  @IsOptional() @IsIn(["PAYER", "PATIENT"]) source?: "PAYER" | "PATIENT";
  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(500) limit?: number;
}

/* ---------- Denials ---------- */

export class UpdateDenialDto {
  @IsOptional() @IsIn(APPEAL_STATUSES) appealStatus?: (typeof APPEAL_STATUSES)[number];
  /** A category set by hand; empty string returns to the reason code's category. */
  @IsOptional() @IsIn(["", ...Object.values(DenialCategory)]) category?: DenialCategory | "";
  /** Amount recovered by a won or partly won appeal. */
  @IsOptional() @IsNumber(MONEY) @Min(0) recoveredAmount?: number;
  /** Empty string unassigns. */
  @IsOptional() @IsString() @MaxLength(40) assignedToId?: string;
  /** Empty string clears. */
  @IsOptional() @Matches(/^(\d{4}-\d{2}-\d{2})?$/, DATE_MESSAGE) appealDueOn?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class DenialReasonCodeDto {
  @IsIn(Object.values(DenialCategory)) category!: DenialCategory;
  @IsString() @MinLength(3) @MaxLength(160) label!: string;
}

export class ListDenialsDto {
  @IsOptional() @IsString() @MaxLength(40) after?: string;
  @IsOptional() @IsIn(["open", "resolved", "all"]) state?: "open" | "resolved" | "all";
}

/* ---------- Patient statements, refunds, reconciliation, reports ---------- */

export class IssueStatementDto {
  @IsString() @MaxLength(40) patientId!: string;
}

export class StatementBatchQuery {
  @IsOptional() @Type(() => Number) @IsNumber(MONEY) @Min(0) @Max(99_999_999) minBalance?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(365) skipIfSentWithinDays?: number;
}

export class StatementBatchDto {
  /** Only patients who owe at least this much. */
  @IsOptional() @IsNumber(MONEY) @Min(0) @Max(99_999_999) minBalance?: number;
  /** Skip patients sent a statement within this many days. */
  @IsOptional() @IsNumber() @Min(0) @Max(365) skipIfSentWithinDays?: number;
}

export class VoidDto {
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
}

export class CreateRefundDto {
  @IsString() @MaxLength(40) claimId!: string;
  @IsNumber(MONEY) @Min(0.01) @Max(99_999_999) amount!: number;
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
  @IsIn(["CHECK", "CARD", "CASH", "OTHER"]) method!: "CHECK" | "CARD" | "CASH" | "OTHER";
  @IsOptional() @IsString() @MaxLength(60) reference?: string;
  @Matches(DATE, DATE_MESSAGE) issuedOn!: string;
}

export class ReconcilePaymentDto {
  /** Bank deposit or statement line this payment was matched to. */
  @IsString() @MinLength(2) @MaxLength(80) depositReference!: string;
}

export class ReportPeriodDto {
  @Matches(DATE, DATE_MESSAGE) from!: string;
  @Matches(DATE, DATE_MESSAGE) to!: string;
}
