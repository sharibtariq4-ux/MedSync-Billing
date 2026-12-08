// API › Front desk › scheduling · business logic (service) · used by: Receptionist, Doctor and Admin
// What it does: Booking rules per visit type, add-on treatments, online booking window and idle sign-out; self check-in kiosks; private calendar feeds.
import { PATIENT_CANCELLATION_NOTICE_HOURS } from "../appointments/appointment.service";
import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { AppointmentStatus, Prisma, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { createOpaqueToken, hashToken } from "../../access/auth/tokens";
import { recordAudit } from "../../platform/common/audit";
import { zonedDayRange, zonedParts } from "../../platform/common/zoned-time";
import { NotificationService } from "../../platform/notifications/notification.service";
import { currencyOf, limitIn, moneyText } from "../../platform/common/currency";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { parseAddOns, parseVisitTypeSettings, VISIT_TYPE_KEYS } from "../appointments/visit-types";

const VISIT_LABEL: Record<string, string> = {
  NEW_PATIENT: "New patient visit",
  FOLLOW_UP: "Follow-up",
  ANNUAL_WELLNESS: "Annual wellness visit",
  SICK_VISIT: "Sick visit",
  PROCEDURE: "Procedure",
  TELEHEALTH: "Telehealth",
};

/**
 * Stage 7g: booking rules per visit type, add-on treatments, online booking
 * window and idle sign-out; self check-in kiosks; private calendar feeds.
 */
@Injectable()
export class SchedulingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  /* ---------- Settings ---------- */

  async settings(user: AuthenticatedUser) {
    const organization = await this.prisma.organization.findUniqueOrThrow({
      where: { id: user.organizationId },
      select: { visitTypeSettings: true, appointmentAddOns: true, onlineBookingDays: true, idleTimeoutMinutes: true, noShowFee: true, lateCancelFee: true },
    });
    const rules = parseVisitTypeSettings(organization.visitTypeSettings);
    const addOns = parseAddOns(organization.appointmentAddOns);
    if (user.role === UserRole.PATIENT) {
      // Patients only need what they can book online.
      return {
        visitTypes: VISIT_TYPE_KEYS.filter((type) => rules[type].onlineBookable).map((type) => ({ type, minutes: rules[type].minutes, minNoticeHours: rules[type].minNoticeHours })),
        addOns: addOns.map(({ id, name, minutes }) => ({ id, name, minutes })),
        onlineBookingDays: organization.onlineBookingDays,
      };
    }
    return {
      rules,
      addOns,
      onlineBookingDays: organization.onlineBookingDays,
      idleTimeoutMinutes: organization.idleTimeoutMinutes,
      missedVisitFees: {
        noShow: organization.noShowFee && Number(organization.noShowFee) > 0 ? Number(organization.noShowFee).toFixed(2) : null,
        lateCancel: organization.lateCancelFee && Number(organization.lateCancelFee) > 0 ? Number(organization.lateCancelFee).toFixed(2) : null,
        lateCancelHours: PATIENT_CANCELLATION_NOTICE_HOURS,
      },
      canManage: user.permissions.includes(Permission.OrganizationManage),
    };
  }

  async updateSettings(
    input: { rules?: Record<string, unknown>; addOns?: unknown[]; onlineBookingDays?: number; idleTimeoutMinutes?: number; noShowFee?: number | null; lateCancelFee?: number | null },
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    if (!user.permissions.includes(Permission.OrganizationManage)) throw new ForbiddenException("Only administrators can change scheduling rules.");
    const data: Prisma.OrganizationUpdateInput = {};
    if (input.rules !== undefined) data.visitTypeSettings = parseVisitTypeSettings(input.rules, true) as unknown as Prisma.InputJsonValue;
    if (input.addOns !== undefined) data.appointmentAddOns = parseAddOns(input.addOns, true) as unknown as Prisma.InputJsonValue;
    if (input.onlineBookingDays !== undefined) data.onlineBookingDays = input.onlineBookingDays;
    if (input.idleTimeoutMinutes !== undefined) data.idleTimeoutMinutes = input.idleTimeoutMinutes;
    for (const key of ["noShowFee", "lateCancelFee"] as const) {
      const value = input[key];
      if (value === undefined) continue;
      const currency = await currencyOf(this.prisma, user.organizationId);
      if (value !== null && (!Number.isFinite(value) || value < 0 || value > limitIn(currency, 1000))) {
        throw new BadRequestException(`Missed-visit fees can be up to ${moneyText(limitIn(currency, 1000), currency)}.`);
      }
      data[key] = value ? new Prisma.Decimal(value).toDecimalPlaces(2) : null;
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({ where: { id: user.organizationId }, data });
      await recordAudit(tx, user, "SCHEDULING_SETTINGS_UPDATED", "Organization", user.organizationId, { details: { fields: Object.keys(data) }, ipAddress });
    });
    return this.settings(user);
  }

  /* ---------- Kiosk devices ---------- */

  private requireFrontDesk(user: AuthenticatedUser) {
    if (user.role === UserRole.PATIENT || !user.permissions.includes(Permission.AppointmentsWrite) || user.role === UserRole.DOCTOR) {
      throw new ForbiddenException("Kiosks are set up by the front desk or an administrator.");
    }
  }

  async listKiosks(user: AuthenticatedUser) {
    this.requireFrontDesk(user);
    return this.prisma.kioskDevice.findMany({
      where: { organizationId: user.organizationId, revokedAt: null },
      select: { id: true, name: true, createdAt: true, lastUsedAt: true },
      orderBy: { createdAt: "desc" },
    });
  }

  /** Creates a kiosk and returns its secret link once; only a hash is stored. */
  async createKiosk(name: string, user: AuthenticatedUser, ipAddress?: string) {
    this.requireFrontDesk(user);
    const token = createOpaqueToken();
    const device = await this.prisma.$transaction(async (tx) => {
      const created = await tx.kioskDevice.create({ data: { organizationId: user.organizationId, name: name.trim(), tokenHash: hashToken(token), createdById: user.id } });
      await recordAudit(tx, user, "KIOSK_CREATED", "KioskDevice", created.id, { details: { name: created.name }, ipAddress });
      return created;
    });
    return { id: device.id, name: device.name, token };
  }

  async revokeKiosk(id: string, user: AuthenticatedUser, ipAddress?: string) {
    this.requireFrontDesk(user);
    const revoked = await this.prisma.kioskDevice.updateMany({ where: { id, organizationId: user.organizationId, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!revoked.count) throw new NotFoundException("Kiosk not found.");
    await recordAudit(this.prisma, user, "KIOSK_REVOKED", "KioskDevice", id, { ipAddress });
    return { revoked: true };
  }

  private async kioskFor(token: string | undefined) {
    if (!token || token.length < 20 || token.length > 200) throw new UnauthorizedException("This check-in screen isn't set up. Ask the front desk.");
    const device = await this.prisma.kioskDevice.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { id: true, organizationId: true, revokedAt: true, organization: { select: { name: true, timezone: true, status: true } } },
    });
    if (!device || device.revokedAt || device.organization.status !== "ACTIVE") throw new UnauthorizedException("This check-in screen isn't set up. Ask the front desk.");
    return device;
  }

  /** What the kiosk shows before anyone types anything: just the practice name. */
  async kioskInfo(token: string | undefined) {
    const device = await this.kioskFor(token);
    return { practice: device.organization.name };
  }

  /**
   * A patient checks themselves in by last name and date of birth. Only today's
   * next visit is checked in; the reply carries the first name and time only,
   * so nothing else about the patient appears on a shared screen.
   */
  async kioskCheckIn(token: string | undefined, input: { lastName: string; dateOfBirth: string }) {
    const device = await this.kioskFor(token);
    const timeZone = device.organization.timezone;
    const now = new Date();
    const today = zonedParts(now, timeZone).date;
    const { start, end } = zonedDayRange(today, timeZone);
    const dob = new Date(`${input.dateOfBirth}T00:00:00Z`);
    if (Number.isNaN(dob.getTime())) throw new BadRequestException("Enter your date of birth.");
    const notFound = new NotFoundException("We couldn't find a visit for you today. Please check your details or see the front desk.");

    const patients = await this.prisma.patient.findMany({
      where: {
        organizationId: device.organizationId,
        status: "ACTIVE",
        lastName: { equals: input.lastName.trim(), mode: "insensitive" },
        dateOfBirth: { gte: dob, lt: new Date(dob.getTime() + 86_400_000) },
      },
      select: { id: true, firstName: true, formSubmissions: { where: { status: "SENT" }, select: { id: true } } },
      take: 3,
    });
    if (patients.length !== 1) throw notFound;
    const patient = patients[0];
    const appointment = await this.prisma.appointment.findFirst({
      where: {
        organizationId: device.organizationId,
        patientId: patient.id,
        status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED] },
        startsAt: { gte: start, lt: end },
        endsAt: { gt: now },
      },
      orderBy: { startsAt: "asc" },
      select: { id: true, status: true, startsAt: true, provider: { select: { fullName: true, userId: true } } },
    });
    if (!appointment) {
      const already = await this.prisma.appointment.count({
        where: { organizationId: device.organizationId, patientId: patient.id, status: { in: [AppointmentStatus.CHECKED_IN, AppointmentStatus.IN_PROGRESS] }, startsAt: { gte: start, lt: end } },
      });
      if (already) return { firstName: patient.firstName, alreadyCheckedIn: true, time: null, provider: null, formsOutstanding: patient.formSubmissions.length };
      throw notFound;
    }
    if (appointment.startsAt.getTime() - now.getTime() > 2 * 3_600_000) {
      throw new BadRequestException("Check-in opens two hours before your visit. Please come back a little later or see the front desk.");
    }
    const changed = await this.prisma.appointment.updateMany({ where: { id: appointment.id, status: appointment.status }, data: { status: AppointmentStatus.CHECKED_IN, checkedInAt: now } });
    if (!changed.count) throw notFound;
    await this.prisma.kioskDevice.update({ where: { id: device.id }, data: { lastUsedAt: now } });
    await this.prisma.auditEvent.create({
      data: { organizationId: device.organizationId, actorUserId: null, action: "APPOINTMENT_STATUS_CHANGED", entityType: "Appointment", entityId: appointment.id, details: { from: appointment.status, to: "CHECKED_IN", via: "KIOSK", kioskId: device.id } },
    });
    const time = appointment.startsAt.toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
    if (appointment.provider.userId) {
      await this.notifications.notifyUser(device.organizationId, appointment.provider.userId, {
        type: "PATIENT_CHECKED_IN",
        title: "Patient checked in at the kiosk",
        body: `Your ${time} patient has arrived.`,
        link: "/dashboard/doctor",
      });
    }
    return { firstName: patient.firstName, alreadyCheckedIn: false, time, provider: appointment.provider.fullName, formsOutstanding: patient.formSubmissions.length };
  }

  /* ---------- Calendar subscription (iCal) ---------- */

  async feedStatus(user: AuthenticatedUser) {
    const feed = await this.prisma.calendarFeed.findUnique({ where: { userId: user.id }, select: { createdAt: true, lastUsedAt: true, organizationId: true } });
    return { active: Boolean(feed && feed.organizationId === user.organizationId), createdAt: feed?.createdAt ?? null, lastUsedAt: feed?.lastUsedAt ?? null };
  }

  /** Creates (or replaces) the caller's private feed link. The old link stops working. */
  async rotateFeed(user: AuthenticatedUser, ipAddress?: string) {
    if (user.role !== UserRole.PATIENT && user.role !== UserRole.DOCTOR && !user.permissions.includes(Permission.AppointmentsRead)) {
      throw new ForbiddenException("Calendar links are for people with a schedule.");
    }
    const token = createOpaqueToken();
    await this.prisma.$transaction(async (tx) => {
      await tx.calendarFeed.deleteMany({ where: { userId: user.id } });
      await tx.calendarFeed.create({ data: { organizationId: user.organizationId, userId: user.id, tokenHash: hashToken(token) } });
      await recordAudit(tx, user, "CALENDAR_FEED_CREATED", "CalendarFeed", user.id, { ipAddress });
    });
    return { token };
  }

  async deleteFeed(user: AuthenticatedUser, ipAddress?: string) {
    await this.prisma.calendarFeed.deleteMany({ where: { userId: user.id } });
    await recordAudit(this.prisma, user, "CALENDAR_FEED_REMOVED", "CalendarFeed", user.id, { ipAddress });
    return { removed: true };
  }

  /**
   * The iCal document. Calendar apps store events on outside servers, so events
   * never include patient names or reasons: staff see the visit type and
   * provider; patients see their own visits with the provider and practice.
   */
  async feed(token: string) {
    const feed = await this.prisma.calendarFeed.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!feed) throw new NotFoundException("Calendar not found.");
    const user = await this.prisma.user.findFirst({
      where: { id: feed.userId, organizationId: feed.organizationId, status: "ACTIVE" },
      select: { id: true, role: true, providerProfile: { select: { id: true } }, patientProfile: { select: { id: true } }, organization: { select: { name: true, streetAddress: true, city: true } } },
    });
    if (!user) throw new NotFoundException("Calendar not found.");
    await this.prisma.calendarFeed.update({ where: { id: feed.id }, data: { lastUsedAt: new Date() } });

    const where: Prisma.AppointmentWhereInput = {
      organizationId: feed.organizationId,
      startsAt: { gte: new Date(Date.now() - 30 * 86_400_000), lt: new Date(Date.now() + 180 * 86_400_000) },
      status: { notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW] },
      ...(user.role === UserRole.PATIENT ? { patientId: user.patientProfile?.id ?? "none" } : user.role === UserRole.DOCTOR ? { providerId: user.providerProfile?.id ?? "none" } : {}),
    };
    const appointments = await this.prisma.appointment.findMany({
      where,
      select: { id: true, startsAt: true, endsAt: true, visitType: true, updatedAt: true, location: true, provider: { select: { fullName: true } } },
      orderBy: { startsAt: "asc" },
    });
    const stamp = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const escape = (value: string) => value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
    const practice = user.organization.name;
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MedSync//Schedule//EN", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${escape(user.role === UserRole.PATIENT ? `${practice} visits` : `${practice} schedule`)}`];
    for (const appointment of appointments) {
      const label = VISIT_LABEL[appointment.visitType] ?? "Visit";
      const summary = user.role === UserRole.PATIENT ? `${label} with ${appointment.provider.fullName}` : user.role === UserRole.DOCTOR ? label : `${label} · ${appointment.provider.fullName}`;
      lines.push(
        "BEGIN:VEVENT",
        `UID:${appointment.id}@medsync`,
        `DTSTAMP:${stamp(appointment.updatedAt)}`,
        `DTSTART:${stamp(appointment.startsAt)}`,
        `DTEND:${stamp(appointment.endsAt)}`,
        `SUMMARY:${escape(summary)}`,
        ...(user.role === UserRole.PATIENT ? [`LOCATION:${escape(appointment.location ?? [practice, user.organization.streetAddress, user.organization.city].filter(Boolean).join(", "))}`] : []),
        "END:VEVENT",
      );
    }
    lines.push("END:VCALENDAR");
    // iCal wants CRLF line endings.
    return lines.join("\r\n") + "\r\n";
  }
}
