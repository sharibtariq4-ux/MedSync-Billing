// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Prior authorizations: requested, tracked to a decision, and matched to claims by patient, date and service.
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { ClaimStatus } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { PrismaService } from "../../platform/prisma/prisma.service";

export const PRIOR_AUTH_STATUSES = ["REQUESTED", "APPROVED", "DENIED", "EXPIRED", "CANCELLED"] as const;
export type PriorAuthStatus = (typeof PRIOR_AUTH_STATUSES)[number];

export type PriorAuthInput = {
  patientId?: string;
  policyId?: string | null;
  payerName?: string;
  authNumber?: string | null;
  status?: PriorAuthStatus;
  serviceCodes?: string[];
  diagnosisCodes?: string[];
  visitsAuthorized?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  notes?: string | null;
};

const toDate = (value: string | null | undefined) => (value ? new Date(`${value}T00:00:00Z`) : value === null ? null : undefined);
const codes = (values: string[] | undefined) =>
  values === undefined ? undefined : [...new Set(values.map((value) => value.trim().toUpperCase()).filter(Boolean))].slice(0, 30);

/**
 * Prior authorizations: requested, tracked to a decision, and matched to claims by
 * patient, date and service. Visits used are counted from claims carrying the number.
 */
@Injectable()
export class PriorAuthService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthenticatedUser, filter: { patientId?: string; status?: string }) {
    const auths = await this.prisma.priorAuthorization.findMany({
      where: {
        organizationId: user.organizationId,
        ...(filter.patientId ? { patientId: filter.patientId } : {}),
        ...(filter.status ? { status: filter.status } : {}),
      },
      include: { patient: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: [{ status: "asc" }, { endDate: "asc" }, { createdAt: "desc" }],
    });
    const used = await this.visitsUsed(user.organizationId, auths.map((auth) => auth.authNumber).filter((value): value is string => Boolean(value)));
    const today = new Date();
    return auths.map((auth) => {
      const visitsUsed = auth.authNumber ? used.get(auth.authNumber) ?? 0 : 0;
      const expired = auth.status === "APPROVED" && auth.endDate !== null && auth.endDate < today;
      const daysLeft = auth.endDate ? Math.ceil((auth.endDate.getTime() - today.getTime()) / 86_400_000) : null;
      return {
        ...auth,
        status: expired ? "EXPIRED" : auth.status,
        visitsUsed,
        visitsRemaining: auth.visitsAuthorized !== null ? Math.max(0, auth.visitsAuthorized - visitsUsed) : null,
        alerts: [
          ...(auth.status === "APPROVED" && daysLeft !== null && daysLeft >= 0 && daysLeft <= 14 ? [`Expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`] : []),
          ...(auth.visitsAuthorized !== null && visitsUsed >= auth.visitsAuthorized ? ["All authorized visits used"] : []),
        ],
      };
    });
  }

  async create(input: PriorAuthInput, user: AuthenticatedUser, ipAddress?: string) {
    if (!input.patientId) throw new BadRequestException("Choose the patient.");
    const patient = await this.prisma.patient.findFirst({ where: { id: input.patientId, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Patient not found.");
    const payerName = await this.payerName(input, user);
    this.checkDates(input.startDate, input.endDate);
    if ((input.status ?? "REQUESTED") === "APPROVED" && !input.authNumber?.trim()) throw new BadRequestException("Enter the authorization number the payer gave.");

    const auth = await this.prisma.$transaction(async (tx) => {
      const created = await tx.priorAuthorization.create({
        data: {
          organizationId: user.organizationId,
          patientId: patient.id,
          policyId: input.policyId ?? null,
          payerName,
          authNumber: input.authNumber?.trim() || null,
          status: input.status ?? "REQUESTED",
          serviceCodes: codes(input.serviceCodes) ?? [],
          diagnosisCodes: codes(input.diagnosisCodes) ?? [],
          visitsAuthorized: input.visitsAuthorized ?? null,
          startDate: toDate(input.startDate) ?? null,
          endDate: toDate(input.endDate) ?? null,
          decidedAt: input.status && input.status !== "REQUESTED" ? new Date() : null,
          notes: input.notes?.trim() || null,
          createdById: user.id,
        },
      });
      await recordAudit(tx, user, "PRIOR_AUTH_CREATED", "PriorAuthorization", created.id, { ipAddress });
      return created;
    });
    return auth;
  }

  async update(id: string, input: PriorAuthInput, user: AuthenticatedUser, ipAddress?: string) {
    const existing = await this.prisma.priorAuthorization.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!existing) throw new NotFoundException("Authorization not found.");
    this.checkDates(input.startDate ?? existing.startDate?.toISOString().slice(0, 10), input.endDate ?? existing.endDate?.toISOString().slice(0, 10));
    const status = input.status ?? existing.status;
    const authNumber = input.authNumber !== undefined ? input.authNumber?.trim() || null : existing.authNumber;
    if (status === "APPROVED" && !authNumber) throw new BadRequestException("Enter the authorization number the payer gave.");
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.priorAuthorization.update({
        where: { id },
        data: {
          payerName: input.payerName?.trim() || undefined,
          policyId: input.policyId,
          authNumber,
          status,
          serviceCodes: codes(input.serviceCodes),
          diagnosisCodes: codes(input.diagnosisCodes),
          visitsAuthorized: input.visitsAuthorized,
          startDate: toDate(input.startDate),
          endDate: toDate(input.endDate),
          notes: input.notes === undefined ? undefined : input.notes?.trim() || null,
          decidedAt: input.status && input.status !== existing.status && input.status !== "REQUESTED" ? new Date() : undefined,
        },
      });
      await recordAudit(tx, user, "PRIOR_AUTH_UPDATED", "PriorAuthorization", id, { details: { status }, ipAddress });
      return updated;
    });
  }

  private async payerName(input: PriorAuthInput, user: AuthenticatedUser) {
    if (input.policyId) {
      const policy = await this.prisma.insurancePolicy.findFirst({ where: { id: input.policyId, organizationId: user.organizationId, patientId: input.patientId }, select: { payerName: true } });
      if (!policy) throw new BadRequestException("That policy isn't on this patient's record.");
      return policy.payerName;
    }
    if (!input.payerName?.trim()) throw new BadRequestException("Choose the patient's policy or enter the payer.");
    return input.payerName.trim();
  }

  private checkDates(start: string | null | undefined, end: string | null | undefined) {
    if (start && end && start > end) throw new BadRequestException("The end date is before the start date.");
  }

  private async visitsUsed(organizationId: string, authNumbers: string[]) {
    if (!authNumbers.length) return new Map<string, number>();
    const rows = await this.prisma.claim.groupBy({
      by: ["priorAuthNumber"],
      where: { organizationId, priorAuthNumber: { in: authNumbers }, status: { not: ClaimStatus.CLOSED }, payerSequence: "PRIMARY" },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.priorAuthNumber as string, row._count._all]));
  }
}
