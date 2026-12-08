// API › Clinical care › patient-records · helper · used by: Receptionist, Doctor and Patient
// What it does: The checked shapes of request bodies for documents, forms and the waitlist.
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsISO8601, IsObject, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";
import { FORM_KINDS } from "./forms.service";
import { WAITLIST_STATUSES } from "./waitlist.service";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = { message: "Use a YYYY-MM-DD date." };

export class DocumentMetaDto {
  @IsOptional() @IsString() @MaxLength(20) category?: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  /** Multipart fields arrive as strings. */
  @IsOptional() @IsIn(["true", "false", true, false]) sharedWithPatient?: boolean | string;
}

export class UpdateDocumentDto {
  @IsOptional() @IsString() @MaxLength(20) category?: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string | null;
  @IsOptional() @IsBoolean() sharedWithPatient?: boolean;
}

export class FormTemplateDto {
  @IsOptional() @IsString() @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsIn(FORM_KINDS) kind!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) fields?: unknown[];
  @IsOptional() @IsBoolean() autoSend?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) visitTypes?: string[];
  @IsOptional() @IsString() @MaxLength(60) fromLibrary?: string;
}

export class UpdateFormTemplateDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string | null;
  @IsOptional() @IsIn(FORM_KINDS) kind?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) fields?: unknown[];
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsBoolean() autoSend?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) visitTypes?: string[];
}

export class SendFormDto {
  @IsString() @MaxLength(40) templateId!: string;
  @IsString() @MaxLength(40) patientId!: string;
  @IsOptional() @IsString() @MaxLength(40) appointmentId?: string;
  @IsOptional() @Matches(DATE, DATE_MESSAGE) dueAt?: string;
}

export class CompleteFormDto {
  @IsObject() answers!: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(120) signatureName?: string;
}

export class WaitlistDto {
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
  @IsOptional() @IsString() @MaxLength(40) providerId?: string | null;
  @IsOptional() @IsString() @MaxLength(40) visitType?: string | null;
  @IsOptional() @Matches(DATE, DATE_MESSAGE) earliestDate?: string | null;
  @IsOptional() @Matches(DATE, DATE_MESSAGE) latestDate?: string | null;
  @IsOptional() @IsString() @MaxLength(200) preferredTimes?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string | null;
}

export class UpdateWaitlistDto extends WaitlistDto {
  @IsOptional() @IsIn(WAITLIST_STATUSES) status?: (typeof WAITLIST_STATUSES)[number];
  @IsOptional() @IsISO8601({ strict: true }) offeredSlot?: string | null;
}
