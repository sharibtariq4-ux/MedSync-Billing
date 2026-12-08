// API › AI assistant › ai · business logic (service) · used by: all portals (MedBot)
// What it does: Lookups MedBot needs that no page already had.
import { Injectable } from "@nestjs/common";
import { AppointmentStatus, ClaimStatus, Prisma } from "@prisma/client";
import { AppointmentService } from "../../../front-desk/appointments/appointment.service";
import { AuthenticatedUser } from "../../../access/auth/auth.types";
import { HealthRecordService } from "../../../clinical-care/clinical/health-record.service";
import { addDays, zonedDayRange } from "../../../platform/common/zoned-time";
import { FollowUpService } from "../../../clinical-care/encounters/follow-up.service";
import { EligibilityService } from "../../../practice-operations/operations/eligibility.service";
import { PrismaService } from "../../../platform/prisma/prisma.service";

const ZERO = new Prisma.Decimal(0);
const total = (rows: Array<{ amount: Prisma.Decimal }>) => rows.reduce((sum, row) => sum.plus(row.amount), ZERO);
/** Money already counted when the gift card or credit was bought. */
const NOT_NEW_MONEY = ["GIFT_CARD", "ACCOUNT_CREDIT"];
const NOT_SUBMITTED: ClaimStatus[] = [ClaimStatus.DRAFT, ClaimStatus.VALIDATION_FAILED, ClaimStatus.READY_FOR_REVIEW, ClaimStatus.APPROVED];

/**
 * Lookups MedBot needs that no page already had. AiToolsService checks the person's role and
 * permissions before calling any of these. Every query uses the signed-in person's hospital.
 */
@Injectable()
export class RecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly appointments: AppointmentService,
    private readonly health: HealthRecordService,
    private readonly followUps: FollowUpService,
    private readonly eligibility: EligibilityService,
  ) {}

  /** The schedule for up to 31 days. Doctors get only their own. */
  async schedule(from: string, to: string, providerId: string | undefined, user: AuthenticatedUser, timeZone: string) {
    const start = zonedDayRange(from, timeZone).start;
    const end = zonedDayRange(to, timeZone).end;
    const rows = await this.appointments.list({ from: start.toISOString(), to: end.toISOString(), providerId, limit: 500 }, user);
    const counts: Record<string, number> = {};
    for (const row of rows) counts[row.status] = (counts[row.status] ?? 0) + 1;
    return {
      from, to, counts, total: rows.length, limited: rows.length === 500,
      appointments: rows.map((row) => ({
        id: row.id, startsAt: row.startsAt, status: row.status, visitType: row.visitType, reason: row.reason,
        patient: `${row.patient.firstName} ${row.patient.lastName}`, patientId: row.patient.id, clinician: row.provider.fullName,
      })),
    };
  }

  /** A patient's own allergies, medicines, conditions and the lab results shared with them. */
  async myRecord(user: AuthenticatedUser) {
    const { patient, items, labs } = await this.health.mine(user);
    return { allergies: patient.allergies, medications: patient.medications, medicalHistory: patient.medicalHistory, items, labs };
  }

  async myInsurance(user: AuthenticatedUser) {
    return this.prisma.insurancePolicy.findMany({
      where: { organizationId: user.organizationId, patient: { userId: user.id } },
      select: { payerName: true, planName: true, memberId: true, effectiveFrom: true, effectiveTo: true, isPrimary: true, eligibilityStatus: true },
      orderBy: { isPrimary: "desc" },
    });
  }

  async patientHealth(patientId: string, user: AuthenticatedUser) {
    const [items, labs] = await Promise.all([this.health.items(patientId, user), this.health.labs(patientId, user)]);
    return { items, labs: labs.slice(0, 5) };
  }

  followUpList(user: AuthenticatedUser) {
    return this.followUps.list({ limit: 50 }, user);
  }

  eligibilityWorklist(user: AuthenticatedUser) {
    return this.eligibility.worklist(user);
  }

  /** The signed-in doctor's own figures, by the same rules as the revenue report. */
  async doctorRevenue(from: string, to: string, user: AuthenticatedUser, timeZone: string) {
    const start = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T23:59:59.999Z`);
    const days = { gte: zonedDayRange(from, timeZone).start, lt: zonedDayRange(to, timeZone).end };
    const own = { organizationId: user.organizationId, provider: { userId: user.id } };
    const [charges, collected, refunds, visits] = await Promise.all([
      this.prisma.claim.aggregate({
        where: { ...own, serviceDate: { gte: start, lte: end }, status: { not: ClaimStatus.CLOSED }, payerSequence: "PRIMARY" },
        _sum: { billedAmount: true },
        _count: { _all: true },
      }),
      this.prisma.paymentAllocation.aggregate({
        where: { organizationId: user.organizationId, claim: { provider: { userId: user.id } }, payment: { status: { in: ["POSTED", "RECONCILED"] }, paymentDate: { gte: start, lte: end } } },
        _sum: { amount: true },
      }),
      this.prisma.refund.aggregate({
        where: { organizationId: user.organizationId, claim: { provider: { userId: user.id } }, status: "ISSUED", issuedAt: { gte: start, lte: end } },
        _sum: { amount: true },
      }),
      this.prisma.appointment.findMany({
        where: { ...own, consultationSaleId: { not: null } },
        select: { consultationSaleId: true },
      }),
    ]);
    // Consultation fees are desk sales, so they aren't in the claim figures above.
    const saleIds = visits.map((row) => row.consultationSaleId!);
    const fees = saleIds.length
      ? await this.prisma.saleTender.findMany({
          where: { organizationId: user.organizationId, saleId: { in: saleIds }, sale: { status: { not: "VOID" } }, method: { notIn: NOT_NEW_MONEY }, createdAt: days },
          select: { amount: true },
        })
      : [];
    return {
      from, to,
      claims: charges._count._all,
      charges: (charges._sum.billedAmount ?? ZERO).toFixed(2),
      collected: (collected._sum.amount ?? ZERO).minus(refunds._sum.amount ?? ZERO).toFixed(2),
      consultationFees: total(fees).toFixed(2),
    };
  }

  /** Money taken at the front desk, which the claim revenue report doesn't include. */
  async deskSales(from: string, to: string, user: AuthenticatedUser, timeZone: string) {
    const rows = await this.prisma.saleTender.findMany({
      where: {
        organizationId: user.organizationId,
        method: { notIn: NOT_NEW_MONEY },
        createdAt: { gte: zonedDayRange(from, timeZone).start, lt: zonedDayRange(to, timeZone).end },
        sale: { status: { not: "VOID" } },
      },
      select: { amount: true },
    });
    return { from, to, payments: rows.length, collected: total(rows).toFixed(2) };
  }

  async claimTotals(user: AuthenticatedUser) {
    const rows = await this.prisma.claim.groupBy({
      by: ["status"],
      where: { organizationId: user.organizationId },
      _count: { _all: true },
      _sum: { billedAmount: true },
    });
    return rows.map((row) => ({ status: row.status, claims: row._count._all, billed: (row._sum.billedAmount ?? ZERO).toFixed(2) }));
  }

  /** Claims for the same patient, day and service code, leaving out secondary claims for the same visit. */
  async possibleDuplicates(user: AuthenticatedUser, today: string) {
    const claims = await this.prisma.claim.findMany({
      where: { organizationId: user.organizationId, status: { not: ClaimStatus.CLOSED }, primaryClaimId: null, serviceDate: { gte: new Date(`${addDays(today, -730)}T00:00:00Z`) } },
      select: { claimNumber: true, status: true, patientId: true, serviceDate: true, patient: { select: { firstName: true, lastName: true } }, lines: { select: { serviceCode: true } } },
      orderBy: { serviceDate: "desc" },
      take: 5000,
    });
    const groups = new Map<string, { patient: string; date: string; code: string; claims: Map<string, ClaimStatus> }>();
    for (const claim of claims) {
      const date = claim.serviceDate.toISOString().slice(0, 10);
      for (const { serviceCode } of claim.lines) {
        const key = `${claim.patientId}|${date}|${serviceCode}`;
        const group = groups.get(key) ?? { patient: `${claim.patient.firstName} ${claim.patient.lastName}`, date, code: serviceCode, claims: new Map() };
        group.claims.set(claim.claimNumber, claim.status);
        groups.set(key, group);
      }
    }
    const found = [...groups.values()].filter((group) => group.claims.size > 1);
    return {
      checked: claims.length,
      total: found.length,
      groups: found.slice(0, 15).map((group) => ({ ...group, claims: [...group.claims].map(([claimNumber, status]) => ({ claimNumber, status })) })),
    };
  }

  /** Claims not sent yet whose visit note isn't signed, or that have no attached file. */
  async claimDocuments(user: AuthenticatedUser) {
    const where = { organizationId: user.organizationId, status: { in: NOT_SUBMITTED } };
    const claims = await this.prisma.claim.findMany({
      where,
      select: { id: true, claimNumber: true, status: true, patient: { select: { firstName: true, lastName: true } }, encounter: { select: { status: true } } },
      orderBy: { updatedAt: "desc" },
      take: 200,
    });
    const files = await this.prisma.claimAttachment.groupBy({
      by: ["claimId"],
      where: { organizationId: user.organizationId, claimId: { in: claims.map((claim) => claim.id) } },
      _count: { _all: true },
    });
    const counts = new Map(files.map((row) => [row.claimId, row._count._all]));
    return {
      checked: claims.length,
      claims: claims.map((claim) => ({
        claimNumber: claim.claimNumber, status: claim.status, patient: `${claim.patient.firstName} ${claim.patient.lastName}`,
        note: !claim.encounter ? "NONE" : claim.encounter.status === "OPEN" ? "UNSIGNED" : "SIGNED",
        attachments: counts.get(claim.id) ?? 0,
      })),
    };
  }

  async payments(from: string, to: string, user: AuthenticatedUser) {
    const where = { organizationId: user.organizationId, paymentDate: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T23:59:59.999Z`) } };
    const [groups, latest] = await Promise.all([
      this.prisma.payment.groupBy({ by: ["status"], where, _count: { _all: true }, _sum: { amount: true } }),
      this.prisma.payment.findMany({ where, orderBy: { paymentDate: "desc" }, take: 10, select: { reference: true, payerName: true, paymentDate: true, method: true, status: true, amount: true } }),
    ]);
    return {
      from, to,
      byStatus: groups.map((row) => ({ status: row.status, payments: row._count._all, amount: (row._sum.amount ?? ZERO).toFixed(2) })),
      latest: latest.map((row) => ({ ...row, paymentDate: row.paymentDate.toISOString().slice(0, 10), amount: row.amount.toFixed(2) })),
    };
  }

  async organizationCounts(user: AuthenticatedUser, today: string, timeZone: string) {
    const where = { organizationId: user.organizationId };
    const { start, end } = zonedDayRange(today, timeZone);
    const [people, patients, visitsToday, waiting] = await Promise.all([
      this.prisma.user.groupBy({ by: ["role"], where: { ...where, status: "ACTIVE" }, _count: { _all: true } }),
      this.prisma.patient.count({ where: { ...where, mergedIntoId: null, status: "ACTIVE" } }),
      this.prisma.appointment.count({ where: { ...where, startsAt: { gte: start, lt: end }, status: { not: AppointmentStatus.CANCELLED } } }),
      this.prisma.user.count({ where: { ...where, status: "PENDING_APPROVAL" } }),
    ]);
    return { activeAccounts: people.map((row) => ({ role: row.role, count: row._count._all })), patients, visitsToday, waitingForApproval: waiting };
  }
}
