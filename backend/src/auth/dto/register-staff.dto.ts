import { UserRole } from "@prisma/client";
import { Equals, IsBoolean, IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";

/** Staff roles that can be requested. The account stays PENDING_APPROVAL until an administrator approves it. */
export const REQUESTABLE_STAFF_ROLES = [
  UserRole.ADMIN,
  UserRole.DOCTOR,
  UserRole.RECEPTIONIST,
  UserRole.BILLING_SPECIALIST,
] as const;

export class RegisterStaffDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(63)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: "Practice code is not valid." })
  practiceCode?: string;

  @IsIn(REQUESTABLE_STAFF_ROLES)
  requestedRole!: (typeof REQUESTABLE_STAFF_ROLES)[number];

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  firstName!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  lastName!: string;

  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password!: string;

  @IsBoolean()
  @Equals(true, { message: "You must accept the terms and privacy notice." })
  acceptTerms!: boolean;
}
