import { UserRole, UserStatus } from "@prisma/client";
import { Transform } from "class-transformer";
import { IsIn, IsOptional } from "class-validator";

export class UpdateUserDto {
  @IsOptional() @IsIn([UserStatus.ACTIVE, UserStatus.INACTIVE]) status?: UserStatus;
  /** Staff roles only; patient accounts are tied to a chart and can't change role. */
  @IsOptional() @IsIn([UserRole.ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST, UserRole.BILLING_SPECIALIST]) role?: UserRole;
}

export class ListUsersDto {
  @IsOptional() @IsIn(Object.values(UserRole)) role?: UserRole;
  @IsOptional() @IsIn(Object.values(UserStatus)) status?: UserStatus;
  @IsOptional() @Transform(({ value }) => (typeof value === "string" ? value.trim() : value)) q?: string;
}
