import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AppointmentStatus, PatientStatus, Prisma, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../auth/auth.types";
import { recordAudit } from "../common/audit";
import { toMinutes, zonedParts } from "../common/zoned-time";
import { NotificationService } from "../notifications/notification.service";
import { PrismaService } from "../prisma/prisma.service";
import { ACTIVE_APPOINTMENT_STATUSES } from "../providers/provider.service";
import { parseDateOverrides, parseWeeklySchedule, windowsForDate } from "../providers/schedule";
import {
  ChangeStatusDto,
  CreateAppointmentDto,
  ListAppointmentsDto,
  UpdateAppointmentDto,
} from "./dto/appointment.dto";

/** Patients may cancel online up to this long before the visit; after that they call the practice. */
export const PATIENT_CANCELLATION_NOTICE_HOURS = 24;
const MIN_MINUTES = 5;
const MAX_MINUTES = 240;
const S = AppointmentStatus;

type Actor = "staff" | "doctor" | "patient";

/** Allowed transitions and who may perform them. */
const TRANSITIONS: Record<AppointmentStatus, Partial<Record<AppointmentStatus, Actor[]>>> = {
  SCHEDULED: { CONFIRMED: ["staff"], CHECKED_IN: ["staff"], CANCELLED: ["staff", "doctor", "patient"], NO_SHOW: ["staff"] },
  CONFIRMED: { CHECKED_IN: ["staff"], CANCELLED: ["staff", "doctor", "patient"], NO_SHOW: ["staff"] },
  CHECKED_IN: { IN_PROGRESS: ["staff", "doctor"], COMPLETED: ["staff", "doctor"] },
  IN_PROGRESS: { COMPLETED: ["staff", "doctor"] },
  COMPLETED: {},
  CANCELLED: {},
  NO_SHOW: {},
};

const appointmentSelect = {
  id: true,
  startsAt: true,
  endsAt: true,
  visitType: true,
  reason: true,
  status: true,
  location: true,
  bookedVia: true,
  confirmedAt: true,
  checkedInAt: true,
  startedAt: true,
  completedAt: true,
  cancelledAt: true,
  cancellationReason: true,
  createdAt: true,
  updatedAt: true,
  patient: { select: { id: true, firstName: true, lastName: true, dateOfBirth: true, phone: true, userId: true } },
  provider: { select: { id: true, fullName: true, specialty: true, userId: true } },
} satisfies Prisma.AppointmentSelect;

type AppointmentRecord = Prisma.AppointmentGetPayload<{ select: typeof appointmentSelect }>;

@Injectable()
export class AppointmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  /** Patients see their own visits; doctors their own schedule; staff the organization. */
  private scope(user: AuthenticatedUser): Prisma.AppointmentWhereInput {
    const base = { organizationId: user.organizationId };
    if (user.role === UserRole.PATIENT) return { ...base, patient: { userId: user.id } };
    if (user.role === UserRole.DOCTOR) return { ...base, provider: { userId: user.id } };
    return base;
  }

  private actor(user: AuthenticatedUser): Actor {
    if (user.role === UserRole.PATIENT) return "patient";
    if (user.role === UserRole.DOCTOR) return "doctor";
    return "staff";
  }

  async list(query: ListAppointmentsDto, user: AuthenticatedUser) {
    const appointments = await this.prisma.appointment.findMany({
      where: {
        ...this.scope(user),
        ...(query.providerId ? { providerId: query.providerId } : {}),
        ...(query.patientId ? { patientId: query.patientId } : {}),
        ...(query.status?.length ? { status: { in: query.status } } : {}),
        ...(query.from || query.to
          ? { startsAt: { ...(query.from ? { gte: new Date(query.from) } : {}), ...(query.to ? { lt: new Date(query.to) } : {}) } }
          : {}),
      },
      select: appointmentSelect,
      orderBy: { startsAt: "asc" },
      take: query.limit ?? 300,
    });
    return appointments.map((appointment) => this.present(appointment, user));
  }

  async get(id: string, user: AuthenticatedUser) {
    const appointment = await this.prisma.appointment.findFirst({ where: { id, ...this.scope(user) }, select: appointmentSelect });
    if (!appointment) throw new NotFoundException("Appointment not found.");
    return this.present(appointment, user);
  }

  async create(dto: CreateAppointmentDto, user: AuthenticatedUser, ipAddress?: string) {
    const actor = this.actor(user);
    let patientId = dto.patientId;
    if (actor === "patient") {
      const own = await this.prisma.patient.findFirst({
        where: { userId: user.id, organizationId: user.organizationId },
        select: { id: true },
      });
      if (!own) throw new BadRequestException("Your portal account isn't linked to a patient record yet. Contact the practice to book.");
      patientId = own.id;
    }
    if (!patientId) throw new BadRequestException("Choose the patient for this appointment.");

    const provider = await this.loadProvider(dto.providerId, user);
    if (actor === "doctor" && provider.userId !== user.id) {
      throw new ForbiddenException("Doctors can only book appointments on their own schedule.");
    }

    const patient = await this.prisma.patient.findFirst({
      where: { id: patientId, organizationId: user.organizationId },
      select: { id: true, status: true, firstName: true, lastName: true, userId: true },
    });
    if (!patient) throw new NotFoundException("Patient not found.");
    if (patient.status !== PatientStatus.ACTIVE) throw new BadRequestException("This patient's record isn't active.");

    const startsAt = new Date(dto.startsAt);
    const endsAt = dto.endsAt ? new Date(dto.endsAt) : new Date(startsAt.getTime() + provider.defaultVisitMinutes * 60_000);
    this.assertTimes(startsAt, endsAt, { allowPast: false });
    await this.assertWithinHours(provider, startsAt, endsAt, user, dto.overrideWorkingHours && actor !== "patient");

    const created = await this.serializable(async (transaction) => {
      await this.assertNoConflicts(transaction, user, { providerId: provider.id, patientId: patient.id, startsAt, endsAt });
      const appointment = await transaction.appointment.create({
        data: {
          organizationId: user.organizationId,
          patientId: patient.id,
          providerId: provider.id,
          createdById: user.id,
          startsAt,
          endsAt,
          visitType: dto.visitType,
          reason: dto.reason?.trim() || null,
          location: dto.location?.trim() || provider.location,
          bookedVia: actor === "patient" ? "PORTAL" : "STAFF",
        },
        select: appointmentSelect,
      });
      await recordAudit(transaction, user, "APPOINTMENT_CREATED", "Appointment", appointment.id, {
        details: { overrideWorkingHours: Boolean(dto.overrideWorkingHours && actor !== "patient"), bookedVia: actor === "patient" ? "PORTAL" : "STAFF" },
        ipAddress,
      });
      return appointment;
    });

    const when = this.describe(created.startsAt, await this.timeZone(user));
    if (patient.userId && patient.userId !== user.id) {
      await this.notifications.notifyUser(user.organizationId, patient.userId, {
        type: "APPOINTMENT_BOOKED",
        title: "Appointment booked",
        body: `${when} with ${provider.fullName}.`,
        link: "/dashboard/appointments",
      });
    }
    if (provider.userId && provider.userId !== user.id) {
      await this.notifications.notifyUser(user.organizationId, provider.userId, {
        type: "APPOINTMENT_BOOKED",
        title: actor === "patient" ? "New online booking" : "New appointment",
        body: `${patient.firstName} ${patient.lastName} · ${when}.`,
        link: "/dashboard/appointments",
      });
    }
    return this.present(created, user);
  }

  /** Reschedule or edit details. Staff for any appointment; doctors for their own. */
  async update(id: string, dto: UpdateAppointmentDto, user: AuthenticatedUser, ipAddress?: string) {
    const actor = this.actor(user);
    if (actor === "patient") {
      throw new ForbiddenException("To change a visit, cancel it and book a new time, or contact the practice.");
    }

    const existing = await this.prisma.appointment.findFirst({ where: { id, ...this.scope(user) }, select: appointmentSelect });
    if (!existing) throw new NotFoundException("Appointment not found.");
    if (existing.status !== S.SCHEDULED && existing.status !== S.CONFIRMED) {
      throw new BadRequestException("Only upcoming appointments that haven't started can be changed.");
    }

    const provider = await this.loadProvider(dto.providerId ?? existing.provider.id, user);
    if (actor === "doctor" && provider.userId !== user.id) {
      throw new ForbiddenException("Doctors can only manage appointments on their own schedule.");
    }

    const timeChanged = dto.startsAt !== undefined || dto.endsAt !== undefined || dto.providerId !== undefined;
    const startsAt = dto.startsAt ? new Date(dto.startsAt) : existing.startsAt;
    const endsAt = dto.endsAt
      ? new Date(dto.endsAt)
      : dto.startsAt
        ? new Date(startsAt.getTime() + (existing.endsAt.getTime() - existing.startsAt.getTime()))
        : existing.endsAt;

    if (timeChanged) {
      this.assertTimes(startsAt, endsAt, { allowPast: false });
      await this.assertWithinHours(provider, startsAt, endsAt, user, dto.overrideWorkingHours);
    }

    const updated = await this.serializable(async (transaction) => {
      if (timeChanged) {
        await this.assertNoConflicts(transaction, user, {
          providerId: provider.id,
          patientId: existing.patient.id,
          startsAt,
          endsAt,
          excludeId: id,
        });
      }
      const result = await transaction.appointment.update({
        where: { id },
        data: {
          providerId: provider.id,
          startsAt,
          endsAt,
          visitType: dto.visitType,
          reason: dto.reason === undefined ? undefined : dto.reason.trim() || null,
          location: dto.location === undefined ? undefined : dto.location.trim() || null,
          // A new time needs to be confirmed with the patient again.
          ...(timeChanged ? { status: S.SCHEDULED, confirmedAt: null } : {}),
        },
        select: appointmentSelect,
      });
      await recordAudit(transaction, user, timeChanged ? "APPOINTMENT_RESCHEDULED" : "APPOINTMENT_UPDATED", "Appointment", id, {
        details: { fields: Object.keys(dto) },
        ipAddress,
      });
      return result;
    });

    if (timeChanged && updated.patient.userId) {
      await this.notifications.notifyUser(user.organizationId, updated.patient.userId, {
        type: "APPOINTMENT_RESCHEDULED",
        title: "Appointment rescheduled",
        body: `Your visit is now ${this.describe(updated.startsAt, await this.timeZone(user))} with ${updated.provider.fullName}.`,
        link: "/dashboard/appointments",
      });
    }
    return this.present(updated, user);
  }

  async changeStatus(id: string, dto: ChangeStatusDto, user: AuthenticatedUser, ipAddress?: string) {
    const actor = this.actor(user);
    const existing = await this.prisma.appointment.findFirst({ where: { id, ...this.scope(user) }, select: appointmentSelect });
    if (!existing) throw new NotFoundException("Appointment not found.");

    const allowedActors = TRANSITIONS[existing.status][dto.status];
    if (!allowedActors) {
      throw new BadRequestException(`An appointment that is ${this.label(existing.status)} can't be marked ${this.label(dto.status)}.`);
    }
    if (!allowedActors.includes(actor)) throw new ForbiddenException("Your role can't make that change.");

    const now = new Date();
    const timeZone = await this.timeZone(user);
    if (dto.status === S.CANCELLED) {
      if (!dto.reason?.trim()) throw new BadRequestException("Add a short reason for the cancellation.");
      if (actor === "patient" && existing.startsAt.getTime() - now.getTime() < PATIENT_CANCELLATION_NOTICE_HOURS * 3_600_000) {
        throw new BadRequestException(
          `Online cancellation closes ${PATIENT_CANCELLATION_NOTICE_HOURS} hours before your visit. Please call the practice.`,
        );
      }
    }
    if (dto.status === S.NO_SHOW && existing.startsAt > now) {
      throw new BadRequestException("A visit can only be marked as a no-show after its start time.");
    }
    if (dto.status === S.CHECKED_IN && zonedParts(existing.startsAt, timeZone).date !== zonedParts(now, timeZone).date) {
      throw new BadRequestException("Patients can only be checked in on the day of their appointment.");
    }

    const stamps: Partial<Record<AppointmentStatus, Prisma.AppointmentUpdateInput>> = {
      CONFIRMED: { confirmedAt: now },
      CHECKED_IN: { checkedInAt: now },
      IN_PROGRESS: { startedAt: now },
      COMPLETED: { completedAt: now },
      CANCELLED: { cancelledAt: now, cancellationReason: dto.reason?.trim() },
    };

    const updated = await this.prisma.$transaction(async (transaction) => {
      // Guard against a concurrent change between read and write.
      const changed = await transaction.appointment.updateMany({
        where: { id, organizationId: user.organizationId, status: existing.status },
        data: { status: dto.status, ...(stamps[dto.status] as Prisma.AppointmentUpdateManyMutationInput) },
      });
      if (changed.count !== 1) throw new ConflictException("This appointment was just updated by someone else. Refresh and try again.");
      await recordAudit(transaction, user, "APPOINTMENT_STATUS_CHANGED", "Appointment", id, {
        details: { from: existing.status, to: dto.status },
        ipAddress,
      });
      return transaction.appointment.findUniqueOrThrow({ where: { id }, select: appointmentSelect });
    });

    const when = this.describe(updated.startsAt, timeZone);
    if (dto.status === S.CHECKED_IN && updated.provider.userId) {
      await this.notifications.notifyUser(user.organizationId, updated.provider.userId, {
        type: "PATIENT_CHECKED_IN",
        title: "Patient checked in",
        body: `${updated.patient.firstName} ${updated.patient.lastName} has arrived for ${when}.`,
        link: "/dashboard/doctor",
      });
    }
    if (dto.status === S.CANCELLED) {
      const recipients = [updated.patient.userId, updated.provider.userId].filter(
        (recipient): recipient is string => Boolean(recipient) && recipient !== user.id,
      );
      for (const recipient of recipients) {
        await this.notifications.notifyUser(user.organizationId, recipient, {
          type: "APPOINTMENT_CANCELLED",
          title: "Appointment cancelled",
          body: recipient === updated.patient.userId
            ? `Your visit ${when} with ${updated.provider.fullName} was cancelled.`
            : `${updated.patient.firstName} ${updated.patient.lastName} · ${when} was cancelled.`,
          link: "/dashboard/appointments",
        });
      }
    }
    return this.present(updated, user);
  }

  /* ---------- helpers ---------- */

  private async loadProvider(providerId: string, user: AuthenticatedUser) {
    const provider = await this.prisma.provider.findFirst({
      where: { id: providerId, organizationId: user.organizationId },
      select: {
        id: true,
        fullName: true,
        userId: true,
        availability: true,
        defaultVisitMinutes: true,
        location: true,
        weeklySchedule: true,
        dateOverrides: true,
      },
    });
    if (!provider) throw new NotFoundException("Provider not found.");
    if (provider.availability !== "AVAILABLE") {
      throw new BadRequestException(`${provider.fullName} isn't accepting appointments right now.`);
    }
    return provider;
  }

  private assertTimes(startsAt: Date, endsAt: Date, { allowPast }: { allowPast: boolean }) {
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) throw new BadRequestException("Invalid appointment time.");
    const minutes = (endsAt.getTime() - startsAt.getTime()) / 60_000;
    if (minutes < MIN_MINUTES || minutes > MAX_MINUTES) {
      throw new BadRequestException(`Appointments must be between ${MIN_MINUTES} and ${MAX_MINUTES} minutes long.`);
    }
    if (!allowPast && startsAt.getTime() < Date.now() - 5 * 60_000) {
      throw new BadRequestException("Choose a time in the future.");
    }
  }

  private async assertWithinHours(
    provider: { fullName: string; weeklySchedule: Prisma.JsonValue; dateOverrides: Prisma.JsonValue },
    startsAt: Date,
    endsAt: Date,
    user: AuthenticatedUser,
    override: boolean | undefined,
  ) {
    if (override) return;
    const timeZone = await this.timeZone(user);
    const start = zonedParts(startsAt, timeZone);
    const end = zonedParts(new Date(endsAt.getTime() - 1), timeZone);
    const windows = windowsForDate(
      parseWeeklySchedule(provider.weeklySchedule),
      parseDateOverrides(provider.dateOverrides),
      start.date,
      start.weekday,
    );
    const fits =
      start.date === end.date &&
      windows.some((window) => toMinutes(window.start) <= start.minutes && end.minutes < toMinutes(window.end));
    if (!fits) {
      throw new BadRequestException(
        windows.length
          ? `That time is outside ${provider.fullName}'s working hours (${windows.map((w) => `${w.start}–${w.end}`).join(", ")}).`
          : `${provider.fullName} isn't working on that day.`,
      );
    }
  }

  private async assertNoConflicts(
    transaction: Prisma.TransactionClient,
    user: AuthenticatedUser,
    input: { providerId: string; patientId: string; startsAt: Date; endsAt: Date; excludeId?: string },
  ) {
    const overlap = {
      organizationId: user.organizationId,
      status: { in: ACTIVE_APPOINTMENT_STATUSES },
      startsAt: { lt: input.endsAt },
      endsAt: { gt: input.startsAt },
      ...(input.excludeId ? { id: { not: input.excludeId } } : {}),
    };
    const [providerClash, patientClash] = await Promise.all([
      transaction.appointment.count({ where: { ...overlap, providerId: input.providerId } }),
      transaction.appointment.count({ where: { ...overlap, patientId: input.patientId } }),
    ]);
    if (providerClash) throw new ConflictException("The provider already has an appointment at that time. Choose another slot.");
    if (patientClash) throw new ConflictException("This patient already has an appointment that overlaps that time.");
  }

  /** Serializable isolation so two bookings can't take the same slot concurrently. */
  private async serializable<T>(work: (transaction: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") {
        throw new ConflictException("That time was just booked by someone else. Choose another slot.");
      }
      throw error;
    }
  }

  private async timeZone(user: AuthenticatedUser): Promise<string> {
    const organization = await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { timezone: true } });
    return organization?.timezone ?? "America/New_York";
  }

  private describe(instant: Date, timeZone: string): string {
    return instant.toLocaleString("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  private label(status: AppointmentStatus): string {
    return status.toLowerCase().replaceAll("_", " ");
  }

  /** Strips internal account links from the response and adds what the caller may do next. */
  private present(appointment: AppointmentRecord, user: AuthenticatedUser) {
    const actor = this.actor(user);
    const { patient, provider, ...rest } = appointment;
    const allowedTransitions = Object.entries(TRANSITIONS[appointment.status])
      .filter(([, actors]) => actors?.includes(actor))
      .map(([status]) => status as AppointmentStatus)
      .filter((status) =>
        !(actor === "patient" && status === S.CANCELLED &&
          appointment.startsAt.getTime() - Date.now() < PATIENT_CANCELLATION_NOTICE_HOURS * 3_600_000),
      );
    return {
      ...rest,
      patient: {
        id: patient.id,
        firstName: patient.firstName,
        lastName: patient.lastName,
        dateOfBirth: patient.dateOfBirth,
        ...(actor === "patient" ? {} : { phone: patient.phone, hasPortalAccount: Boolean(patient.userId) }),
      },
      provider: { id: provider.id, fullName: provider.fullName, specialty: provider.specialty },
      allowedTransitions,
      canReschedule: actor !== "patient" && (appointment.status === S.SCHEDULED || appointment.status === S.CONFIRMED),
    };
  }
}
