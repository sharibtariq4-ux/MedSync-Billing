// API › Access › auth · decorator · used by: all portals (sign-in)
// What it does: Marks the roles allowed to call a route (@Roles).
import { SetMetadata } from "@nestjs/common";
import { UserRole } from "@prisma/client";

export const ROLES_KEY = "medsync:roles";

export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);