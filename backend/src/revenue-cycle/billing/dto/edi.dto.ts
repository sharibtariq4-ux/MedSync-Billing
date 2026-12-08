// API › Revenue cycle › billing · request shapes (DTO) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: The checked shapes of request bodies for the billing routes; bad input is rejected before it reaches a service.
import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { CLAIM_RULE_TYPES } from "../claim-rules";
import { PLAN_FREQUENCIES, PlanFrequency, WRITE_OFF_REASONS, WriteOffReason } from "../patient-account.service";
import { PRIOR_AUTH_STATUSES } from "../prior-auth.service";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = { message: "Use a YYYY-MM-DD date." };

export class EdiSettingsDto {
  @IsOptional() @IsString() @MaxLength(15) @Matches(/^[A-Za-z0-9 ]*$/, { message: "IDs use letters and digits only." }) ediSubmitterId?: string | null;
  @IsOptional() @IsString() @MaxLength(60) ediSubmitterContact?: string | null;
  @IsOptional() @IsString() @MaxLength(30) ediSubmitterPhone?: string | null;
  @IsOptional() @IsString() @MaxLength(15) @Matches(/^[A-Za-z0-9 ]*$/, { message: "IDs use letters and digits only." }) ediReceiverId?: string | null;
  @IsOptional() @IsString() @MaxLength(60) ediReceiverName?: string | null;
  @IsOptional() @IsBoolean() ediProductionMode?: boolean;
}

export class CreateBatchDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsString({ each: true }) claimIds!: string[];
}

export class ImportRemittanceDto {
  @IsString() @MinLength(1) @MaxLength(200) fileName!: string;
  @IsString() @MinLength(10) @MaxLength(5_000_000) content!: string;
}

export class SecondaryClaimDto {
  @IsOptional() @IsString() @MaxLength(40) policyId?: string;
}

export class PriorAuthNumberDto {
  @IsOptional() @IsString() @MaxLength(50) priorAuthNumber?: string | null;
}

export class PriorAuthDto {
  @IsString() @MaxLength(40) patientId!: string;
  @IsOptional() @IsString() @MaxLength(40) policyId?: string | null;
  @IsOptional() @IsString() @MaxLength(120) payerName?: string;
  @IsOptional() @IsString() @MaxLength(50) authNumber?: string | null;
  @IsOptional() @IsIn(PRIOR_AUTH_STATUSES) status?: (typeof PRIOR_AUTH_STATUSES)[number];
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(10, { each: true }) serviceCodes?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) @MaxLength(10, { each: true }) diagnosisCodes?: string[];
  @IsOptional() @IsInt() @Min(1) @Max(999) visitsAuthorized?: number | null;
  @IsOptional() @Matches(DATE, DATE_MESSAGE) startDate?: string | null;
  @IsOptional() @Matches(DATE, DATE_MESSAGE) endDate?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string | null;
}

export class UpdatePriorAuthDto {
  @IsOptional() @IsString() @MaxLength(40) policyId?: string | null;
  @IsOptional() @IsString() @MaxLength(120) payerName?: string;
  @IsOptional() @IsString() @MaxLength(50) authNumber?: string | null;
  @IsOptional() @IsIn(PRIOR_AUTH_STATUSES) status?: (typeof PRIOR_AUTH_STATUSES)[number];
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(10, { each: true }) serviceCodes?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) @MaxLength(10, { each: true }) diagnosisCodes?: string[];
  @IsOptional() @IsInt() @Min(1) @Max(999) visitsAuthorized?: number | null;
  @IsOptional() @Matches(DATE, DATE_MESSAGE) startDate?: string | null;
  @IsOptional() @Matches(DATE, DATE_MESSAGE) endDate?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string | null;
}

export class ListPriorAuthDto {
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
  @IsOptional() @IsIn(PRIOR_AUTH_STATUSES) status?: string;
}

export class ClaimRuleDto {
  @IsString() @MinLength(3) @MaxLength(120) name!: string;
  @IsIn(Object.keys(CLAIM_RULE_TYPES)) ruleType!: string;
  @IsOptional() @IsString() @MaxLength(40) payerId?: string | null;
  @IsOptional() @IsString() @MaxLength(10) serviceCode?: string | null;
  @IsOptional() @IsString() @MaxLength(20) value?: string | null;
  @IsOptional() @IsIn(["error", "warning"]) severity?: "error" | "warning";
  @IsOptional() @IsString() @MaxLength(300) message?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class UpdateClaimRuleDto {
  @IsOptional() @IsString() @MinLength(3) @MaxLength(120) name?: string;
  @IsOptional() @IsIn(Object.keys(CLAIM_RULE_TYPES)) ruleType?: string;
  @IsOptional() @IsString() @MaxLength(40) payerId?: string | null;
  @IsOptional() @IsString() @MaxLength(10) serviceCode?: string | null;
  @IsOptional() @IsString() @MaxLength(20) value?: string | null;
  @IsOptional() @IsIn(["error", "warning"]) severity?: "error" | "warning";
  @IsOptional() @IsString() @MaxLength(300) message?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class AttachmentMetaDto {
  @IsOptional() @IsString() @MaxLength(2) reportType?: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
}

/* ---------- Stage 7b ---------- */

export class IdListDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsString({ each: true }) ids!: string[];
}

export class DaysQueryDto {
  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(365) days?: number;
}

export class WriteOffDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(99_999_999) amount!: number;
  @IsIn(Object.keys(WRITE_OFF_REASONS)) reason!: WriteOffReason;
  @IsOptional() @IsString() @MaxLength(40) claimId?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @IsBoolean() sendToCollections?: boolean;
  @IsOptional() @IsString() @MaxLength(120) agency?: string;
}

export class CollectionsDto {
  @IsBoolean() inCollections!: boolean;
  @IsOptional() @IsString() @MaxLength(120) agency?: string;
}

export class PaymentPlanDto {
  @IsString() @MaxLength(40) patientId!: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(99_999_999) totalAmount?: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(99_999_999) installmentAmount!: number;
  @IsIn(PLAN_FREQUENCIES) frequency!: PlanFrequency;
  @Matches(DATE, DATE_MESSAGE) startDate!: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
}

export class PlanStatusDto {
  @IsIn(["CANCELLED", "DEFAULTED", "ACTIVE"]) status!: "CANCELLED" | "DEFAULTED" | "ACTIVE";
}

export class ListPlansDto {
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
  @IsOptional() @IsIn(["ACTIVE", "COMPLETED", "CANCELLED", "DEFAULTED"]) status?: string;
}

export class ContractRateDto {
  @IsIn(["CPT", "HCPCS"]) codeSystem!: string;
  @IsString() @MaxLength(10) code!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(99_999_999) allowedAmount!: number;
}

export class SaveRatesDto {
  @IsArray() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => ContractRateDto) rates!: ContractRateDto[];
}

export class SeedRatesDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(200) percent!: number;
}
