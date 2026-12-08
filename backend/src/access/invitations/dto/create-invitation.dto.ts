// API › Access › invitations · request shapes (DTO) · used by: Admin and Receptionist
// What it does: The checked shapes of request bodies for the invitations routes; bad input is rejected before it reaches a service.
import { UserRole } from "@prisma/client";
import { IsEmail, IsEnum, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class CreateInvitationDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsEnum(UserRole)
  role!: UserRole;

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

  /** Required for PATIENT invitations: the existing chart the portal account will be linked to. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  patientId?: string;

  /** Optional for DOCTOR invitations: the provider record the account will be linked to. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  providerId?: string;
}
