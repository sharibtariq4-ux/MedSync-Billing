// API › Access › auth · helper · used by: all portals (sign-in)
// What it does: Types for the signed-in user and the access token.
import { AccountType, UserRole } from "@prisma/client";
import { Permission } from "./permissions";

export type AuthenticatedUser = {
  id: string;
  organizationId: string;
  email: string;
  role: UserRole;
  sessionId: string;
  /** The person's main profile: the same in every hospital. `id` is their profile in this one. */
  accountId: string;
  /** PAT-1001, DOC-2001 and so on. */
  memberCode: string | null;
  isSuperAdmin: boolean;
  accountType: AccountType;
  permissions: Permission[];
  /** A shared account in the public demo hospital (see common/demo-mode.ts). */
  isDemo?: boolean;
};

export type AccessTokenPayload = {
  sub: string;
  organizationId: string;
  sid: string;
};
