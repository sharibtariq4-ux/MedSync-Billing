// API › Access › me · request shapes (DTO) · used by: all portals (own profile and settings)
// What it does: The checked shapes of request bodies for the me routes; bad input is rejected before it reaches a service.
import { IsString, MaxLength, MinLength } from "class-validator";

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;

  @IsString()
  @MinLength(12, { message: "New password must be at least 12 characters." })
  @MaxLength(128)
  newPassword!: string;
}
