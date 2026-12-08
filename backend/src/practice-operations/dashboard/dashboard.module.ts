// API › Practice operations › dashboard · module wiring · used by: all portals (home dashboards)
// What it does: Connects the dashboard module's parts and holds its HTTP routes under /api/v1/dashboard.
import { Controller, Get, Injectable, Module, UseGuards } from "@nestjs/common";
import { AppointmentStatus, Prisma, UserRole, UserStatus } from "@prisma/client";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthModule } from "../../access/auth/auth.module";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { addDays, zonedDayRange, zonedParts } from "../../platform/common/zoned-time";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { ACTIVE_APPOINTMENT_STATUSES } from "../../front-desk/providers/provider.service";

const DAY_MS = 86_400_000;

const scheduleSelect = {
  id: true,
  startsAt: true,
  endsAt: true,
  status: true,
  visitType: true,
  reason: true,
  checkedInAt: true,
  patient: { select: { id: true, firstName: true, lastName: true, dateOfBirth: true } },
  provider: { select: { id: true, fullName: true } },
} satisfies Prisma.AppointmentSelect;

function countBy<T extends string>(rows: Array<{ key: T; count: number }>): Partial<Record<T, number>> {
  return Object.fromEntries(rows.map((row) => [row.key, row.count])) as Partial<Record<T, number>>;
}

/**
 * One summary per role, computed from live records only. Nothing is estimated,
 * sampled or padded; empty organizations get zeros and empty lists.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(user: AuthenticatedUser) {
    const organization = await this.prisma.organization.findUniqueOrThrow({
      where: { id: user.organizationId },
      select: { timezone: true },
    });
    const timeZone = organization.timezone;
    const today = zonedParts(new Date(), timeZone).date;
    const day = zonedDayRange(today, timeZone);
    const context = { timeZone, today, day, generatedAt: new Date().toISOString() };

    switch (user.role) {
      case UserRole.ADMIN:
        return { role: user.role, ...context, ...(await this.admin(user, day)) };
      case UserRole.RECEPTIONIST:
        return { role: user.role, ...context, ...(await this.reception(user, day)) };
      case UserRole.DOCTOR:
        return { role: user.role, ...context, ...(await this.doctor(user, day, timeZone, today)) };
      case UserRole.BILLING_SPECIALIST:
        return { role: user.role, ...context, ...(await this.billing(user)) };
      case UserRole.PATIENT:
        return { role: user.role, ...context, ...(await this.patient(user)) };
    }
  }

  private async appointmentStatusCounts(where: Prisma.AppointmentWhereInput) {
    const rows = await this.prisma.appointment.groupBy({ by: ["status"], where, _count: { _all: true } });
    return countBy(rows.map((row) => ({ key: row.status, count: row._count._all })));
  }

  private async admin(user: AuthenticatedUser, day: { start: Date; end: Date }) {
    const org = user.organizationId;
    const since7 = new Date(Date.now() - 7 * DAY_MS);
    const since1 = new Date(Date.now() - DAY_MS);
    const [usersByRole, inactiveUsers, pendingInvitations, patients, newPatients, portalAccounts, providers, unverifiedLicenses, unlinkedProviders, todayByStatus, upcomingWeek, failedSignIns, recentActivity] =
      await Promise.all([
        this.prisma.user.groupBy({ by: ["role"], where: { organizationId: org, status: UserStatus.ACTIVE }, _count: { _all: true } }),
        this.prisma.user.count({ where: { organizationId: org, status: UserStatus.INACTIVE } }),
        this.prisma.invitation.count({ where: { organizationId: org, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } }),
        this.prisma.patient.count({ where: { organizationId: org, status: "ACTIVE" } }),
        this.prisma.patient.count({ where: { organizationId: org, createdAt: { gte: since7 } } }),
        this.prisma.patient.count({ where: { organizationId: org, userId: { not: null } } }),
        this.prisma.provider.count({ where: { organizationId: org } }),
        this.prisma.provider.count({ where: { organizationId: org, licenseVerification: { not: "VERIFIED" } } }),
        this.prisma.provider.count({ where: { organizationId: org, userId: null } }),
        this.appointmentStatusCounts({ organizationId: org, startsAt: { gte: day.start, lt: day.end } }),
        this.prisma.appointment.count({
          where: { organizationId: org, status: { in: ACTIVE_APPOINTMENT_STATUSES }, startsAt: { gte: day.end, lt: new Date(day.end.getTime() + 7 * DAY_MS) } },
        }),
        this.prisma.auditEvent.count({ where: { organizationId: org, action: { in: ["AUTH_LOGIN_FAILED", "AUTH_LOGIN_LOCKED"] }, createdAt: { gte: since1 } } }),
        user.permissions.includes(Permission.AuditRead)
          ? this.prisma.auditEvent.findMany({
              where: { organizationId: org },
              select: { id: true, action: true, entityType: true, createdAt: true, actor: { select: { email: true, firstName: true, lastName: true } } },
              orderBy: { createdAt: "desc" },
              take: 8,
            })
          : Promise.resolve([]),
      ]);

    return {
      users: {
        activeByRole: countBy(usersByRole.map((row) => ({ key: row.role, count: row._count._all }))),
        inactive: inactiveUsers,
        pendingInvitations,
      },
      patients: { active: patients, newLast7Days: newPatients, withPortalAccount: portalAccounts },
      providers: { total: providers, licenseNotVerified: unverifiedLicenses, notLinkedToAccount: unlinkedProviders },
      appointments: { todayByStatus, upcomingNext7Days: upcomingWeek },
      security: { failedSignInsLast24h: failedSignIns },
      recentActivity,
    };
  }

  private async reception(user: AuthenticatedUser, day: { start: Date; end: Date }) {
    const org = user.organizationId;
    const since14 = new Date(Date.now() - 14 * DAY_MS);
    const missingWhere: Prisma.PatientWhereInput = {
      organizationId: org,
      status: "ACTIVE",
      OR: [{ phone: null }, { dateOfBirth: null }, { policies: { none: { isPrimary: true } } }],
    };
    const [todaySchedule, missingCount, missingSample, recentRegistrations, insuranceRows] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { organizationId: org, startsAt: { gte: day.start, lt: day.end } },
        select: scheduleSelect,
        orderBy: { startsAt: "asc" },
        take: 200,
      }),
      this.prisma.patient.count({ where: missingWhere }),
      this.prisma.patient.findMany({
        where: missingWhere,
        select: { id: true, firstName: true, lastName: true, phone: true, dateOfBirth: true, policies: { where: { isPrimary: true }, select: { id: true }, take: 1 } },
        orderBy: { createdAt: "desc" },
        take: 6,
      }),
      this.prisma.patient.findMany({
        where: { organizationId: org, createdAt: { gte: since14 }, userId: { not: null } },
        select: { id: true, firstName: true, lastName: true, createdAt: true, policies: { where: { isPrimary: true }, select: { id: true }, take: 1 } },
        orderBy: { createdAt: "desc" },
        take: 6,
      }),
      this.prisma.insurancePolicy.groupBy({ by: ["eligibilityStatus"], where: { organizationId: org, isPrimary: true }, _count: { _all: true } }),
    ]);

    return {
      today: {
        schedule: todaySchedule,
        byStatus: countBy(
          Object.entries(
            todaySchedule.reduce<Record<string, number>>((acc, row) => ({ ...acc, [row.status]: (acc[row.status] ?? 0) + 1 }), {}),
          ).map(([key, count]) => ({ key: key as AppointmentStatus, count })),
        ),
      },
      missingInformation: {
        count: missingCount,
        patients: missingSample.map(({ policies, phone, dateOfBirth, ...patient }) => ({
          ...patient,
          missing: [!phone && "phone", !dateOfBirth && "date of birth", !policies.length && "insurance"].filter(Boolean),
        })),
      },
      recentOnlineRegistrations: recentRegistrations.map(({ policies, ...patient }) => ({ ...patient, hasInsurance: policies.length > 0 })),
      insuranceVerification: countBy(insuranceRows.map((row) => ({ key: row.eligibilityStatus, count: row._count._all }))),
    };
  }

  private async doctor(user: AuthenticatedUser, day: { start: Date; end: Date }, timeZone: string, today: string) {
    const provider = await this.prisma.provider.findFirst({
      where: { userId: user.id, organizationId: user.organizationId },
      select: { id: true, fullName: true, specialty: true, licenseVerification: true },
    });
    if (!provider) return { provider: null };

    const org = user.organizationId;
    const weekEnd = zonedDayRange(addDays(today, 7), timeZone).start;
    const [todaySchedule, next, upcomingWeek, seen30] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { organizationId: org, providerId: provider.id, startsAt: { gte: day.start, lt: day.end } },
        select: scheduleSelect,
        orderBy: { startsAt: "asc" },
      }),
      this.prisma.appointment.findFirst({
        where: { organizationId: org, providerId: provider.id, status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED, AppointmentStatus.CHECKED_IN] }, endsAt: { gt: new Date() } },
        select: scheduleSelect,
        orderBy: { startsAt: "asc" },
      }),
      this.prisma.appointment.count({
        where: { organizationId: org, providerId: provider.id, status: { in: ACTIVE_APPOINTMENT_STATUSES }, startsAt: { gte: day.end, lt: weekEnd } },
      }),
      this.prisma.appointment.findMany({
        where: { organizationId: org, providerId: provider.id, status: AppointmentStatus.COMPLETED, startsAt: { gte: new Date(Date.now() - 30 * DAY_MS) } },
        select: { patientId: true },
        distinct: ["patientId"],
      }),
    ]);

    return {
      provider,
      today: {
        schedule: todaySchedule,
        waiting: todaySchedule.filter((row) => row.status === AppointmentStatus.CHECKED_IN),
        inProgress: todaySchedule.filter((row) => row.status === AppointmentStatus.IN_PROGRESS),
        completed: todaySchedule.filter((row) => row.status === AppointmentStatus.COMPLETED).length,
      },
      nextAppointment: next,
      upcomingNext7Days: upcomingWeek,
      patientsSeenLast30Days: seen30.length,
    };
  }

  private async billing(user: AuthenticatedUser) {
    const org = user.organizationId;
    const since30 = new Date(Date.now() - 30 * DAY_MS);
    const [completedVisits, claimRows, openDenials, patientsWithoutInsurance] = await Promise.all([
      this.prisma.appointment.count({ where: { organizationId: org, status: AppointmentStatus.COMPLETED, completedAt: { gte: since30 } } }),
      this.prisma.claim.groupBy({ by: ["status"], where: { organizationId: org }, _count: { _all: true } }),
      this.prisma.denial.count({ where: { organizationId: org, resolvedAt: null } }),
      this.prisma.patient.count({ where: { organizationId: org, status: "ACTIVE", policies: { none: { isPrimary: true } } } }),
    ]);
    return {
      completedVisitsLast30Days: completedVisits,
      claimsByStatus: countBy(claimRows.map((row) => ({ key: row.status, count: row._count._all }))),
      openDenials,
      patientsWithoutInsurance,
    };
  }

  private async patient(user: AuthenticatedUser) {
    const patient = await this.prisma.patient.findFirst({
      where: { userId: user.id, organizationId: user.organizationId },
      select: {
        id: true,
        phone: true,
        address: true,
        emergencyContactName: true,
        emergencyContactPhone: true,
        policies: { where: { isPrimary: true }, select: { payerName: true, eligibilityStatus: true }, take: 1 },
      },
    });
    if (!patient) return { patient: null };

    const org = user.organizationId;
    const [upcoming, lastVisit, unread] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { organizationId: org, patientId: patient.id, status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED, AppointmentStatus.CHECKED_IN] }, endsAt: { gt: new Date() } },
        select: { id: true, startsAt: true, endsAt: true, status: true, visitType: true, location: true, provider: { select: { fullName: true, specialty: true } } },
        orderBy: { startsAt: "asc" },
        take: 5,
      }),
      this.prisma.appointment.findFirst({
        where: { organizationId: org, patientId: patient.id, status: AppointmentStatus.COMPLETED },
        select: { startsAt: true, provider: { select: { fullName: true } } },
        orderBy: { startsAt: "desc" },
      }),
      this.prisma.notification.count({ where: { organizationId: org, userId: user.id, readAt: null } }),
    ]);

    const checklist = [
      { key: "phone", label: "Mobile phone", done: Boolean(patient.phone) },
      { key: "address", label: "Home address", done: Boolean(patient.address) },
      { key: "emergency", label: "Emergency contact", done: Boolean(patient.emergencyContactName && patient.emergencyContactPhone) },
      { key: "insurance", label: "Insurance on file", done: patient.policies.length > 0 },
    ];
    return {
      patient: { id: patient.id },
      upcoming,
      lastVisit,
      insurance: patient.policies[0] ?? null,
      profileChecklist: checklist,
      unreadNotifications: unread,
    };
  }
}
@Controller("dashboard")
@UseGuards(AccessTokenGuard)
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get("summary")
  summary(@CurrentUser() user: AuthenticatedUser) {
    return this.dashboard.summary(user);
  }
}
@Module({
  imports: [AuthModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
