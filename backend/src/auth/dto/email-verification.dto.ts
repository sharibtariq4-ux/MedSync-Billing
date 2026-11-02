import { IsEmail, IsString, Matches, MaxLength } from "class-validator";

export class VerifyEmailDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @Matches(/^\d{6}$/, { message: "Enter the 6-digit code from your email." })
  code!: string;
}

export class EmailOnlyDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}
