import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from "class-validator";

/** Empty strings clear optional fields. The slug (practice code) is deliberately not editable. */
export class UpdateOrganizationDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;

  @IsOptional()
  @ValidateIf((_object, value) => value !== "")
  @IsEmail()
  @MaxLength(254)
  contactEmail?: string;

  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsString() @MaxLength(200) streetAddress?: string;
  @IsOptional() @IsString() @MaxLength(100) city?: string;
  @IsOptional() @IsString() @MaxLength(100) region?: string;
  @IsOptional() @IsString() @MaxLength(20) postalCode?: string;

  /** IANA zone; validated in the service. */
  @IsOptional() @IsString() @MaxLength(64) timezone?: string;

  /** US healthcare billing is USD-only for now. */
  @IsOptional() @IsIn(["USD"]) currency?: string;

  @IsOptional()
  @Matches(/^[A-Z0-9]{2,6}$/, { message: "Claim prefix must be 2–6 uppercase letters or numbers." })
  claimPrefix?: string;

  @IsOptional() @IsBoolean() allowPatientSelfRegistration?: boolean;
}
