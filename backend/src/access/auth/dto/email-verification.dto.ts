// API › Access › auth · request shapes (DTO) · used by: all portals (sign-in)
// What it does: The checked shapes of request bodies for the auth routes; bad input is rejected before it reaches a service.
import { IsEmail, IsString, Matches, MaxLength, MinLength } from "class-validator";

export class VerifyEmailDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @Matches(/^\d{6}$/, { message: "Enter the 6-digit code from your email." })
  code!: string;
}

/** An email address or an ID such as PAT-1001. */
export class IdentifierDto {
  @IsString()
  @MinLength(3)
  @MaxLength(254)
  identifier!: string;
}

export class EmailOnlyDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}
