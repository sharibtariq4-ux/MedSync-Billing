// API › Platform › common · helper · used by: all portals
// What it does: Records a security-relevant action.
import { Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";

type AuditClient = { auditEvent: { create: (args: Prisma.AuditEventCreateArgs) => Promise<unknown> } };

/**
 * Records a security-relevant action. Details must never contain PHI values;
 * store field names, counts and identifiers only.
 */
export function recordAudit(
  client: AuditClient,
  user: AuthenticatedUser,
  action: string,
  entityType: string,
  entityId: string | null,
  options: { details?: Prisma.InputJsonValue; ipAddress?: string } = {},
) {
  return client.auditEvent.create({
    data: {
      organizationId: user.organizationId,
      actorUserId: user.id,
      action,
      entityType,
      entityId,
      details: options.details,
      ipAddress: options.ipAddress,
    },
  });
}
