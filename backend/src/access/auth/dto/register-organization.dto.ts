// API › Access › auth · request shapes (DTO) · used by: all portals (sign-in)
// What it does: The checked shapes of request bodies for the auth routes; bad input is rejected before it reaches a service.
import { IsEmail, IsString, Matches, MaxLength, MinLength } from "class-validator";

export class RegisterOrganizationDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  organizationName!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(63)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  organizationSlug!: string;

  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password!: string;

  @IsString()
  @MinLength(16)
  @MaxLength(256)
  bootstrapToken!: string;
}