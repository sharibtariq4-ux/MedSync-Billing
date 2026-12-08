// API › Access › auth · helper · used by: all portals (sign-in)
// What it does: Helpers for the first sign-in with a hospital's starter key, before the person has an email or password of their own.
import { User } from "@prisma/client";

/**
 * A hospital's starter key: one shared first sign-in key an administrator makes once (or again,
 * if it leaks). Anyone with an ID the hospital created, which nobody has used yet, signs in with
 * that ID and the key, then must choose their own password before anything else opens. After
 * that the key no longer works for them.
 */

/** Signs in an unused ID with a starter key. Returns the new account, or null if it doesn't match. */
export type FirstSignInHandler = (input: { code: string; key: string; email?: string; ipAddress?: string }) => Promise<User | null>;

/** Accounts made from an ID with no email get this address until the person adds theirs. */
const STAND_IN_DOMAIN = "starter.medsync.invalid";
export const standInEmail = (code: string) => `${code.toLowerCase()}@${STAND_IN_DOMAIN}`;
export const isStandInEmail = (email: string | null | undefined) => Boolean(email?.toLowerCase().endsWith(`@${STAND_IN_DOMAIN}`));
