import { LicenseVerificationStatus } from "@prisma/client";
import {
  IsEmail,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from "class-validator";
import { PROVIDER_AVAILABILITY } from "../schedule";

export class CreateProviderDto {
  @IsString() @MinLength(2) @MaxLength(120) fullName!: string;
  @IsString() @MinLength(2) @MaxLength(120) specialty!: string;

  /** 10-digit NPI; the check digit is validated in the service. Empty clears it. */
  @IsOptional() @Matches(/^(\d{10})?$/, { message: "NPI must be 10 digits." }) npi?: string;

  @IsOptional() @ValidateIf((_o, value) => value !== "") @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsIn(PROVIDER_AVAILABILITY) availability?: string;

  @IsOptional() @IsInt() @Min(5) @Max(240) defaultVisitMinutes?: number;
  @IsOptional() @IsString() @MaxLength(120) location?: string;
  @IsOptional() @IsString() @MaxLength(500) qualifications?: string;
  @IsOptional() @Matches(/^[A-Za-z0-9-]*$/, { message: "License number may contain only letters, numbers and hyphens." }) @MaxLength(40) licenseNumber?: string;
  @IsOptional() @Matches(/^([A-Z]{2})?$/, { message: "License state must be a two-letter US state code." }) licenseState?: string;
}

export class UpdateProviderDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) fullName?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) specialty?: string;
  @IsOptional() @Matches(/^(\d{10})?$/, { message: "NPI must be 10 digits." }) npi?: string;
  @IsOptional() @ValidateIf((_o, value) => value !== "") @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsIn(PROVIDER_AVAILABILITY) availability?: string;
  @IsOptional() @IsInt() @Min(5) @Max(240) defaultVisitMinutes?: number;
  @IsOptional() @IsString() @MaxLength(120) location?: string;
  @IsOptional() @IsString() @MaxLength(500) qualifications?: string;
  @IsOptional() @Matches(/^[A-Za-z0-9-]*$/, { message: "License number may contain only letters, numbers and hyphens." }) @MaxLength(40) licenseNumber?: string;
  @IsOptional() @Matches(/^([A-Z]{2})?$/, { message: "License state must be a two-letter US state code." }) licenseState?: string;
}

/** Shapes are validated in schedule.ts (nested, keyed objects). */
export class UpdateScheduleDto {
  @IsOptional() @IsObject() weeklySchedule?: Record<string, unknown>;
  @IsOptional() @IsObject() dateOverrides?: Record<string, unknown>;
}

export class LinkProviderUserDto {
  /** A doctor account to link, or null to unlink. */
  @ValidateIf((_o, value) => value !== null) @IsString() @MaxLength(40) userId!: string | null;
}

export class LicenseVerificationDto {
  @IsIn(Object.values(LicenseVerificationStatus)) status!: LicenseVerificationStatus;
}

export class AvailabilityQueryDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: "Date must be YYYY-MM-DD." }) date!: string;
}
