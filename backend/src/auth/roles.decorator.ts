import { SetMetadata } from "@nestjs/common";
import { UserRole } from "@prisma/client";

export const ROLES_KEY = "medsync:roles";

export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);