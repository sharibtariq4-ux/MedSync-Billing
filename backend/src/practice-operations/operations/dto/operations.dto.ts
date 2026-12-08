// API › Practice operations › operations · request shapes (DTO) · used by: Admin and staff (time clock, time off, rooms)
// What it does: The checked shapes of request bodies for the operations routes; bad input is rejected before it reaches a service.
import { EligibilityStatus } from "@prisma/client";
import { IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";

const MANUAL_RESULTS = [
  EligibilityStatus.VERIFIED_ACTIVE,
  EligibilityStatus.INACTIVE,
  EligibilityStatus.INFORMATION_REQUIRED,
  EligibilityStatus.MANUAL_REVIEW,
  EligibilityStatus.FAILED,
] as const;

export class RecordEligibilityDto {
  @IsString() @MaxLength(40) policyId!: string;
  @IsIn(MANUAL_RESULTS) status!: (typeof MANUAL_RESULTS)[number];
  /** How the payer was asked. */
  @IsIn(["PAYER_PORTAL", "PHONE", "OTHER"]) method!: "PAYER_PORTAL" | "PHONE" | "OTHER";
  /** Payer's call reference or portal confirmation; required for active/inactive results. */
  @IsOptional() @IsString() @MaxLength(80) reference?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(99_999_999) copay?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(99_999_999) deductibleRemaining?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) coinsurancePercent?: number;
}

export const EXPORT_DATASETS = ["patients", "appointments", "claims", "payments", "audit"] as const;
export type ExportDataset = (typeof EXPORT_DATASETS)[number];
