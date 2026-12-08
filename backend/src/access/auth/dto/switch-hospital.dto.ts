// API › Access › auth · request shapes (DTO) · used by: all portals (sign-in)
// What it does: The checked shapes of request bodies for the auth routes; bad input is rejected before it reaches a service.
import { IsString, MaxLength } from "class-validator";

export class SwitchHospitalDto {
  @IsString()
  @MaxLength(40)
  organizationId!: string;
}
