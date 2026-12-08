// API › Front desk › frontdesk · business logic (service) · used by: Receptionist (waiting queue, waitlist, reminders)
// What it does: The waiting-room queue for today.
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AppointmentStatus, OrganizationStatus, PatientStatus, Prisma, UserRole } from "@prisma/client";
import { toDataURL } from "qrcode";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { recordAudit } from "../../platform/common/audit";
import { hashLinkToken, newLinkToken, onlyThisComputer, publicAppUrl } from "../../platform/common/public-url";
import { DATE_PATTERN, zonedDayRange, zonedParts } from "../../platform/common/zoned-time";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";

/** Still in the queue (being waited for or being seen). */
export const ACTIVE = ["WAITING", "CALLED", "IN_SERVICE"] as const;
export const QUEUE_STATUSES = ["WAITING", "CALLED", "IN_SERVICE", "SERVED", "REMOVED", "NO_SHOW"] as const;
export type QueueStatus = (typeof QUEUE_STATUSES)[number];

/** A personal link works for a day; a hospital link (for the desk or a poster) for a year. */
const PERSONAL_LINK_HOURS = 24;
const HOSPITAL_LINK_DAYS = 365;
/** Wrong details on a personal link this many times and it stops working. */
const MAX_FAILED_TRIES = 8;
/** Finished visits needed today before a wait estimate is shown, so a guess is never shown as fact. */
const MIN_SAMPLES = 3;

type Lane = string | null;

const fullName = (person: { firstName: string; lastName: string }) => `${person.firstName} ${person.lastName}`.trim();

const entryInclude = {
  patient: { select: { id: true, firstName: true, lastName: true, memberCode: true, userId: true } },
  provider: { select: { id: true, fullName: true } },
} satisfies Prisma.QueueEntryInclude;

/**
 * The waiting-room queue for today. Patients are added at the desk, or join by themselves with
 * a link or QR code after confirming their last name, date of birth and patient ID. Each doctor
 * has their own line; patients without a doctor share the general line.
 */
@Injectable()
export class QueueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly config: ConfigService,
  ) {}

  /* ---------- Staff ---------- */

  async list(user: AuthenticatedUser, date?: string) {
    this.assertStaff(user);
    const org = await this.organization(user.organizationId);
    const day = date && DATE_PATTERN.test(date) ? date : zonedParts(new Date(), org.timezone).date;
    const rows = await this.prisma.queueEntry.findMany({
      where: { organizationId: user.organizationId, queueDate: day },
      include: entryInclude,
      orderBy: [{ sortKey: "asc" }, { joinedAt: "asc" }],
    });
    const average = await this.averageMinutes(user.organizationId, day);
    const visitIds = rows.map((row) => row.appointmentId).filter((value): value is string => Boolean(value));
    const visits = visitIds.length ? await this.prisma.appointment.findMany({ where: { id: { in: visitIds } }, select: { id: true, startsAt: true } }) : [];
    const visitTime = new Map(visits.map((visit) => [visit.id, visit.startsAt]));
    return {
      date: day,
      averageMinutes: average,
      counts: Object.fromEntries(QUEUE_STATUSES.map((status) => [status, rows.filter((row) => row.status === status).length])),
      entries: rows.map((row) => {
        const place = this.place(row, rows);
        return {
          id: row.id,
          status: row.status,
          source: row.source,
          position: place.position,
          ahead: place.ahead,
          joinedAt: row.joinedAt,
          calledAt: row.calledAt,
          servedAt: row.servedAt,
          expectedAt: row.expectedAt,
          appointmentAt: row.appointmentId ? visitTime.get(row.appointmentId) ?? null : null,
          estimatedMinutes: place.position && average !== null ? Math.round(place.ahead * average) : null,
          note: row.note,
          notice: { last: row.lastNotice, at: row.lastNoticeAt, inApp: Boolean(row.patient.userId) },
          patient: { id: row.patient.id, name: fullName(row.patient), memberCode: row.patient.memberCode },
          provider: row.provider ? { id: row.provider.id, name: row.provider.fullName } : null,
        };
      }),
    };
  }

  async add(input: { patientId: string; providerId?: string | null; note?: string | null }, user: AuthenticatedUser, ipAddress?: string) {
    this.assertDesk(user);
    const patient = await this.prisma.patient.findFirst({
      where: { id: input.patientId, organizationId: user.organizationId, mergedIntoId: null, status: PatientStatus.ACTIVE },
      select: { id: true },
    });
    if (!patient) throw new NotFoundException("Patient not found.");
    if (input.providerId) await this.assertProvider(input.providerId, user);
    const entry = await this.enqueue(user.organizationId, patient.id, { source: "STAFF", providerId: input.providerId ?? null, note: input.note ?? null, createdById: user.id });
    if (entry.existing) {
      throw new ConflictException(entry.view.position ? `This patient is already on today's waiting list (number ${entry.view.position}).` : "This patient is already on today's waiting list and is being seen.");
    }
    await recordAudit(this.prisma, user, "QUEUE_ADDED", "QueueEntry", entry.id, { details: { patientId: patient.id }, ipAddress });
    return entry.view;
  }

  async update(id: string, input: { status?: QueueStatus; note?: string | null; providerId?: string | null }, user: AuthenticatedUser, ipAddress?: string) {
    this.assertStaff(user);
    const entry = await this.prisma.queueEntry.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!entry) throw new NotFoundException("This patient isn't on the waiting list.");
    if (input.status && !QUEUE_STATUSES.includes(input.status)) throw new BadRequestException("Unknown status.");
    if (!this.isDesk(user) && (input.providerId !== undefined || input.status === "REMOVED")) {
      throw new ForbiddenException("Only the front desk can move or remove patients.");
    }
    if (input.providerId) await this.assertProvider(input.providerId, user);
    const now = new Date();
    const status = input.status;
    const backInLine = status === "WAITING" && entry.status !== "WAITING";
    const updated = await this.prisma.queueEntry.update({
      where: { id },
      data: {
        status,
        note: input.note === undefined ? undefined : input.note?.trim().slice(0, 300) || null,
        providerId: input.providerId === undefined ? undefined : input.providerId || null,
        ...((status === "CALLED" || status === "IN_SERVICE") && !entry.calledAt ? { calledAt: now } : {}),
        ...(status === "SERVED" ? { servedAt: now, calledAt: entry.calledAt ?? now } : {}),
        ...(status === "REMOVED" || status === "NO_SHOW" ? { removedAt: now } : {}),
        // Back in line: a new place at the end, so nobody already waiting is skipped.
        ...(backInLine ? { sortKey: await this.nextSortKey(entry.organizationId, entry.queueDate), calledAt: null, servedAt: null, removedAt: null, lastNotice: null } : {}),
      },
    });
    await recordAudit(this.prisma, user, "QUEUE_UPDATED", "QueueEntry", id, { details: { from: entry.status, to: status ?? entry.status }, ipAddress });
    if (status === "CALLED") await this.tell(updated.id, "CALLED");
    await this.refreshNotices(entry.organizationId, entry.queueDate);
    return { id: updated.id, status: updated.status };
  }

  /** Calls the first waiting patient (in one doctor's line, the general line, or anyone). */
  async callNext(input: { providerId?: string | null }, user: AuthenticatedUser, ipAddress?: string) {
    this.assertStaff(user);
    const org = await this.organization(user.organizationId);
    const day = zonedParts(new Date(), org.timezone).date;
    let lane: Lane | undefined = input.providerId === undefined ? undefined : input.providerId || null;
    if (!this.isDesk(user)) {
      // A doctor calls their own patients.
      const own = await this.prisma.provider.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
      if (!own) throw new ForbiddenException("Your account isn't linked to a doctor profile.");
      lane = own.id;
    }
    const next = await this.prisma.queueEntry.findFirst({
      where: { organizationId: user.organizationId, queueDate: day, status: "WAITING", ...(lane === undefined ? {} : { providerId: lane }) },
      orderBy: [{ sortKey: "asc" }, { joinedAt: "asc" }],
      select: { id: true },
    });
    if (!next) throw new NotFoundException("Nobody is waiting.");
    return this.update(next.id, { status: "CALLED" }, user, ipAddress);
  }

  /** Moves a waiting patient up or down one place, or to the front of their line. */
  async move(id: string, direction: "up" | "down" | "top", user: AuthenticatedUser, ipAddress?: string) {
    this.assertDesk(user);
    const entry = await this.prisma.queueEntry.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!entry) throw new NotFoundException("This patient isn't on the waiting list.");
    if (entry.status !== "WAITING") throw new BadRequestException("Only waiting patients can be moved.");
    const line = await this.prisma.queueEntry.findMany({
      where: { organizationId: entry.organizationId, queueDate: entry.queueDate, status: "WAITING", providerId: entry.providerId },
      orderBy: [{ sortKey: "asc" }, { joinedAt: "asc" }],
      select: { id: true, sortKey: true },
    });
    const at = line.findIndex((row) => row.id === id);
    let sortKey: number | null = null;
    if (direction === "top" && at > 0) sortKey = line[0].sortKey - 1;
    if (direction === "up" && at > 0) sortKey = at === 1 ? line[0].sortKey - 1 : (line[at - 1].sortKey + line[at - 2].sortKey) / 2;
    if (direction === "down" && at >= 0 && at < line.length - 1) sortKey = at === line.length - 2 ? line[at + 1].sortKey + 1 : (line[at + 1].sortKey + line[at + 2].sortKey) / 2;
    if (sortKey === null) return { id, moved: false };
    await this.prisma.queueEntry.update({ where: { id }, data: { sortKey } });
    await recordAudit(this.prisma, user, "QUEUE_REORDERED", "QueueEntry", id, { details: { direction }, ipAddress });
    await this.refreshNotices(entry.organizationId, entry.queueDate);
    return { id, moved: true };
  }

  /**
   * A link and QR code for joining the waiting list. With a patient it's personal (one day);
   * without one it's the hospital's link for the desk or a poster. Patients always confirm their
   * last name, date of birth and patient ID, so the link itself reveals nothing about anyone.
   */
  async createInvite(input: { patientId?: string | null }, user: AuthenticatedUser, ipAddress?: string) {
    this.assertDesk(user);
    let patient: { id: string; firstName: string; lastName: string; memberCode: string | null; dateOfBirth: Date | null } | null = null;
    if (input.patientId) {
      patient = await this.prisma.patient.findFirst({
        where: { id: input.patientId, organizationId: user.organizationId, mergedIntoId: null, status: PatientStatus.ACTIVE },
        select: { id: true, firstName: true, lastName: true, memberCode: true, dateOfBirth: true },
      });
      if (!patient) throw new NotFoundException("Patient not found.");
    }
    const { token, hash } = newLinkToken();
    const expiresAt = new Date(Date.now() + (patient ? PERSONAL_LINK_HOURS * 3_600_000 : HOSPITAL_LINK_DAYS * 86_400_000));
    const invite = await this.prisma.$transaction(async (tx) => {
      // A new personal link replaces the patient's earlier ones.
      if (patient) await tx.queueInvite.updateMany({ where: { organizationId: user.organizationId, patientId: patient.id, revokedAt: null }, data: { revokedAt: new Date() } });
      const created = await tx.queueInvite.create({ data: { organizationId: user.organizationId, patientId: patient?.id ?? null, tokenHash: hash, createdById: user.id, expiresAt } });
      await recordAudit(tx, user, "QUEUE_LINK_CREATED", "QueueInvite", created.id, { details: { personal: Boolean(patient) }, ipAddress });
      return created;
    });
    const org = await this.organization(user.organizationId);
    // The token is after the #, so browsers never send it to a server log.
    const link = `${publicAppUrl(this.config)}/queue#${token}`;
    return {
      id: invite.id,
      link,
      qrDataUrl: await toDataURL(link, { margin: 2, width: 480 }),
      expiresAt,
      phoneReady: !onlyThisComputer(link),
      hospital: org.name,
      patient: patient ? { name: fullName(patient), memberCode: patient.memberCode, hasDateOfBirth: Boolean(patient.dateOfBirth) } : null,
      instructions: [
        "Scan the QR code or open the link on your phone.",
        `Enter your last name, date of birth and patient ID${patient?.memberCode ? ` (${patient.memberCode})` : ""}.`,
        "You'll see your number in the queue and how many people are ahead of you.",
      ],
    };
  }

  /* ---------- Patients (public, with the link) ---------- */

  async inviteInfo(token: string | undefined) {
    const invite = await this.inviteFor(token);
    return { hospital: invite.organization.name, personal: Boolean(invite.patientId) };
  }

  async join(token: string | undefined, input: { lastName: string; dateOfBirth: string; patientId: string }) {
    const invite = await this.inviteFor(token);
    const dob = new Date(`${input.dateOfBirth}T00:00:00Z`);
    if (!DATE_PATTERN.test(input.dateOfBirth) || Number.isNaN(dob.getTime())) throw new BadRequestException("Enter your date of birth.");
    const patient = await this.prisma.patient.findFirst({
      where: {
        organizationId: invite.organizationId,
        memberCode: input.patientId.trim().toUpperCase(),
        lastName: { equals: input.lastName.trim(), mode: "insensitive" },
        dateOfBirth: { gte: dob, lt: new Date(dob.getTime() + 86_400_000) },
        status: PatientStatus.ACTIVE,
        mergedIntoId: null,
      },
      select: { id: true },
    });
    if (!patient || (invite.patientId && invite.patientId !== patient.id)) {
      if (invite.patientId) {
        const tries = await this.prisma.queueInvite.update({ where: { id: invite.id }, data: { failedAttempts: { increment: 1 } }, select: { failedAttempts: true } });
        if (tries.failedAttempts >= MAX_FAILED_TRIES) await this.prisma.queueInvite.update({ where: { id: invite.id }, data: { revokedAt: new Date() } });
      }
      throw new BadRequestException("We couldn't confirm your details. Check your last name, date of birth and patient ID, or ask the front desk.");
    }
    await this.prisma.queueInvite.update({ where: { id: invite.id }, data: { lastUsedAt: new Date() } });
    const entry = await this.enqueue(invite.organizationId, patient.id, { source: "LINK", providerId: null, note: null, createdById: null, newStatusLink: true });
    await this.prisma.auditEvent.create({
      data: { organizationId: invite.organizationId, actorUserId: null, action: entry.existing ? "QUEUE_STATUS_OPENED" : "QUEUE_SELF_JOINED", entityType: "QueueEntry", entityId: entry.id, details: { via: "LINK", inviteId: invite.id } },
    });
    if (!entry.existing) {
      await this.notifications.notifyRoles(invite.organizationId, [UserRole.RECEPTIONIST, UserRole.ADMIN], {
        type: "QUEUE_SELF_JOINED",
        title: "A patient joined the waiting list",
        body: entry.view.position ? `Number ${entry.view.position} in the queue.` : undefined,
        link: "/dashboard/queue",
      });
    }
    return { ...entry.view, alreadyInQueue: entry.existing, statusToken: entry.statusToken };
  }

  /** The patient's own "where am I" page, refreshed by their phone. */
  async status(statusToken: string | undefined) {
    if (!statusToken || statusToken.length < 20 || statusToken.length > 100) throw new NotFoundException("This waiting-list link isn't valid.");
    const entry = await this.prisma.queueEntry.findUnique({ where: { statusTokenHash: hashLinkToken(statusToken) }, select: { id: true } });
    if (!entry) throw new NotFoundException("This waiting-list link isn't valid. Ask the front desk.");
    return this.publicView(entry.id);
  }

  /** Signed-in patients: today's place in the queue, if any. */
  async mine(user: AuthenticatedUser) {
    if (user.role !== UserRole.PATIENT) throw new ForbiddenException("This view is for patients.");
    const patient = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) return null;
    const org = await this.organization(user.organizationId);
    const entry = await this.prisma.queueEntry.findFirst({
      where: { organizationId: user.organizationId, patientId: patient.id, queueDate: zonedParts(new Date(), org.timezone).date },
      orderBy: { joinedAt: "desc" },
      select: { id: true },
    });
    return entry ? this.publicView(entry.id) : null;
  }

  /* ---------- Shared ---------- */

  /**
   * Puts a patient in today's queue, or returns their place if they're already in it
   * (so a double tap or a second scan never adds them twice).
   */
  private async enqueue(organizationId: string, patientId: string, options: { source: string; providerId: string | null; note: string | null; createdById: string | null; newStatusLink?: boolean }) {
    const org = await this.organization(organizationId);
    const day = zonedParts(new Date(), org.timezone).date;
    const { start, end } = zonedDayRange(day, org.timezone);
    const link = options.newStatusLink ? newLinkToken() : null;

    const result = await this.prisma.$transaction(async (tx) => {
      // One at a time per patient and day: a second join waits here, then finds the first.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`queue:${organizationId}:${patientId}:${day}`}))`;
      const existing = await tx.queueEntry.findFirst({
        where: { organizationId, patientId, queueDate: day, status: { in: [...ACTIVE] } },
        select: { id: true },
      });
      if (existing) {
        if (link) await tx.queueEntry.update({ where: { id: existing.id }, data: { statusTokenHash: link.hash } });
        return { id: existing.id, existing: true };
      }
      // Today's visit, if there is one, gives the doctor and the expected time.
      const visit = await tx.appointment.findFirst({
        where: {
          organizationId, patientId,
          status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED, AppointmentStatus.CHECKED_IN] },
          startsAt: { gte: start, lt: end },
        },
        orderBy: { startsAt: "asc" },
        select: { id: true, providerId: true, startsAt: true },
      });
      const created = await tx.queueEntry.create({
        data: {
          organizationId, patientId,
          queueDate: day,
          sortKey: await this.nextSortKey(organizationId, day, tx),
          source: options.source,
          appointmentId: visit?.id ?? null,
          providerId: options.providerId ?? visit?.providerId ?? null,
          expectedAt: visit?.startsAt ?? null,
          note: options.note?.trim().slice(0, 300) || null,
          createdById: options.createdById,
          statusTokenHash: link?.hash ?? null,
        },
        select: { id: true },
      });
      return { id: created.id, existing: false };
    });
    if (!result.existing) await this.tell(result.id, "JOINED");
    await this.refreshNotices(organizationId, day);
    return { ...result, view: await this.publicView(result.id), statusToken: link?.token ?? null };
  }

  /** What the patient sees: their number, how many are ahead, and an estimate only when it's reliable. */
  private async publicView(id: string) {
    const entry = await this.prisma.queueEntry.findUniqueOrThrow({ where: { id }, include: entryInclude });
    const [line, org, average] = await Promise.all([
      this.prisma.queueEntry.findMany({
        where: { organizationId: entry.organizationId, queueDate: entry.queueDate, status: "WAITING", providerId: entry.providerId },
        select: { id: true, status: true, providerId: true },
        orderBy: [{ sortKey: "asc" }, { joinedAt: "asc" }],
      }),
      this.organization(entry.organizationId),
      this.averageMinutes(entry.organizationId, entry.queueDate),
    ]);
    const place = this.place(entry, line);
    return {
      hospital: org.name,
      firstName: entry.patient.firstName,
      memberCode: entry.patient.memberCode,
      status: entry.status,
      position: place.position,
      ahead: place.ahead,
      estimatedMinutes: place.position && average !== null ? Math.round(place.ahead * average) : null,
      doctor: entry.provider?.fullName ?? null,
      expectedAt: entry.expectedAt,
      joinedAt: entry.joinedAt,
      date: entry.queueDate,
    };
  }

  private place(entry: { id: string; status: string; providerId: string | null }, rows: Array<{ id: string; status: string; providerId: string | null }>) {
    if (entry.status !== "WAITING") return { position: null as number | null, ahead: 0 };
    const line = rows.filter((row) => row.status === "WAITING" && row.providerId === entry.providerId);
    const index = line.findIndex((row) => row.id === entry.id);
    return { position: index + 1, ahead: index };
  }

  /** Median minutes from being called to being done, today. Null until there are enough finished visits. */
  private async averageMinutes(organizationId: string, day: string): Promise<number | null> {
    const served = await this.prisma.queueEntry.findMany({
      where: { organizationId, queueDate: day, status: "SERVED", calledAt: { not: null }, servedAt: { not: null } },
      select: { calledAt: true, servedAt: true },
      orderBy: { servedAt: "desc" },
      take: 20,
    });
    const minutes = served
      .map((row) => (row.servedAt!.getTime() - row.calledAt!.getTime()) / 60_000)
      .filter((value) => value > 0 && value < 240)
      .sort((a, b) => a - b);
    if (minutes.length < MIN_SAMPLES) return null;
    return Math.max(1, Math.round(minutes[Math.floor(minutes.length / 2)]));
  }

  private async nextSortKey(organizationId: string, day: string, client: Prisma.TransactionClient | PrismaService = this.prisma) {
    const last = await client.queueEntry.aggregate({ where: { organizationId, queueDate: day }, _max: { sortKey: true } });
    return (last._max.sortKey ?? 0) + 1;
  }

  /**
   * After the queue changes, tells whoever is now first in a line that they're next.
   * Each patient hears "you're next" once, so moving people around never floods them.
   */
  async refreshNotices(organizationId: string, day: string) {
    const waiting = await this.prisma.queueEntry.findMany({
      where: { organizationId, queueDate: day, status: "WAITING" },
      orderBy: [{ sortKey: "asc" }, { joinedAt: "asc" }],
      select: { id: true, providerId: true, lastNotice: true },
    });
    const firstInLine = new Map<Lane, { id: string; lastNotice: string | null }>();
    for (const row of waiting) if (!firstInLine.has(row.providerId)) firstInLine.set(row.providerId, row);
    for (const row of firstInLine.values()) if (row.lastNotice !== "NEXT" && row.lastNotice !== "CALLED") await this.tell(row.id, "NEXT");
  }

  /** An in-app notice for patients with a portal account. The notice is recorded either way (their link page shows the status). */
  async tell(id: string, notice: "JOINED" | "NEXT" | "CALLED" | "APPROACHING") {
    const entry = await this.prisma.queueEntry.findUnique({ where: { id }, include: entryInclude });
    if (!entry) return;
    await this.prisma.queueEntry.update({ where: { id }, data: { lastNotice: notice, lastNoticeAt: new Date() } });
    if (!entry.patient.userId) return;
    const doctor = entry.provider ? ` for ${entry.provider.fullName}` : "";
    const message = {
      JOINED: { type: "QUEUE_JOINED", title: "You joined the waiting list", body: `You're on today's list${doctor}. We'll tell you when you're next.` },
      NEXT: { type: "QUEUE_NEXT", title: "You're next", body: `Please stay close: you're first in line${doctor}.` },
      CALLED: { type: "QUEUE_CALLED", title: "It's your turn", body: `Please come in now${doctor}.` },
      APPROACHING: { type: "QUEUE_APPROACHING", title: "Your appointment is about to begin. Please get ready.", body: `Your visit${doctor} is coming up soon.` },
    }[notice];
    await this.notifications.notifyUser(entry.organizationId, entry.patient.userId, { ...message, link: "/dashboard/patient/waitlist" });
  }

  private async inviteFor(token: string | undefined) {
    if (!token || token.length < 20 || token.length > 100) throw new NotFoundException("This waiting-list link isn't valid. Ask the front desk for a new one.");
    const invite = await this.prisma.queueInvite.findUnique({
      where: { tokenHash: hashLinkToken(token) },
      include: { organization: { select: { name: true, status: true } } },
    });
    if (!invite || invite.revokedAt || invite.expiresAt <= new Date() || invite.organization.status !== OrganizationStatus.ACTIVE) {
      throw new NotFoundException("This waiting-list link isn't valid or has expired. Ask the front desk for a new one.");
    }
    return invite;
  }

  private organization(id: string) {
    return this.prisma.organization.findUniqueOrThrow({ where: { id }, select: { name: true, timezone: true } });
  }

  private async assertProvider(providerId: string, user: AuthenticatedUser) {
    const found = await this.prisma.provider.count({ where: { id: providerId, organizationId: user.organizationId } });
    if (!found) throw new BadRequestException("Doctor not found.");
  }

  /** The front desk: receptionists, administrators, and a single doctor who runs the whole account. */
  private isDesk(user: AuthenticatedUser) {
    return user.permissions.includes(Permission.PatientsWrite);
  }

  private assertDesk(user: AuthenticatedUser) {
    if (!this.isDesk(user)) throw new ForbiddenException("Only the front desk can do this.");
  }

  private assertStaff(user: AuthenticatedUser) {
    if (!this.isDesk(user) && user.role !== UserRole.DOCTOR) throw new ForbiddenException("The waiting list is for the front desk and doctors.");
  }
}
