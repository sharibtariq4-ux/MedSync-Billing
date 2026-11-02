import { UserRole } from "@prisma/client";
import { Permission } from "./permissions";

export type AuthenticatedUser = {
  id: string;
  organizationId: string;
  email: string;
  role: UserRole;
  sessionId: string;
  permissions: Permission[];
};

export type AccessTokenPayload = {
  sub: string;
  organizationId: string;
  sid: string;
};
