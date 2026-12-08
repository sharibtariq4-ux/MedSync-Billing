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
