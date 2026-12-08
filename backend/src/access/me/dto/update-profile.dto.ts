// API › Access › me · request shapes (DTO) · used by: all portals (own profile and settings)
// What it does: The checked shapes of request bodies for the me routes; bad input is rejected before it reaches a service.
import { Type } from "class-transformer";
import { IsOptional, IsString, Matches, MaxLength, MinLength, ValidateNested } from "class-validator";

/** Contact details a patient may update on their own chart. Name, birth date and insurance stay staff-managed. */
class PatientSelfDto {
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsString() @MaxLength(200) address?: string;
  @IsOptional() @IsString() @MaxLength(100) city?: string;
  @IsOptional() @IsString() @MaxLength(100) region?: string;
  @IsOptional() @IsString() @MaxLength(20) postalCode?: string;
  @IsOptional() @IsString() @MaxLength(160) emergencyContactName?: string;
  @IsOptional() @IsString() @MaxLength(80) emergencyContactRelationship?: string;
  @IsOptional() @IsString() @MaxLength(40) emergencyContactPhone?: string;
}

/** Professional details a doctor may update. Changing the license resets its verification. */
class ProviderSelfDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) specialty?: string;
  @IsOptional() @IsString() @MaxLength(500) qualifications?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9-]*$/, { message: "License number may contain only letters, numbers and hyphens." })
  licenseNumber?: string;

  @IsOptional()
  @IsString()
  @Matches(/^([A-Z]{2})?$/, { message: "License state must be a two-letter US state code." })
  licenseState?: string;
}

export class UpdateProfileDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) firstName?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) lastName?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsString() @MaxLength(80) jobTitle?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => PatientSelfDto)
  patient?: PatientSelfDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => ProviderSelfDto)
  provider?: ProviderSelfDto;
}
