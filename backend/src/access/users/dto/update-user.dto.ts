// API › Access › users · request shapes (DTO) · used by: Admin › User Management
// What it does: The checked shapes of request bodies for the users routes; bad input is rejected before it reaches a service.
import { UserRole, UserStatus } from "@prisma/client";
import { Transform } from "class-transformer";
import { IsIn, IsOptional } from "class-validator";

export class UpdateUserDto {
  /** ACTIVE also approves a PENDING_APPROVAL sign-up; INACTIVE declines it. */
  @IsOptional() @IsIn([UserStatus.ACTIVE, UserStatus.INACTIVE]) status?: UserStatus;
  /** Staff roles only; patient accounts are tied to a chart and can't change role. */
  @IsOptional() @IsIn([UserRole.ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST, UserRole.BILLING_SPECIALIST]) role?: UserRole;
}

export class ListUsersDto {
  @IsOptional() @IsIn(Object.values(UserRole)) role?: UserRole;
  @IsOptional() @IsIn(Object.values(UserStatus)) status?: UserStatus;
  @IsOptional() @Transform(({ value }) => (typeof value === "string" ? value.trim() : value)) q?: string;
}
