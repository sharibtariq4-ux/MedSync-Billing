import { IsString, MaxLength } from "class-validator";

export class SwitchHospitalDto {
  @IsString()
  @MaxLength(40)
  organizationId!: string;
}
