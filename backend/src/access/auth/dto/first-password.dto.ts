// API › Access › auth · request shapes (DTO) · used by: all portals (sign-in)
// What it does: The checked shapes of request bodies for the auth routes; bad input is rejected before it reaches a service.
import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";

/** The person's own password after signing in with the starter key. */
export class FirstPasswordDto {
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password!: string;

  /** Needed only when the ID was made without an email address. */
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  /** A bought hospital's first administrator confirms (or corrects) these. */
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  hospitalName?: string;

  @IsOptional()
  @IsEmail({}, { message: "Enter a valid hospital email." })
  @MaxLength(254)
  hospitalEmail?: string;

  @IsOptional()
  @Matches(/^[A-Za-z0-9]{2,12}-\d{3,6}$/, { message: "Use a hospital code like SHIFA-123." })
  hospitalCode?: string;
}
