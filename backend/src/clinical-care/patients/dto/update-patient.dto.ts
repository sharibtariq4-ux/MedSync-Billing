// API › Clinical care › patients · request shapes (DTO) · used by: Receptionist, Doctor, Biller and Admin; Patient (own record)
// What it does: The checked shapes of request bodies for the patients routes; bad input is rejected before it reaches a service.
import { PatientStatus } from "@prisma/client";
import { IsBoolean, IsDateString, IsEmail, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from "class-validator";

export class UpdatePatientDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  firstName?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  lastName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  fatherName?: string;

  /** Age in years, when the date of birth isn't known. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(130)
  age?: number;

  /** CNIC or other ID card number. Saved encrypted and never sent back. */
  @IsOptional()
  @IsString()
  @MaxLength(30)
  nationalId?: string;

  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  sex?: string;

  @IsOptional()
  @IsEnum(PatientStatus)
  status?: PatientStatus;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  region?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  postalCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  insuranceCompany?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  memberId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  groupNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  policyHolder?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  policyHolderRelationship?: string;

  @IsOptional()
  @IsDateString()
  policyStartDate?: string;

  @IsOptional()
  @IsDateString()
  policyEndDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  emergencyContactName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  emergencyContactRelationship?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  emergencyContactPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  medicalHistory?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  allergies?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  medications?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  referralSource?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  referralDetail?: string;

  /** Consent to appointment texts. Turning it on records when consent was given. */
  @IsOptional()
  @IsBoolean()
  smsOptIn?: boolean;
}
