// API › Access › auth · decorator · used by: all portals (sign-in)
// What it does: Marks the permissions a route needs (@RequirePermissions).
import { SetMetadata } from "@nestjs/common";
import { Permission } from "./permissions";

export const PERMISSIONS_KEY = "medsync:permissions";

/** Requires every listed permission. Use with AccessTokenGuard and PermissionsGuard. */
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
