// API › Practice operations › operations · business logic (service) · used by: Admin and staff (time clock, time off, rooms)
// What it does: Organization data exports and data-quality review.
import { ForbiddenException, Injectable } from "@nestjs/common";
import { PatientStatus } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { recordAudit } from "../../platform/common/audit";
import { currencyOf } from "../../platform/common/currency";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { ExportDataset } from "./dto/operations.dto";

const MAX_ROWS = 50_000;

/** CSV cell: quoted, with leading formula characters neutralized for spreadsheets. */
function cell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  const text = value instanceof Date ? value.toISOString() : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

function csv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
}

/**
 * Organization data exports and data-quality review. Exports contain patient
 * information, so each one is audited; clinical notes are never exported here.
 */
@Injectable()
export class DataService {
  constructor(private readonly prisma: PrismaService) {}

  async export(dataset: ExportDataset, user: AuthenticatedUser, ipAddress?: string): Promise<{ filename: string; body: string; rows: number }> {
    const org = user.organizationId;
    let header: string[];
    let rows: unknown[][];

    switch (dataset) {
      case "patients": {
        const patients = await this.prisma.patient.findMany({
          where: { organizationId: org },
          include: { policies: { where: { isPrimary: true }, take: 1 } },
          orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
          take: MAX_ROWS,
        });
        header = ["id", "firstName", "lastName", "dateOfBirth", "sex", "status", "phone", "email", "address", "city", "region", "postalCode", "primaryPayer", "memberId", "eligibilityStatus", "portalAccount", "createdAt"];
        rows = patients.map((p) => {
          const policy = p.policies[0];
          return [p.id, p.firstName, p.lastName, p.dateOfBirth?.toISOString().slice(0, 10), p.sex, p.status, p.phone, p.email, p.address, p.city, p.region, p.postalCode, policy?.payerName, policy?.memberId, policy?.eligibilityStatus, Boolean(p.userId), p.createdAt];
        });
        break;
      }
      case "appointments": {
        const appointments = await this.prisma.appointment.findMany({
          where: { organizationId: org },
          include: { patient: { select: { firstName: true, lastName: true } }, provider: { select: { fullName: true } } },
          orderBy: { startsAt: "desc" },
          take: MAX_ROWS,
        });
        header = ["id", "startsAt", "endsAt", "patient", "provider", "visitType", "status", "bookedVia", "reason", "cancellationReason"];
        rows = appointments.map((a) => [a.id, a.startsAt, a.endsAt, `${a.patient.firstName} ${a.patient.lastName}`, a.provider.fullName, a.visitType, a.status, a.bookedVia, a.reason, a.cancellationReason]);
        break;
      }
      case "claims": {
        const currency = await currencyOf(this.prisma, org);
        const claims = await this.prisma.claim.findMany({
          where: { organizationId: org },
          include: { patient: { select: { firstName: true, lastName: true } }, provider: { select: { fullName: true } } },
          orderBy: { createdAt: "desc" },
          take: MAX_ROWS,
        });
        header = ["claimNumber", "status", "serviceDate", "patient", "provider", "payer", "billedAmount", "submittedAt", "submissionMethod", "payerClaimNumber", "createdAt", "currency"];
        rows = claims.map((c) => [c.claimNumber, c.status, c.serviceDate.toISOString().slice(0, 10), `${c.patient.firstName} ${c.patient.lastName}`, c.provider.fullName, c.payerName, c.billedAmount.toFixed(2), c.submittedAt, c.submissionMethod, c.externalReference, c.createdAt, currency]);
        break;
      }
      case "payments": {
        const currency = await currencyOf(this.prisma, org);
        const payments = await this.prisma.payment.findMany({
          where: { organizationId: org },
          include: { allocations: { select: { amount: true } } },
          orderBy: { paymentDate: "desc" },
          take: MAX_ROWS,
        });
        header = ["reference", "source", "from", "paymentDate", "method", "status", "amount", "applied", "postedAt", "reconciledAt", "depositReference", "reversedAt", "currency"];
        rows = payments.map((p) => {
          const applied = p.allocations.reduce((total, allocation) => total.plus(allocation.amount), p.amount.minus(p.amount));
          return [p.reference, p.source, p.payerName, p.paymentDate.toISOString().slice(0, 10), p.method, p.status, p.amount.toFixed(2), applied.toFixed(2), p.postedAt, p.reconciledAt, p.depositReference, p.reversedAt, currency];
        });
        break;
      }
      case "audit": {
        if (!user.permissions.includes(Permission.AuditRead)) throw new ForbiddenException("You do not have access to the audit log.");
        const events = await this.prisma.auditEvent.findMany({
          where: { organizationId: org },
          include: { actor: { select: { email: true } } },
          orderBy: { createdAt: "desc" },
          take: MAX_ROWS,
        });
        header = ["createdAt", "actor", "action", "entityType", "entityId", "ipAddress", "details"];
        rows = events.map((e) => [e.createdAt, e.actor?.email, e.action, e.entityType, e.entityId, e.ipAddress, e.details ? JSON.stringify(e.details) : ""]);
        break;
      }
    }

    await recordAudit(this.prisma, user, "DATA_EXPORTED", "Export", dataset, { details: { dataset, rows: rows.length }, ipAddress });
    const stamp = new Date().toISOString().slice(0, 10);
    return { filename: `medsync-${dataset}-${stamp}.csv`, body: csv(header, rows), rows: rows.length };
  }

  /** Possible duplicate charts: same name and date of birth, or a shared email or phone. */
  async duplicates(user: AuthenticatedUser) {
    const patients = await this.prisma.patient.findMany({
      where: { organizationId: user.organizationId, mergedIntoId: null, status: { not: PatientStatus.ARCHIVED } },
      select: { id: true, firstName: true, lastName: true, dateOfBirth: true, email: true, phone: true, createdAt: true, userId: true },
    });
    const groups = new Map<string, { reason: string; patients: typeof patients }>();
    const add = (key: string, reason: string, patient: (typeof patients)[number]) => {
      const group = groups.get(key) ?? { reason, patients: [] };
      if (!group.patients.some((existing) => existing.id === patient.id)) group.patients.push(patient);
      groups.set(key, group);
    };
    for (const patient of patients) {
      const name = `${patient.firstName.trim().toLowerCase()} ${patient.lastName.trim().toLowerCase()}`;
      if (patient.dateOfBirth) add(`dob:${name}:${patient.dateOfBirth.toISOString().slice(0, 10)}`, "Same name and date of birth", patient);
      if (patient.email) add(`email:${patient.email.trim().toLowerCase()}`, "Same email address", patient);
      const digits = patient.phone?.replace(/\D/g, "");
      if (digits && digits.length >= 7) add(`phone:${digits.slice(-10)}`, "Same phone number", patient);
    }
    return [...groups.values()]
      .filter((group) => group.patients.length > 1)
      .map((group) => ({
        reason: group.reason,
        patients: group.patients.map((patient) => ({ ...patient, hasPortal: Boolean(patient.userId), userId: undefined })),
      }));
  }
}
