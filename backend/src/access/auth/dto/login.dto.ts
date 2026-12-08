// API › Access › auth · request shapes (DTO) · used by: all portals (sign-in)
// What it does: The checked shapes of request bodies for the auth routes; bad input is rejected before it reaches a service.
import { UserRole } from "@prisma/client";
import { IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class LoginDto {
  /** An ID such as PAT-1001, or an email address. Administrators send their ID here and their email below. */
  @IsString()
  @MinLength(3)
  @MaxLength(254)
  identifier!: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;

  /** "Your hospital": the hospital's email or its code. Administrators must use the code. */
  @IsOptional()
  @IsString()
  @MaxLength(254)
  hospital?: string;

  /** The portal used to sign in. When present, the account's role must match it. */
  @IsOptional()
  @IsIn(Object.values(UserRole))
  portal?: UserRole;
}
