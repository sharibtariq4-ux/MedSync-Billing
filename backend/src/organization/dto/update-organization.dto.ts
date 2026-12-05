import { CURRENCIES } from "../../common/currency";
import { IsBoolean, IsEmail, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUrl, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from "class-validator";

export class ExchangeRateDto {
  /** Rupees for one US dollar. Null hides the other currency. */
  @ValidateIf((dto: ExchangeRateDto) => dto.pkrPerUsd !== null)
  @IsNumber({ maxDecimalPlaces: 4 })
  pkrPerUsd!: number | null;
}

/** Empty strings clear optional fields. The slug (practice code) is deliberately not editable. */
export class UpdateOrganizationDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;

  @IsOptional()
  @ValidateIf((_object, value) => value !== "")
  @IsEmail()
  @MaxLength(254)
  contactEmail?: string;

  @IsOptional() @IsString() @MaxLength(40) phone?: string;

  /** People type this, or the hospital code, on the sign-up form. */
  @IsOptional() @IsEmail({}, { message: "Enter a valid hospital email." }) @MaxLength(254) hospitalEmail?: string;
  /** The hospital's WhatsApp number, with the country code (+92...). Used to share IDs and QR codes. */
  @IsOptional() @Matches(/^$|^\+?[0-9][0-9 -]{6,19}$/, { message: "Enter the WhatsApp number with the country code, such as +92 300 1234567." }) whatsappNumber?: string;
  /** How many days a new staff ID works. */
  @IsOptional() @IsInt() @Min(1) @Max(365) idExpiryDays?: number;
  /** Also email administrators about each new sign-up. */
  @IsOptional() @IsBoolean() emailNewSignUps?: boolean;
  @IsOptional() @IsString() @MaxLength(200) streetAddress?: string;
  @IsOptional() @IsString() @MaxLength(100) city?: string;
  @IsOptional() @IsString() @MaxLength(100) region?: string;
  @IsOptional() @IsString() @MaxLength(20) postalCode?: string;

  /** IANA zone; validated in the service. */
  @IsOptional() @IsString() @MaxLength(64) timezone?: string;

  /** What patients are charged in. The database stops it changing once money is recorded. */
  @IsOptional() @IsIn(CURRENCIES) currency?: string;

  @IsOptional()
  @Matches(/^[A-Z0-9]{2,6}$/, { message: "Claim prefix must be 2–6 uppercase letters or numbers." })
  claimPrefix?: string;

  @IsOptional() @IsBoolean() allowPatientSelfRegistration?: boolean;
  /** Staff must turn on two-step sign-in. */
  @IsOptional() @IsBoolean() requireTwoFactor?: boolean;
  /** Video visit server, e.g. https://meet.example.org (self-hosted Jitsi). Empty = public Jitsi Meet. */
  @IsOptional() @ValidateIf((_object, value) => value !== "") @IsUrl({ protocols: ["https"], require_protocol: true }) @MaxLength(200) telehealthBaseUrl?: string;
  @IsOptional() @IsBoolean() reviewRequestsEnabled?: boolean;
  @IsOptional() @ValidateIf((_object, value) => value !== "") @IsUrl({ protocols: ["https"], require_protocol: true }) @MaxLength(500) publicReviewUrl?: string;

  /** Billing NPI (10 digits, check digit verified in the service). Empty clears it. */
  @IsOptional() @Matches(/^(\d{10})?$/, { message: "The billing NPI is 10 digits." }) billingNpi?: string;
  @IsOptional() @Matches(/^([0-9]{3}[0-9A-Za-z]{6}[Xx])?$/, { message: "A taxonomy code is 10 characters ending in X, like 207Q00000X." }) billingTaxonomyCode?: string;

  /** Employer Identification Number, e.g. 12-3456789. Empty clears it. */
  @IsOptional() @Matches(/^(\d{2}-?\d{7})?$/, { message: "Enter the tax ID as 12-3456789." }) taxId?: string;
}
