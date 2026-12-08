// API › Access › auth · decorator · used by: all portals (sign-in)
// What it does: Marks a route that a user may call before choosing their own password (after a starter key or temporary password).
import { SetMetadata } from "@nestjs/common";

export const ALLOW_BEFORE_PASSWORD_CHANGE_KEY = "medsync:allow-before-password-change";

/**
 * Lets someone who signed in with the hospital's starter key use a route before choosing
 * their own password. Only what that step needs; AccessTokenGuard refuses everything else.
 */
export const AllowBeforePasswordChange = () => SetMetadata(ALLOW_BEFORE_PASSWORD_CHANGE_KEY, true);
