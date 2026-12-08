// API › Front desk › appointments · request shapes (DTO) · used by: Receptionist, Doctor, Patient and Admin
// What it does: The checked shapes of request bodies for the appointments routes; bad input is rejected before it reaches a service.
import { AppointmentStatus } from "@prisma/client";
import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  MinLength,
  Min,
} from "class-validator";

export const VISIT_TYPES = [
  "NEW_PATIENT",
  "FOLLOW_UP",
  "ANNUAL_WELLNESS",
  "SICK_VISIT",
  "PROCEDURE",
  "TELEHEALTH",
] as const;

export class CreateAppointmentDto {
  /** Required for staff; ignored for patients (always their own chart). */
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
  @IsString() @MaxLength(40) providerId!: string;
  @IsISO8601({ strict: true }) startsAt!: string;
  /** Defaults to the provider's visit length. */
  @IsOptional() @IsISO8601({ strict: true }) endsAt?: string;
  @IsIn(VISIT_TYPES) visitType!: (typeof VISIT_TYPES)[number];
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
  @IsOptional() @IsString() @MaxLength(120) location?: string;
  /** Location, room and shared equipment for the visit (staff only). */
  @IsOptional() @IsString() @MaxLength(40) locationId?: string | null;
  @IsOptional() @IsString() @MaxLength(40) roomId?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) equipmentIds?: string[];
  /** Staff only: book outside the provider's working hours on purpose. */
  @IsOptional() @IsBoolean() overrideWorkingHours?: boolean;
  /** Add-on treatments from the practice's list; they lengthen the visit. */
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) addOnIds?: string[];
}

export class UpdateAppointmentDto {
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) addOnIds?: string[];
  @IsOptional() @IsString() @MaxLength(40) providerId?: string;
  @IsOptional() @IsISO8601({ strict: true }) startsAt?: string;
  @IsOptional() @IsISO8601({ strict: true }) endsAt?: string;
  @IsOptional() @IsIn(VISIT_TYPES) visitType?: (typeof VISIT_TYPES)[number];
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
  @IsOptional() @IsString() @MaxLength(120) location?: string;
  @IsOptional() @IsBoolean() overrideWorkingHours?: boolean;
  /** Location, room and shared equipment for the visit (staff only). */
  @IsOptional() @IsString() @MaxLength(40) locationId?: string | null;
  @IsOptional() @IsString() @MaxLength(40) roomId?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) equipmentIds?: string[];
}

export class ChangeStatusDto {
  @IsIn(Object.values(AppointmentStatus)) status!: AppointmentStatus;
  /** Required when cancelling. */
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
  /** Staff: don't raise the practice's no-show or late-cancellation fee this time. */
  @IsOptional() @IsBoolean() waiveFee?: boolean;
}

export class ListAppointmentsDto {
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
  @IsOptional() @IsString() @MaxLength(40) providerId?: string;
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;

  /** Comma-separated statuses. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.split(",").filter(Boolean) : value))
  @IsIn(Object.values(AppointmentStatus), { each: true })
  status?: AppointmentStatus[];

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}

export class CreateSeriesDto extends CreateAppointmentDto {
  @IsIn(["WEEKLY", "BIWEEKLY", "MONTHLY"]) frequency!: "WEEKLY" | "BIWEEKLY" | "MONTHLY";
  @IsInt() @Min(2) @Max(52) occurrences!: number;
}

export class CancelSeriesDto {
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

export class CreateGroupDto {
  @IsString() @MaxLength(40) providerId!: string;
  @IsString() @MinLength(2) @MaxLength(120) title!: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsIn(VISIT_TYPES) visitType!: (typeof VISIT_TYPES)[number];
  @IsISO8601({ strict: true }) startsAt!: string;
  @IsISO8601({ strict: true }) endsAt!: string;
  @IsInt() @Min(2) @Max(100) capacity!: number;
  @IsOptional() @IsString() @MaxLength(40) locationId?: string | null;
  @IsOptional() @IsString() @MaxLength(40) roomId?: string | null;
  @IsOptional() @IsBoolean() openForPortal?: boolean;
  @IsOptional() @IsBoolean() overrideWorkingHours?: boolean;
}

export class JoinGroupDto {
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
}

export class GroupRangeDto {
  @IsOptional() @IsISO8601({ strict: true }) from?: string;
  @IsOptional() @IsISO8601({ strict: true }) to?: string;
}
