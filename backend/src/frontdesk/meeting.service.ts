import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AppointmentStatus, PatientStatus, Prisma, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../auth/auth.types";
import { Permission } from "../auth/permissions";
import { recordAudit } from "../common/audit";
import { emailLayout, escapeHtml, MailService } from "../mail/mail.service";
import { NotificationService } from "../notifications/notification.service";
import { PrismaService } from "../prisma/prisma.service";
import { CallMode, createVideoRoom, videoProviderName } from "./video-provider";

const MODE_LABEL: Record<CallMode, string> = { AUDIO: "Audio call", VIDEO: "Video call" };
/** The room opens this long before the start, and stays open this long after the end. */
const OPEN_BEFORE_MS = 15 * 60_000;
const OPEN_AFTER_MS = 60 * 60_000;

const meetingInclude = {
  patient: { select: { id: true, firstName: true, lastName: true, memberCode: true, userId: true, email: true, phone: true } },
  provider: { select: { id: true, fullName: true, userId: true } },
} satisfies Prisma.MeetingInclude;
type MeetingRow = Prisma.MeetingGetPayload<{ include: typeof meetingInclude }>;

/**
 * Online meetings between a patient and a doctor, which the front desk schedules, and quick
 * audio or video calls the front desk starts with a patient or a doctor. The call itself runs
 * on the video service in video-provider.ts; MedSync keeps the schedule, who may join, and the
 * reminders.
 */
@Injectable()
export class MeetingService {
  private readonly logger = new Logger(MeetingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  async list(user: AuthenticatedUser, scope: "upcoming" | "past" = "upcoming") {
    const now = new Date();
    const mine = await this.visibility(user);
    const rows = await this.prisma.meeting.findMany({
      where: {
        organizationId: user.organizationId,
        ...mine,
        ...(scope === "upcoming"
          ? { status: "SCHEDULED", startsAt: { gte: new Date(now.getTime() - 3 * 3_600_000) } }
          : { OR: [{ status: { not: "SCHEDULED" } }, { startsAt: { lt: new Date(now.getTime() - 3 * 3_600_000) } }] }),
      },
      include: meetingInclude,
      orderBy: { startsAt: scope === "upcoming" ? "asc" : "desc" },
      take: 100,
    });
    return { provider: videoProviderName(this.config), meetings: rows.map((row) => this.present(row, user)) };
  }

  async create(
    input: { patientId: string; providerId: string; startsAt: string; durationMinutes?: number; mode: CallMode; title?: string; notes?: string },
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    this.assertDesk(user);
    const startsAt = new Date(input.startsAt);
    if (Number.isNaN(startsAt.getTime())) throw new BadRequestException("Choose the meeting date and time.");
    if (startsAt.getTime() < Date.now() - 5 * 60_000) throw new BadRequestException("The meeting time has already passed.");
    const duration = Math.round(input.durationMinutes ?? 30);
    if (duration < 10 || duration > 180) throw new BadRequestException("A meeting can be 10 to 180 minutes long.");
    const endsAt = new Date(startsAt.getTime() + duration * 60_000);
    const [patient, provider] = await Promise.all([
      this.prisma.patient.findFirst({ where: { id: input.patientId, organizationId: user.organizationId, mergedIntoId: null, status: PatientStatus.ACTIVE }, select: { id: true, firstName: true, lastName: true } }),
      this.prisma.provider.findFirst({ where: { id: input.providerId, organizationId: user.organizationId }, select: { id: true, fullName: true } }),
    ]);
    if (!patient) throw new NotFoundException("Patient not found.");
    if (!provider) throw new NotFoundException("Doctor not found.");

    // The doctor can't be in two places at once.
    const [visit, meeting] = await Promise.all([
      this.prisma.appointment.findFirst({
        where: { organizationId: user.organizationId, providerId: provider.id, status: { notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW] }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
        select: { id: true },
      }),
      this.prisma.meeting.findMany({ where: { organizationId: user.organizationId, providerId: provider.id, status: "SCHEDULED", startsAt: { lt: endsAt, gt: new Date(startsAt.getTime() - 4 * 3_600_000) } }, select: { startsAt: true, durationMinutes: true } }),
    ]);
    if (visit) throw new BadRequestException(`${provider.fullName} has an appointment at that time. Choose another time.`);
    if (meeting.some((row) => row.startsAt.getTime() + row.durationMinutes * 60_000 > startsAt.getTime())) {
      throw new BadRequestException(`${provider.fullName} has another meeting at that time. Choose another time.`);
    }

    const room = await createVideoRoom(this.config, { mode: input.mode, endsAt, hospitalServer: await this.hospitalServer(user.organizationId) });
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.meeting.create({
        data: {
          organizationId: user.organizationId,
          patientId: patient.id,
          providerId: provider.id,
          title: input.title?.trim().slice(0, 120) || `${MODE_LABEL[input.mode]}: ${patient.firstName} ${patient.lastName} with ${provider.fullName}`,
          mode: input.mode,
          kind: "SCHEDULED",
          startsAt,
          durationMinutes: duration,
          videoProvider: room.provider,
          roomName: room.roomName,
          joinUrl: room.joinUrl,
          notes: input.notes?.trim().slice(0, 1000) || null,
          createdById: user.id,
        },
        include: meetingInclude,
      });
      await recordAudit(tx, user, "MEETING_SCHEDULED", "Meeting", row.id, { details: { mode: input.mode, patientId: patient.id, providerId: provider.id }, ipAddress });
      return row;
    });
    await this.announce(created, "MEETING_SCHEDULED");
    return this.present(created, user);
  }

  /** A call the front desk starts now, with a patient or a doctor. */
  async startCall(input: { with: "PATIENT" | "DOCTOR"; patientId?: string; providerId?: string; mode: CallMode }, user: AuthenticatedUser, ipAddress?: string) {
    this.assertDesk(user);
    let patient: { id: string; firstName: string; lastName: string } | null = null;
    let provider: { id: string; fullName: string; userId: string | null } | null = null;
    if (input.with === "PATIENT") {
      if (!input.patientId) throw new BadRequestException("Choose the patient.");
      patient = await this.prisma.patient.findFirst({ where: { id: input.patientId, organizationId: user.organizationId, mergedIntoId: null, status: PatientStatus.ACTIVE }, select: { id: true, firstName: true, lastName: true } });
      if (!patient) throw new NotFoundException("Patient not found.");
    } else {
      if (!input.providerId) throw new BadRequestException("Choose the doctor.");
      provider = await this.prisma.provider.findFirst({ where: { id: input.providerId, organizationId: user.organizationId }, select: { id: true, fullName: true, userId: true } });
      if (!provider) throw new NotFoundException("Doctor not found.");
    }
    const startsAt = new Date();
    const room = await createVideoRoom(this.config, { mode: input.mode, endsAt: new Date(startsAt.getTime() + 30 * 60_000), hospitalServer: await this.hospitalServer(user.organizationId) });
    const created = await this.prisma.meeting.create({
      data: {
        organizationId: user.organizationId,
        patientId: patient?.id ?? null,
        providerId: provider?.id ?? null,
        title: `${MODE_LABEL[input.mode]} from the front desk with ${patient ? `${patient.firstName} ${patient.lastName}` : provider!.fullName}`,
        mode: input.mode,
        kind: "INSTANT",
        startsAt,
        durationMinutes: 30,
        videoProvider: room.provider,
        roomName: room.roomName,
        joinUrl: room.joinUrl,
        createdById: user.id,
      },
      include: meetingInclude,
    });
    await recordAudit(this.prisma, user, "CALL_STARTED", "Meeting", created.id, { details: { mode: input.mode, with: input.with }, ipAddress });
    await this.announce(created, "CALL_STARTED");
    return this.present(created, user);
  }

  /** The room link, for someone in the meeting, while the room is open. */
  async join(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const meeting = await this.prisma.meeting.findFirst({ where: { id, organizationId: user.organizationId, ...(await this.visibility(user)) }, include: meetingInclude });
    if (!meeting) throw new NotFoundException("Meeting not found.");
    if (meeting.status === "CANCELLED") throw new BadRequestException("This meeting was cancelled.");
    const now = Date.now();
    const end = meeting.startsAt.getTime() + meeting.durationMinutes * 60_000;
    if (now < meeting.startsAt.getTime() - OPEN_BEFORE_MS) throw new BadRequestException("The meeting room opens 15 minutes before the start.");
    if (now > end + OPEN_AFTER_MS) throw new BadRequestException("This meeting has ended.");
    await recordAudit(this.prisma, user, "MEETING_JOINED", "Meeting", id, { ipAddress });
    return { joinUrl: meeting.joinUrl, mode: meeting.mode };
  }

  async cancel(id: string, user: AuthenticatedUser, ipAddress?: string) {
    this.assertDesk(user);
    const meeting = await this.prisma.meeting.findFirst({ where: { id, organizationId: user.organizationId }, include: meetingInclude });
    if (!meeting) throw new NotFoundException("Meeting not found.");
    if (meeting.status !== "SCHEDULED") throw new BadRequestException("This meeting is already closed.");
    const updated = await this.prisma.meeting.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date() }, include: meetingInclude });
    await recordAudit(this.prisma, user, "MEETING_CANCELLED", "Meeting", id, { ipAddress });
    if (meeting.kind === "SCHEDULED") await this.announce(updated, "MEETING_CANCELLED");
    return this.present(updated, user);
  }

  /** "Starts in 15 minutes" for both people, once (the reminder job calls this). */
  async remind(meeting: MeetingRow) {
    await this.announce(meeting, "MEETING_REMINDER");
  }

  /* ---------- Helpers ---------- */

  private async announce(meeting: MeetingRow, type: "MEETING_SCHEDULED" | "MEETING_REMINDER" | "MEETING_CANCELLED" | "CALL_STARTED") {
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: meeting.organizationId }, select: { name: true, timezone: true } });
    const when = new Intl.DateTimeFormat("en-US", { timeZone: org.timezone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(meeting.startsAt);
    const mode = MODE_LABEL[meeting.mode as CallMode] ?? "Online meeting";
    const titles = {
      MEETING_SCHEDULED: `${mode} booked for ${when}`,
      MEETING_REMINDER: `Your ${mode.toLowerCase()} starts soon (${when})`,
      MEETING_CANCELLED: `${mode} on ${when} was cancelled`,
      CALL_STARTED: `The front desk is calling you (${mode.toLowerCase()})`,
    };
    const join = type === "MEETING_CANCELLED" ? "" : " Open Online Meetings in MedSync and press Join.";
    const people = [
      { userId: meeting.patient?.userId, other: meeting.provider ? meeting.provider.fullName : "the front desk" },
      { userId: meeting.provider?.userId, other: meeting.patient ? `${meeting.patient.firstName} ${meeting.patient.lastName}` : "the front desk" },
    ];
    for (const person of people) {
      if (!person.userId) continue;
      await this.notifications.notifyUser(meeting.organizationId, person.userId, {
        type,
        title: titles[type],
        body: `${mode} with ${person.other} · ${when}.${join}`,
        link: `/dashboard/meetings?open=${meeting.id}`,
      });
    }
    // A patient without a portal account gets the link by email (scheduled meetings only).
    const patient = meeting.patient;
    if (patient && !patient.userId && patient.email && this.mail.isConfigured() && (type === "MEETING_SCHEDULED" || type === "MEETING_REMINDER" || type === "MEETING_CANCELLED")) {
      const lines = type === "MEETING_CANCELLED"
        ? [`Your ${mode.toLowerCase()} with ${meeting.provider?.fullName ?? org.name} on ${when} was cancelled. Please contact ${org.name} to book another time.`]
        : [`Your ${mode.toLowerCase()} with ${meeting.provider?.fullName ?? org.name} is on ${when}.`, `Join here at that time: ${meeting.joinUrl}`, "Allow your browser to use the microphone (and camera for video)."];
      await this.mail.send({
        to: patient.email,
        subject: titles[type],
        text: [`Hi ${patient.firstName},`, "", ...lines, "", org.name].join("\n"),
        html: emailLayout(titles[type], lines.map((line) => `<p style="margin:0 0 14px;line-height:1.6">${escapeHtml(line)}</p>`).join("")),
      }).catch((error: unknown) => this.logger.warn(`Meeting email failed for ${meeting.id}: ${String(error)}`));
    }
  }

  private present(row: MeetingRow, user: AuthenticatedUser) {
    const desk = this.isDesk(user);
    return {
      id: row.id,
      title: row.title,
      mode: row.mode,
      kind: row.kind,
      status: row.status,
      startsAt: row.startsAt,
      durationMinutes: row.durationMinutes,
      endsAt: new Date(row.startsAt.getTime() + row.durationMinutes * 60_000),
      notes: desk || user.role === UserRole.DOCTOR ? row.notes : null,
      videoProvider: row.videoProvider,
      patient: row.patient ? { id: row.patient.id, name: `${row.patient.firstName} ${row.patient.lastName}`, memberCode: row.patient.memberCode, hasAccount: Boolean(row.patient.userId), phone: desk ? row.patient.phone : null } : null,
      doctor: row.provider ? { id: row.provider.id, name: row.provider.fullName, hasAccount: Boolean(row.provider.userId) } : null,
      // The front desk shares the link with people who have no account; everyone else uses Join.
      joinUrl: desk && row.status === "SCHEDULED" ? row.joinUrl : null,
    };
  }

  /** Which meetings someone can see: the front desk sees all; doctors and patients their own. */
  private async visibility(user: AuthenticatedUser): Promise<Prisma.MeetingWhereInput> {
    if (this.isDesk(user)) return {};
    if (user.role === UserRole.DOCTOR) {
      const provider = await this.prisma.provider.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
      return { providerId: provider?.id ?? "__none__" };
    }
    if (user.role === UserRole.PATIENT) {
      const patient = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
      return { patientId: patient?.id ?? "__none__" };
    }
    throw new ForbiddenException("Online meetings are for patients, doctors and the front desk.");
  }

  private async hospitalServer(organizationId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { telehealthBaseUrl: true } });
    return org?.telehealthBaseUrl ?? null;
  }

  private isDesk(user: AuthenticatedUser) {
    return user.permissions.includes(Permission.PatientsWrite);
  }

  private assertDesk(user: AuthenticatedUser) {
    if (!this.isDesk(user)) throw new ForbiddenException("Only the front desk schedules meetings and starts calls.");
  }
}
