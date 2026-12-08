// API › Practice operations › practice · business logic (service) · used by: all staff portals
// What it does: Staff rota (scheduled shifts), time-off requests and approvals, and visit figures broken down by location.
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { AppointmentStatus, UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { recordAudit } from "../../platform/common/audit";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";

export const TIME_OFF_KINDS = ["VACATION", "SICK", "TRAINING", "OTHER"] as const;

const name = (person: { firstName: string | null; lastName: string | null }) => [person.firstName, person.lastName].filter(Boolean).join(" ") || "Staff member";

const ROLE_NAMES: Record<UserRole, string> = {
  ADMIN: "Administrator",
  DOCTOR: "Doctor",
  RECEPTIONIST: "Receptionist",
  BILLING_SPECIALIST: "Biller",
  PATIENT: "Patient",
};

/**
 * Staff rota (scheduled shifts), time-off requests and approvals, and visit
 * figures broken down by location.
 */
@Injectable()
export class StaffingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  private manager(user: AuthenticatedUser) {
    return user.permissions.includes(Permission.UsersManage);
  }

  /* ---------- Rota ---------- */

  /** Everyone's shifts and approved time off in a period (any staff member can see the rota). */
  async rota(user: AuthenticatedUser, from: string, to: string) {
    if (user.role === UserRole.PATIENT) throw new ForbiddenException("The rota is for staff.");
    const start = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T23:59:59Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) throw new BadRequestException("Choose a valid period.");
    if (end.getTime() - start.getTime() > 62 * 86_400_000) throw new BadRequestException("Show at most two months at a time.");
    const [staff, shifts, leave] = await Promise.all([
      this.prisma.user.findMany({
        where: { organizationId: user.organizationId, role: { not: UserRole.PATIENT }, status: UserStatus.ACTIVE },
        select: { id: true, firstName: true, lastName: true, role: true },
        orderBy: [{ role: "asc" }, { lastName: "asc" }],
      }),
      this.prisma.staffShift.findMany({ where: { organizationId: user.organizationId, startsAt: { lt: end }, endsAt: { gt: start } }, orderBy: { startsAt: "asc" } }),
      this.prisma.timeOff.findMany({ where: { organizationId: user.organizationId, status: "APPROVED", startDate: { lt: end }, endDate: { gt: start } } }),
    ]);
    return {
      staff: staff.map((person) => ({ id: person.id, name: name(person), role: person.role })),
      shifts,
      timeOff: leave,
      canManage: this.manager(user),
    };
  }

  async addShift(input: { userId: string; startsAt: string; endsAt: string; locationId?: string | null; note?: string }, user: AuthenticatedUser, ipAddress?: string) {
    if (!this.manager(user)) throw new ForbiddenException("Only managers schedule shifts.");
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) throw new BadRequestException("The shift must end after it starts.");
    if (endsAt.getTime() - startsAt.getTime() > 16 * 3_600_000) throw new BadRequestException("A shift can be at most 16 hours.");
    const person = await this.prisma.user.findFirst({ where: { id: input.userId, organizationId: user.organizationId, role: { not: UserRole.PATIENT } }, select: { id: true } });
    if (!person) throw new NotFoundException("Staff member not found.");
    const overlap = await this.prisma.staffShift.findFirst({ where: { organizationId: user.organizationId, userId: input.userId, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } }, select: { id: true } });
    if (overlap) throw new BadRequestException("That overlaps another shift for the same person.");
    const leave = await this.prisma.timeOff.findFirst({ where: { organizationId: user.organizationId, userId: input.userId, status: "APPROVED", startDate: { lt: endsAt }, endDate: { gt: startsAt } }, select: { id: true } });
    if (leave) throw new BadRequestException("They're on approved time off then.");
    if (input.locationId) {
      const location = await this.prisma.location.findFirst({ where: { id: input.locationId, organizationId: user.organizationId }, select: { id: true } });
      if (!location) throw new BadRequestException("Location not found.");
    }
    const shift = await this.prisma.staffShift.create({
      data: { organizationId: user.organizationId, userId: input.userId, startsAt, endsAt, locationId: input.locationId || null, note: input.note?.trim().slice(0, 200) || null, createdById: user.id },
    });
    await recordAudit(this.prisma, user, "STAFF_SHIFT_ADDED", "StaffShift", shift.id, { details: { staffUserId: input.userId }, ipAddress });
    return shift;
  }

  async removeShift(id: string, user: AuthenticatedUser, ipAddress?: string) {
    if (!this.manager(user)) throw new ForbiddenException("Only managers change shifts.");
    const shift = await this.prisma.staffShift.findFirst({ where: { id, organizationId: user.organizationId }, select: { id: true } });
    if (!shift) throw new NotFoundException("Shift not found.");
    await this.prisma.staffShift.delete({ where: { id } });
    await recordAudit(this.prisma, user, "STAFF_SHIFT_REMOVED", "StaffShift", id, { ipAddress });
    return { removed: true };
  }

  /* ---------- Time off ---------- */

  async myTimeOff(user: AuthenticatedUser) {
    return this.prisma.timeOff.findMany({ where: { organizationId: user.organizationId, userId: user.id }, orderBy: { startDate: "desc" } });
  }

  async requestTimeOff(input: { startDate: string; endDate: string; kind?: string; reason?: string }, user: AuthenticatedUser, ipAddress?: string) {
    if (user.role === UserRole.PATIENT) throw new ForbiddenException("Time off is for staff.");
    const startDate = new Date(`${input.startDate}T00:00:00Z`);
    const endDate = new Date(`${input.endDate}T23:59:59Z`);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate < startDate) throw new BadRequestException("The last day is before the first day.");
    if (endDate.getTime() - startDate.getTime() > 120 * 86_400_000) throw new BadRequestException("Request at most 120 days at a time.");
    const kind = input.kind && (TIME_OFF_KINDS as readonly string[]).includes(input.kind) ? input.kind : "VACATION";
    const request = await this.prisma.timeOff.create({
      data: { organizationId: user.organizationId, userId: user.id, startDate, endDate, kind, reason: input.reason?.trim().slice(0, 300) || null },
    });
    await recordAudit(this.prisma, user, "TIME_OFF_REQUESTED", "TimeOff", request.id, { ipAddress });
    const person = await this.prisma.user.findUnique({ where: { id: user.id }, select: { firstName: true, lastName: true } });
    await this.notifications.notifyRoles(user.organizationId, [UserRole.ADMIN], {
      type: "TIME_OFF_REQUESTED",
      title: `${person ? name(person) : "A staff member"} (${ROLE_NAMES[user.role]}) asked for time off`,
      body: `${input.startDate} to ${input.endDate}`,
      link: "/dashboard/admin/time-off",
    });
    return request;
  }

  async cancelMyTimeOff(id: string, user: AuthenticatedUser) {
    const request = await this.prisma.timeOff.findFirst({ where: { id, organizationId: user.organizationId, userId: user.id } });
    if (!request) throw new NotFoundException("Request not found.");
    if (request.status === "DENIED" || request.status === "CANCELLED") throw new BadRequestException("This request is already closed.");
    return this.prisma.timeOff.update({ where: { id }, data: { status: "CANCELLED" } });
  }

  async pendingTimeOff(user: AuthenticatedUser) {
    if (!this.manager(user)) throw new ForbiddenException("Only managers review time off.");
    const requests = await this.prisma.timeOff.findMany({ where: { organizationId: user.organizationId, status: "PENDING" }, orderBy: { startDate: "asc" } });
    const people = await this.prisma.user.findMany({ where: { id: { in: requests.map((row) => row.userId) } }, select: { id: true, firstName: true, lastName: true, role: true, providerProfile: { select: { id: true } } } });
    return Promise.all(
      requests.map(async (row) => {
        const person = people.find((candidate) => candidate.id === row.userId);
        // For providers, how many booked visits fall inside the requested days.
        const affected = person?.providerProfile
          ? await this.prisma.appointment.count({
              where: { organizationId: user.organizationId, providerId: person.providerProfile.id, status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED] }, startsAt: { lt: row.endDate }, endsAt: { gt: row.startDate } },
            })
          : 0;
        return { ...row, person: person ? { id: person.id, name: name(person), role: person.role } : null, bookedVisits: affected };
      }),
    );
  }

  async decideTimeOff(id: string, status: "APPROVED" | "DENIED", user: AuthenticatedUser, ipAddress?: string, note?: string) {
    if (!this.manager(user)) throw new ForbiddenException("Only managers decide time off.");
    const request = await this.prisma.timeOff.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!request) throw new NotFoundException("Request not found.");
    if (request.status !== "PENDING") throw new BadRequestException("This request was already decided.");
    const decisionNote = note?.trim().slice(0, 500) || null;
    // Only a pending request changes, so two managers deciding at once can't both win.
    const changed = await this.prisma.timeOff.updateMany({ where: { id, status: "PENDING" }, data: { status, decidedById: user.id, decidedAt: new Date(), decisionNote } });
    if (!changed.count) throw new BadRequestException("This request was already decided.");
    const updated = await this.prisma.timeOff.findUniqueOrThrow({ where: { id } });
    await recordAudit(this.prisma, user, status === "APPROVED" ? "TIME_OFF_APPROVED" : "TIME_OFF_DENIED", "TimeOff", id, { details: { staffUserId: request.userId, withNote: Boolean(decisionNote) }, ipAddress });
    const dates = `${request.startDate.toISOString().slice(0, 10)} to ${request.endDate.toISOString().slice(0, 10)}`;
    await this.notifications.notifyUser(user.organizationId, request.userId, {
      type: "TIME_OFF_DECIDED",
      title: `Your time off was ${status === "APPROVED" ? "approved" : "declined"}`,
      body: decisionNote ? `${dates}\n\nNote: ${decisionNote}` : dates,
      link: "/dashboard/staff-schedule",
    });
    return updated;
  }

  /** Managers: every request (pending and decided), newest first, with who asked and who decided. */
  async allTimeOff(user: AuthenticatedUser, status?: string) {
    if (!this.manager(user)) throw new ForbiddenException("Only managers review time off.");
    const filter = status && ["PENDING", "APPROVED", "DENIED", "CANCELLED"].includes(status) ? { status } : {};
    const requests = await this.prisma.timeOff.findMany({ where: { organizationId: user.organizationId, ...filter }, orderBy: { createdAt: "desc" }, take: 300 });
    const ids = [...new Set(requests.flatMap((row) => [row.userId, row.decidedById]).filter((value): value is string => Boolean(value)))];
    const people = await this.prisma.user.findMany({ where: { id: { in: ids }, organizationId: user.organizationId }, select: { id: true, firstName: true, lastName: true, role: true, memberCode: true } });
    const byId = new Map(people.map((person) => [person.id, person]));
    return requests.map((row) => {
      const person = byId.get(row.userId);
      const decider = row.decidedById ? byId.get(row.decidedById) : undefined;
      return {
        ...row,
        person: person ? { id: person.id, name: name(person), role: person.role, roleLabel: ROLE_NAMES[person.role], memberCode: person.memberCode } : null,
        decidedBy: decider ? name(decider) : null,
        days: Math.round((row.endDate.getTime() - row.startDate.getTime()) / 86_400_000),
      };
    });
  }

  /* ---------- Location report ---------- */

  /** Visits, no-shows, cancellations, patients seen and charges per location in a period. */
  async locationReport(user: AuthenticatedUser, from: string, to: string) {
    const start = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T23:59:59Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) throw new BadRequestException("Choose a valid period.");
    if (end.getTime() - start.getTime() > 366 * 86_400_000) throw new BadRequestException("Choose a period of a year or less.");
    // Charges are financial data: only shown to people with financial reporting access.
    const showCharges = user.permissions.includes(Permission.ReportsFinancial);
    const [locations, appointments] = await Promise.all([
      this.prisma.location.findMany({ where: { organizationId: user.organizationId }, select: { id: true, name: true } }),
      this.prisma.appointment.findMany({
        where: { organizationId: user.organizationId, startsAt: { gte: start, lte: end } },
        select: { id: true, status: true, locationId: true, patientId: true, encounter: { select: { claims: { where: { payerSequence: "PRIMARY", status: { not: "CLOSED" } }, select: { billedAmount: true } } } } },
      }),
    ]);
    const groups = new Map<string, { visits: number; completed: number; noShows: number; cancelled: number; patients: Set<string>; charges: number }>();
    for (const row of appointments) {
      const key = row.locationId ?? "none";
      const entry = groups.get(key) ?? { visits: 0, completed: 0, noShows: 0, cancelled: 0, patients: new Set<string>(), charges: 0 };
      entry.visits += 1;
      if (row.status === AppointmentStatus.COMPLETED) entry.completed += 1;
      if (row.status === AppointmentStatus.NO_SHOW) entry.noShows += 1;
      if (row.status === AppointmentStatus.CANCELLED) entry.cancelled += 1;
      if (row.status === AppointmentStatus.COMPLETED) entry.patients.add(row.patientId);
      entry.charges += (row.encounter?.claims ?? []).reduce((total, claim) => total + Number(claim.billedAmount), 0);
      groups.set(key, entry);
    }
    return {
      from,
      to,
      rows: [...groups.entries()]
        .map(([key, entry]) => ({
          locationId: key === "none" ? null : key,
          name: key === "none" ? "No location set" : locations.find((location) => location.id === key)?.name ?? "Removed location",
          visits: entry.visits,
          completed: entry.completed,
          noShows: entry.noShows,
          cancelled: entry.cancelled,
          noShowRate: entry.visits - entry.cancelled ? Math.round((entry.noShows / (entry.visits - entry.cancelled)) * 1000) / 10 : 0,
          patientsSeen: entry.patients.size,
          charges: showCharges ? entry.charges.toFixed(2) : null,
        }))
        .sort((a, b) => b.visits - a.visits),
    };
  }
}
