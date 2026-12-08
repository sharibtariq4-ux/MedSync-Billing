// API › Access › auth · request shapes (DTO) · used by: all portals (sign-in)
// What it does: The checked shapes of request bodies for the auth routes; bad input is rejected before it reaches a service.
import { IsString, MaxLength, MinLength } from "class-validator";

export class TwoFactorLoginDto {
  @IsString() @MinLength(20) @MaxLength(2000) challenge!: string;
  /** A 6-digit authenticator code or a recovery code (XXXX-XXXX). */
  @IsString() @MinLength(6) @MaxLength(20) code!: string;
}

export class TwoFactorCodeDto {
  @IsString() @MinLength(6) @MaxLength(20) code!: string;
}

export class DisableTwoFactorDto {
  @IsString() @MinLength(1) @MaxLength(128) password!: string;
  @IsString() @MinLength(6) @MaxLength(20) code!: string;
}
