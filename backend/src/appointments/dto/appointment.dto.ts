import { AppointmentStatus } from "@prisma/client";
import { Transform } from "class-transformer";
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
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
  /** Staff only: book outside the provider's working hours on purpose. */
  @IsOptional() @IsBoolean() overrideWorkingHours?: boolean;
}

export class UpdateAppointmentDto {
  @IsOptional() @IsString() @MaxLength(40) providerId?: string;
  @IsOptional() @IsISO8601({ strict: true }) startsAt?: string;
  @IsOptional() @IsISO8601({ strict: true }) endsAt?: string;
  @IsOptional() @IsIn(VISIT_TYPES) visitType?: (typeof VISIT_TYPES)[number];
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
  @IsOptional() @IsString() @MaxLength(120) location?: string;
  @IsOptional() @IsBoolean() overrideWorkingHours?: boolean;
}

export class ChangeStatusDto {
  @IsIn(Object.values(AppointmentStatus)) status!: AppointmentStatus;
  /** Required when cancelling. */
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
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
