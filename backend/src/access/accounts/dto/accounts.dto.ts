// API › Access › accounts · request shapes (DTO) · used by: Admin panel, sign-up and all portals
// What it does: The checked shapes of request bodies for the accounts routes; bad input is rejected before it reaches a service.
import { AccountType, UserRole } from "@prisma/client";
import { FEATURES } from "../../../platform/common/entitlements";
import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsBoolean,
  IsEmail,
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
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { CURRENCIES } from "../../../platform/common/currency";
import { VISIT_TYPES } from "../../../front-desk/appointments/dto/appointment.dto";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MEMBER_CODE = /^(PAT|DOC|REC|BILL|ADM)-\d{4,10}$/i;
export const GENDERS = ["Male", "Female", "Other"];
export const SHIFTS = ["Morning", "Evening", "Night"];
const STAFF_ROLES = [UserRole.DOCTOR, UserRole.RECEPTIONIST, UserRole.BILLING_SPECIALIST, UserRole.ADMIN];
const PAID_TYPES = [AccountType.SOLO_DOCTOR, AccountType.SMALL_PRACTICE, AccountType.HOSPITAL, AccountType.BILLING_AGENCY];
const money = { maxDecimalPlaces: 2 };

export class TimingsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(7) @IsIn(DAYS, { each: true }) days!: string[];
  @Matches(TIME, { message: "Enter a valid start time." }) start!: string;
  @Matches(TIME, { message: "Enter a valid end time." }) end!: string;
}

export class HospitalLookupDto {
  @IsOptional() @IsEmail({}, { message: "Enter a valid hospital email." }) @MaxLength(254) hospitalEmail?: string;
  @IsOptional() @IsString() @MaxLength(40) hospitalCode?: string;
  /** The code under a patient's QR code, or the scanned link. */
  @IsOptional() @IsString() @MaxLength(300) qrCode?: string;
}

export class JoinHospitalDto extends HospitalLookupDto {}

export class SignUpDto extends HospitalLookupDto {
  @IsIn(Object.values(UserRole)) role!: UserRole;
  @IsString() @MinLength(1, { message: "Enter your first name." }) @MaxLength(80) firstName!: string;
  @IsString() @MinLength(1, { message: "Enter your surname." }) @MaxLength(80) lastName!: string;
  @IsString() @MinLength(1, { message: "Enter your father's name." }) @MaxLength(120) fatherName!: string;
  /** With the country code, e.g. +923001234567. */
  @IsString() @MaxLength(20) phone!: string;
  @Matches(MEMBER_CODE, { message: "Enter the ID you were given, such as PAT-1001." }) memberCode!: string;
  @IsInt() @Min(0) @Max(130) age!: number;
  @IsString() @MinLength(3, { message: "Enter your address." }) @MaxLength(200) address!: string;
  @IsEmail({}, { message: "Enter a valid email address." }) @MaxLength(254) email!: string;
  @IsString() @MinLength(12, { message: "Use at least 12 characters for the password." }) @MaxLength(128) password!: string;
  @IsIn(GENDERS, { message: "Choose a gender." }) gender!: string;
  @IsOptional() @IsString() @MinLength(5) @MaxLength(30) nationalId?: string;
  @IsOptional() @IsString() @MaxLength(20) emergencyPhone?: string;
  @IsBoolean() @Equals(true, { message: "You must accept the terms and privacy notice." }) acceptTerms!: boolean;
  /** Checked again on the server when the form sends it. */
  @IsOptional() @IsString() @MaxLength(128) confirmPassword?: string;

  /* Doctors (checked in the service) */
  @IsOptional() @IsString() @MaxLength(120) specialty?: string;
  @IsOptional() @IsInt() @Min(0) @Max(80) experienceYears?: number;
  @IsOptional() @IsString() @MaxLength(200) qualification?: string;
  @IsOptional() @IsString() @MaxLength(60) licenseNumber?: string;
  @IsOptional() @IsNumber(money) @Min(0) @Max(1_000_000) consultationFee?: number;
  @IsOptional() @ValidateNested() @Type(() => TimingsDto) timings?: TimingsDto;

  /* Receptionists */
  @ValidateIf((dto: SignUpDto) => dto.role === UserRole.RECEPTIONIST)
  @IsIn(SHIFTS, { message: "Choose your shift." })
  shift?: string;
}

/** The sign-up details a person asked to make changes can edit. Their ID, hospital, email and password stay. */
export class ResubmitDto {
  @IsString() @MaxLength(2000) token!: string;
  @IsString() @MinLength(1, { message: "Enter your first name." }) @MaxLength(80) firstName!: string;
  @IsString() @MinLength(1, { message: "Enter your surname." }) @MaxLength(80) lastName!: string;
  @IsString() @MinLength(1, { message: "Enter your father's name." }) @MaxLength(120) fatherName!: string;
  @IsString() @MaxLength(20) phone!: string;
  @IsInt() @Min(0) @Max(130) age!: number;
  @IsString() @MinLength(3, { message: "Enter your address." }) @MaxLength(200) address!: string;
  @IsIn(GENDERS, { message: "Choose a gender." }) gender!: string;
  /** Empty keeps the number already saved. */
  @IsOptional() @ValidateIf((_dto, value) => value !== "") @IsString() @MinLength(5) @MaxLength(30) nationalId?: string;
  @IsOptional() @IsString() @MaxLength(20) emergencyPhone?: string;
  @IsOptional() @IsString() @MaxLength(120) specialty?: string;
  @IsOptional() @IsInt() @Min(0) @Max(80) experienceYears?: number;
  @IsOptional() @IsString() @MaxLength(200) qualification?: string;
  @IsOptional() @IsString() @MaxLength(60) licenseNumber?: string;
  @IsOptional() @IsNumber(money) @Min(0) @Max(1_000_000) consultationFee?: number;
  @IsOptional() @ValidateNested() @Type(() => TimingsDto) timings?: TimingsDto;
  @IsOptional() @IsIn(SHIFTS, { message: "Choose your shift." }) shift?: string;
}

export class ResubmitTokenDto {
  @IsString() @MaxLength(2000) token!: string;
}

export class RejectDto {
  @IsString() @MinLength(3, { message: "Write the reason. The person will see it." }) @MaxLength(500) reason!: string;
}

export class ChangesDto {
  @IsString() @MinLength(3, { message: "Write what should be changed." }) @MaxLength(1000) note!: string;
}

export class ResetLinkDto {
  /** EMAIL or SMS sends it; COPY returns a link to share yourself. Every link works once, for 30 minutes. */
  @IsIn(["EMAIL", "SMS", "COPY"]) via!: "EMAIL" | "SMS" | "COPY";
}

/** A patient chart with only an ID, for the QR code. The patient fills in the rest when they sign up. */
export class NewPatientIdDto {
  @IsOptional() @IsString() @MaxLength(80) firstName?: string;
  @IsOptional() @IsString() @MaxLength(80) lastName?: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
}

export class QrPreviewDto {
  @IsString() @MaxLength(300) qrCode!: string;
}

export class CreateEnrollmentCodeDto {
  @IsString() @MaxLength(40) patientId!: string;
  /** An existing visit, or a doctor and time to book one now. */
  @IsOptional() @IsString() @MaxLength(40) appointmentId?: string;
  @IsOptional() @IsString() @MaxLength(40) providerId?: string;
  @IsOptional() @IsISO8601({ strict: true }) startsAt?: string;
  @IsOptional() @IsIn(VISIT_TYPES) visitType?: (typeof VISIT_TYPES)[number];
}

/* ---------- One-time codes ---------- */

export class RequestCodeDto {
  @IsString() @MinLength(3) @MaxLength(254) identifier!: string;
  @IsIn(["EMAIL", "SMS"]) channel!: "EMAIL" | "SMS";
  @IsIn(["LOGIN", "RESET"]) purpose!: "LOGIN" | "RESET";
  /** Administrators also send their email. */
  @IsOptional() @IsEmail() @MaxLength(254) email?: string;
}

export class CodeLoginDto {
  @IsString() @MinLength(3) @MaxLength(254) identifier!: string;
  @Matches(/^\d{6}$/, { message: "Enter the 6-digit code." }) code!: string;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @IsIn(Object.values(UserRole)) portal?: UserRole;
  /** "Your hospital": its email or code. */
  @IsOptional() @IsString() @MaxLength(254) hospital?: string;
}

export class CodeResetDto {
  @IsString() @MinLength(3) @MaxLength(254) identifier!: string;
  @Matches(/^\d{6}$/, { message: "Enter the 6-digit code." }) code!: string;
  @IsString() @MinLength(12, { message: "Use at least 12 characters for the password." }) @MaxLength(128) password!: string;
}

/* ---------- Admin Panel ---------- */

export class PanelQueryDto {
  @IsOptional() @IsString() @MaxLength(80) q?: string;
  @IsOptional() @IsString() @MaxLength(40) organizationId?: string;
  @IsOptional() @IsString() @MaxLength(40) after?: string;
}

export class PeopleQueryDto extends PanelQueryDto {
  @IsIn(Object.values(UserRole)) role!: UserRole;
  @IsOptional() @IsIn(["PENDING", "ACTIVE", "SUSPENDED", "REJECTED"]) status?: "PENDING" | "ACTIVE" | "SUSPENDED" | "REJECTED";
  @IsOptional() @IsString() @MaxLength(120) specialty?: string;
  @IsOptional() @IsIn(SHIFTS) shift?: string;
}

export class ApprovalsQueryDto {
  @IsOptional() @IsIn(Object.values(UserRole)) role?: UserRole;
  @IsOptional() @IsString() @MaxLength(40) organizationId?: string;
}

export class IdsQueryDto {
  @IsOptional() @IsIn([UserRole.DOCTOR, UserRole.RECEPTIONIST, UserRole.BILLING_SPECIALIST, UserRole.ADMIN]) role?: UserRole;
  @IsOptional() @IsIn(["UNUSED", "USED", "EXPIRED", "REVOKED"]) status?: "UNUSED" | "USED" | "EXPIRED" | "REVOKED";
  @IsOptional() @IsString() @MaxLength(40) organizationId?: string;
}

export class OrganizationDto {
  @IsString() @MaxLength(40) organizationId!: string;
}

export class SetAccessDto {
  @IsIn(["ON", "OFF", "BLOCKED"]) access!: "ON" | "OFF" | "BLOCKED";
  /** Super Admin only: change it in every hospital this person uses. */
  @IsOptional() @IsBoolean() everywhere?: boolean;
}

export class ExtendPlanDto {
  @IsInt() @Min(1) @Max(24) months!: number;
}

export class EnabledDto {
  @IsBoolean() enabled!: boolean;
}

export class EditPersonDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) firstName?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) lastName?: string;
  @IsOptional() @IsString() @MaxLength(120) fatherName?: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsIn([...SHIFTS, ""]) shift?: string;
  /** "" means no department. */
  @IsOptional() @IsString() @MaxLength(40) departmentId?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) specialty?: string;
  @IsOptional() @IsInt() @Min(0) @Max(80) experienceYears?: number;
  @IsOptional() @IsNumber(money) @Min(0) @Max(1_000_000) consultationFee?: number;
  /** A doctor's weekly timetable: the same From/To on each chosen day. */
  @IsOptional() @ValidateNested() @Type(() => TimingsDto) timings?: TimingsDto;
}

export class CreateIdDto {
  @IsIn(STAFF_ROLES) role!: UserRole;
  @IsString() @MaxLength(40) organizationId!: string;
  /** Optional expected details, checked against the sign-up. */
  @IsOptional() @IsString() @MaxLength(80) firstName?: string;
  @IsOptional() @IsString() @MaxLength(80) lastName?: string;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  /** Defaults to the hospital's setting (14 days unless changed). */
  @IsOptional() @IsInt() @Min(1) @Max(365) expiresInDays?: number;
}

export class ChatPermissionDto {
  @IsString() @MaxLength(40) organizationId!: string;
  @IsString() @MaxLength(40) userAId!: string;
  @IsString() @MaxLength(40) userBId!: string;
  @IsBoolean() enabled!: boolean;
}

export class CreateAccountDto {
  @IsIn(PAID_TYPES, { message: "Choose the package type first." }) type!: AccountType;
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsOptional() @Matches(/^[A-Za-z0-9]{2,12}-\d{3,6}$/, { message: "Use a code like SHIFA-123." }) joinCode?: string;
  @IsEmail({}, { message: "Enter a valid hospital email." }) @MaxLength(254) hospitalEmail!: string;
  @IsString() @MaxLength(60) timezone!: string;
  /** What this account's patients are charged in. */
  @IsIn(CURRENCIES, { message: "Choose PKR or USD." }) currency!: string;
  @IsIn(["MONTHLY", "YEARLY"]) cycle!: "MONTHLY" | "YEARLY";
  /** Defaults to the package price. */
  @IsOptional() @IsNumber(money) @Min(0) @Max(100_000_000) price?: number;
}

export class ChangePackageDto {
  @IsIn(PAID_TYPES) type!: AccountType;
  @IsIn(["MONTHLY", "YEARLY"]) cycle!: "MONTHLY" | "YEARLY";
  @IsOptional() @IsNumber(money) @Min(0) @Max(100_000_000) price?: number;
}

export class UpdateAccountDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsEmail() @MaxLength(254) hospitalEmail?: string;
  @IsOptional() @Matches(/^[A-Za-z0-9]{2,12}-\d{3,6}$/, { message: "Use a code like SHIFA-123." }) joinCode?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

const limit = () => Transform(({ value }) => (value === "" ? null : value));

/** A null limit means unlimited. */
export class UpdatePlanDto {
  @IsString() @MinLength(2) @MaxLength(60) name!: string;
  @IsNumber(money) @Min(0) @Max(100_000_000) monthlyPrice!: number;
  @IsNumber(money) @Min(0) @Max(100_000_000) yearlyPrice!: number;
  @Matches(/^[A-Z]{3}$/, { message: "Enter a 3-letter currency code, such as PKR." }) currency!: string;
  @limit() @ValidateIf((_, value) => value !== null) @IsInt() @Min(0) @Max(100_000) maxDoctors!: number | null;
  @limit() @ValidateIf((_, value) => value !== null) @IsInt() @Min(0) @Max(100_000) maxReceptionists!: number | null;
  @limit() @ValidateIf((_, value) => value !== null) @IsInt() @Min(0) @Max(100_000) maxBillers!: number | null;
  @limit() @ValidateIf((_, value) => value !== null) @IsInt() @Min(0) @Max(10_000_000) maxPatientsPerMonth!: number | null;
  @limit() @ValidateIf((_, value) => value !== null) @IsInt() @Min(0) @Max(100_000) maxConnections!: number | null;
  /** Portals people in this package can sign in to. */
  @IsOptional() @IsArray() @IsIn(Object.values(UserRole), { each: true }) portals?: UserRole[];
  /** Extra features, such as WHATSAPP_SHARING. */
  @IsOptional() @IsArray() @IsIn([...FEATURES], { each: true }) features?: string[];
}

export class DepartmentDto {
  @IsString() @MaxLength(40) organizationId!: string;
  @IsString() @MinLength(2) @MaxLength(80) name!: string;
}

/* ---------- My details ---------- */

export class MyDetailsDto {
  @IsOptional() @IsString() @MaxLength(120) fatherName?: string;
  @IsOptional() @IsInt() @Min(0) @Max(130) age?: number;
  @IsOptional() @IsIn(GENDERS) gender?: string;
  @IsOptional() @IsString() @MaxLength(200) address?: string;
  @IsOptional() @IsString() @MaxLength(20) emergencyPhone?: string;
  @IsOptional() @IsString() @MinLength(5) @MaxLength(30) nationalId?: string;
}
