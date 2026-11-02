import { UserRole } from "@prisma/client";
import { IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class LoginDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;

  /** The portal used to sign in. When present, the account's role must match it. */
  @IsOptional()
  @IsIn(Object.values(UserRole))
  portal?: UserRole;
}
