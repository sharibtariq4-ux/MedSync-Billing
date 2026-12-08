// API › Clinical care › encounters · request shapes (DTO) · used by: Doctor and Biller
// What it does: The checked shapes of request bodies for the encounters routes; bad input is rejected before it reaches a service.
import { CodingStatus, EncounterStatus, FollowUpStatus } from "@prisma/client";
import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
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
import { MAX_DIAGNOSES, MAX_MODIFIERS, MAX_POINTERS, PROCEDURE_SYSTEMS } from "../code-format";

const NOTE_MAX = 20_000;

export class CreateEncounterDto {
  /** Start from the visit (preferred), or document an unscheduled encounter for a patient. */
  @IsOptional() @IsString() @MaxLength(40) appointmentId?: string;
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
  @IsOptional() @IsISO8601({ strict: true }) serviceAt?: string;
}

export class UpdateEncounterNoteDto {
  @IsOptional() @IsString() @MaxLength(500) chiefComplaint?: string;
  @IsOptional() @IsString() @MaxLength(NOTE_MAX) clinicalNote?: string;
  @IsOptional() @IsString() @MaxLength(NOTE_MAX) assessment?: string;
  @IsOptional() @IsString() @MaxLength(NOTE_MAX) plan?: string;
}

export class SignEncounterDto {
  /** Optional: a colleague asked to co-sign. A supervised provider's supervisor is always asked. */
  @IsOptional() @IsString() @MaxLength(40) cosignerId?: string;
}

export class AmendEncounterDto extends UpdateEncounterNoteDto {
  @IsString() @MinLength(5) @MaxLength(500) reason!: string;
}

export class DiagnosisInput {
  @IsString() @MaxLength(10) code!: string;
}

export class SetDiagnosesDto {
  /** In claim order; the first is the primary diagnosis. */
  @IsArray() @ArrayMaxSize(MAX_DIAGNOSES) @ValidateNested({ each: true }) @Type(() => DiagnosisInput)
  diagnoses!: DiagnosisInput[];
}

export class ProcedureInput {
  @IsIn(PROCEDURE_SYSTEMS) codeSystem!: (typeof PROCEDURE_SYSTEMS)[number];
  @IsString() @MaxLength(10) code!: string;
  /** Required for CPT (descriptions are AMA-licensed); HCPCS descriptions come from the code set. */
  @IsOptional() @IsString() @MaxLength(200) description?: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(999) units!: number;
  @IsArray() @ArrayMaxSize(MAX_MODIFIERS) @IsString({ each: true }) @MaxLength(2, { each: true }) modifiers!: string[];
  /** Sequence numbers (1-based) of the diagnoses this service treats. */
  @IsArray() @ArrayMaxSize(MAX_POINTERS) @IsInt({ each: true }) @Min(1, { each: true }) @Max(MAX_DIAGNOSES, { each: true })
  diagnosisPointers!: number[];
}

export class SetProceduresDto {
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ProcedureInput)
  procedures!: ProcedureInput[];
}

export class CodingQueryDto {
  @IsString() @MinLength(5) @MaxLength(2000) question!: string;
}

export class CodingAnswerDto {
  @IsString() @MinLength(2) @MaxLength(2000) answer!: string;
}

export class ListEncountersDto {
  @IsOptional() @IsString() @MaxLength(40) after?: string;
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
  @IsOptional() @IsString() @MaxLength(40) providerId?: string;

  /** Comma-separated encounter statuses. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.split(",").filter(Boolean) : value))
  @IsIn(Object.values(EncounterStatus), { each: true })
  status?: EncounterStatus[];

  /** Comma-separated coding statuses. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.split(",").filter(Boolean) : value))
  @IsIn(Object.values(CodingStatus), { each: true })
  codingStatus?: CodingStatus[];

  /** Doctors: true lists only their own encounters (the default without a patient filter). */
  @IsOptional() @Transform(({ value }) => value === "true" || value === true) @IsBoolean() mine?: boolean;

  /** Doctors: signed notes waiting for my co-signature. */
  @IsOptional() @Transform(({ value }) => value === "true" || value === true) @IsBoolean() awaitingMyCosign?: boolean;

  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(200) limit?: number;
}

export class SearchCodesDto {
  @IsIn(["ICD10CM", "HCPCS"]) system!: "ICD10CM" | "HCPCS";
  @IsString() @MinLength(2) @MaxLength(80) q!: string;
  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(50) limit?: number;
}

export class CreateFollowUpDto {
  @IsOptional() @IsString() @MaxLength(40) encounterId?: string;
  /** Required without an encounter. */
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
  /** Defaults to the encounter's provider, or the doctor's own provider record. */
  @IsOptional() @IsString() @MaxLength(40) providerId?: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: "dueDate must be a YYYY-MM-DD date" }) dueDate!: string;
  @IsString() @MinLength(3) @MaxLength(300) reason!: string;
}

export class UpdateFollowUpDto {
  @IsIn([FollowUpStatus.SCHEDULED, FollowUpStatus.COMPLETED, FollowUpStatus.CANCELLED, FollowUpStatus.OPEN])
  status!: FollowUpStatus;
  /** Required when marking SCHEDULED: the booked visit. */
  @IsOptional() @IsString() @MaxLength(40) appointmentId?: string;
}

export class ListFollowUpsDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.split(",").filter(Boolean) : value))
  @IsIn(Object.values(FollowUpStatus), { each: true })
  status?: FollowUpStatus[];
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(200) limit?: number;
}
