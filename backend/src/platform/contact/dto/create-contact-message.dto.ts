// API › Platform › contact · request shapes (DTO) · used by: public website (contact form)
// What it does: The checked shapes of request bodies for the contact routes; bad input is rejected before it reaches a service.
import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class CreateContactMessageDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(150)
  subject!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(5000)
  message!: string;

  /** A hidden field that only spam bots fill in. */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  website?: string;
}
