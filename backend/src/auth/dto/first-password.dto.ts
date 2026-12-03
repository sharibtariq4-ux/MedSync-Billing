import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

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
}
