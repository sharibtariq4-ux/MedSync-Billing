import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { AppointmentStatus, PatientStatus, Prisma, UserRole } from "@prisma/client";
import { randomBytes, randomUUID } from "node:crypto";
import { AuthenticatedUser } from "../auth/auth.types";
import { FormsService } from "../patient-records/forms.service";
import { WaitlistService } from "../patient-records/waitlist.service";
import { recordAudit } from "../common/audit";
import { toMinutes, zonedDayRange, zonedParts } from "../common/zoned-time";
import { NotificationService } from "../notifications/notification.service";
import { moneyFor } from "../common/currency";
import { PrismaService } from "../prisma/prisma.service";
import { ACTIVE_APPOINTMENT_STATUSES } from "../providers/provider.service";
import { parseDateOverrides, parseWeeklySchedule, windowAllows, windowsForDate } from "../providers/schedule";
import { parseAddOns, parseVisitTypeSettings, type AddOn, type VisitTypeKey } from "./visit-types";
import {
  ChangeStatusDto,
  CreateAppointmentDto,
  CreateGroupDto,
  CreateSeriesDto,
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
  code: true,
  consultationSaleId: true,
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
  feeSaleId: true,
  createdAt: true,
  updatedAt: true,
  patient: { select: { id: true, firstName: true, lastName: true, dateOfBirth: true, phone: true, userId: true } },
  provider: { select: { id: true, fullName: true, specialty: true, userId: true } },
  locationId: true,
  roomId: true,
  equipmentIds: true,
  telehealthRoom: true,
  groupSessionId: true,
  seriesId: true,
  addOns: true,
} satisfies Prisma.AppointmentSelect;

type AppointmentRecord = Prisma.AppointmentGetPayload<{ select: typeof appointmentSelect }>;

@Injectable()
export class AppointmentService {
  private readonly logger = new Logger(AppointmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly forms: FormsService,
    private readonly waitlist: WaitlistService,
  ) {}

  /** Patients see their own visits; doctors their own schedule; staff the organization. */
  private scope(user: AuthenticatedUser): Prisma.AppointmentWhereInput {
    const base = { organizationId: user.organizationId };
    if (user.role === UserRole.PATIENT) {
      // Their own visits plus those of family members they manage in the portal.
      return {
        ...base,
        patient: {
          OR: [{ userId: user.id }, { familyMemberships: { some: { portalAccess: true, guardian: { userId: user.id } } } }],
        },
      };
    }
    if (user.role === UserRole.DOCTOR) return { ...base, provider: { userId: user.id } };
    return base;
  }

  /** The patient a portal user books for: themselves, or a family member they manage. */
  private async portalPatientId(user: AuthenticatedUser, requested?: string): Promise<string> {
    const own = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
    if (!own) throw new BadRequestException("Your portal account isn't linked to a patient record yet. Contact the practice to book.");
    if (!requested || requested === own.id) return own.id;
    const link = await this.prisma.familyLink.findFirst({
      where: { organizationId: user.organizationId, guardianId: own.id, patientId: requested, portalAccess: true },
      select: { patientId: true },
    });
    if (!link) throw new ForbiddenException("You can only book for yourself and family members the practice has linked to your account.");
    return link.patientId;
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
      // A period or one patient is already a short list; only a request for everything is limited.
      take: query.limit ?? (query.from || query.to || query.patientId || user.role === UserRole.PATIENT ? undefined : 1000),
    });
    return this.withFees(appointments.map((appointment) => this.present(appointment, user)));
  }

  /** Adds the consultation fee and whether it's been paid. */
  private async withFees<T extends { consultationSaleId: string | null }>(rows: T[]) {
    const ids = rows.flatMap((row) => row.consultationSaleId ?? []);
    const sales = ids.length
      ? await this.prisma.sale.findMany({ where: { id: { in: ids } }, select: { id: true, total: true, paidAmount: true, status: true } })
      : [];
    return rows.map((row) => {
      const sale = sales.find((candidate) => candidate.id === row.consultationSaleId);
      return {
        ...row,
        consultationFee: sale
          ? { saleId: sale.id, total: sale.total.toFixed(2), owed: Prisma.Decimal.max(sale.total.minus(sale.paidAmount), 0).toFixed(2), status: sale.status }
          : null,
      };
    });
  }

  async get(id: string, user: AuthenticatedUser) {
    const appointment = await this.prisma.appointment.findFirst({ where: { id, ...this.scope(user) }, select: appointmentSelect });
    if (!appointment) throw new NotFoundException("Appointment not found.");
    return (await this.withFees([this.present(appointment, user)]))[0];
  }

  async create(dto: CreateAppointmentDto, user: AuthenticatedUser, ipAddress?: string, seriesId?: string) {
    const actor = this.actor(user);
    let patientId = dto.patientId;
    if (actor === "patient") patientId = await this.portalPatientId(user, dto.patientId);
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

    const booking = await this.bookingSettings(user);
    const rule = booking.rules[dto.visitType as VisitTypeKey];
    const addOns = this.pickAddOns(booking.addOns, dto.addOnIds);
    const extra = addOns.reduce((total, addOn) => total + addOn.minutes, 0);
    const startsAt = new Date(dto.startsAt);
    const endsAt = dto.endsAt ? new Date(dto.endsAt) : new Date(startsAt.getTime() + ((rule.minutes ?? provider.defaultVisitMinutes) + extra) * 60_000);
    this.assertTimes(startsAt, endsAt, { allowPast: false });
    const override = Boolean(dto.overrideWorkingHours && actor !== "patient");
    if (actor === "patient") {
      if (!rule.onlineBookable) throw new BadRequestException("This kind of visit is booked by phone. Please call the practice.");
      if (startsAt.getTime() < Date.now() + rule.minNoticeHours * 3_600_000) {
        throw new BadRequestException(`Online bookings need at least ${rule.minNoticeHours} hour${rule.minNoticeHours === 1 ? "" : "s"} notice. Please call the practice.`);
      }
      if (startsAt.getTime() > Date.now() + booking.onlineBookingDays * 86_400_000) {
        throw new BadRequestException(`You can book up to ${booking.onlineBookingDays} days ahead online.`);
      }
    }
    await this.assertWithinHours(provider, startsAt, endsAt, user, override, dto.visitType);
    if (!override) await this.assertDailyLimit(user, provider.id, dto.visitType, rule.maxPerDay, startsAt);

    const resources = actor === "patient" ? { locationId: null, roomId: null, equipmentIds: [] } : await this.resolveResources(dto, user);

    const created = await this.serializable(async (transaction) => {
      await this.assertNoConflicts(transaction, user, { providerId: provider.id, patientId: patient.id, startsAt, endsAt, roomId: resources.roomId, equipmentIds: resources.equipmentIds, bufferMinutes: rule.bufferMinutes, buffers: this.buffers(booking.rules) });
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
          seriesId: seriesId ?? null,
          locationId: resources.locationId,
          roomId: resources.roomId,
          equipmentIds: resources.equipmentIds,
          telehealthRoom: dto.visitType === "TELEHEALTH" ? randomBytes(12).toString("base64url") : null,
          addOns: addOns as unknown as Prisma.InputJsonValue,
        },
        select: appointmentSelect,
      });
      await recordAudit(transaction, user, "APPOINTMENT_CREATED", "Appointment", appointment.id, {
        details: { overrideWorkingHours: Boolean(dto.overrideWorkingHours && actor !== "patient"), bookedVia: actor === "patient" ? "PORTAL" : "STAFF" },
        ipAddress,
      });
      const saleId = await this.raiseConsultationFee(transaction, user, appointment, provider);
      return { ...appointment, consultationSaleId: saleId };
    });
    if (created.consultationSaleId && patient.userId) {
      await this.notifications.notifyUser(user.organizationId, patient.userId, {
        type: "CONSULTATION_FEE",
        title: "Consultation fee due",
        body: "Chat with your doctor opens after the fee is paid and the hospital confirms your appointment.",
        link: "/dashboard/patient/wallet",
      });
    }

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
    // Intake/consent forms set to go out with this kind of visit. Never blocks the booking.
    try {
      await this.forms.autoSendForAppointment(
        { id: created.id, organizationId: user.organizationId, patientId: patient.id, visitType: created.visitType, startsAt: created.startsAt },
        user.id,
      );
    } catch (error) {
      this.logger.warn(`Forms weren't sent for appointment ${created.id}: ${String(error)}`);
    }
    return this.present(created, user);
  }

  /**
   * Books the same visit repeatedly (weekly, every two weeks or monthly). Each one is
   * checked like a single booking; occurrences that conflict are skipped and reported.
   */
  async createSeries(dto: CreateSeriesDto, user: AuthenticatedUser, ipAddress?: string) {
    if (this.actor(user) === "patient") throw new ForbiddenException("Recurring visits are booked by the practice.");
    const seriesId = randomUUID();
    const start = new Date(dto.startsAt);
    const length = dto.endsAt ? new Date(dto.endsAt).getTime() - start.getTime() : null;
    const booked: Array<ReturnType<AppointmentService["present"]>> = [];
    const skipped: Array<{ startsAt: string; reason: string }> = [];
    for (let index = 0; index < dto.occurrences; index += 1) {
      const at = new Date(start);
      if (dto.frequency === "MONTHLY") at.setUTCMonth(at.getUTCMonth() + index);
      else at.setUTCDate(at.getUTCDate() + index * (dto.frequency === "WEEKLY" ? 7 : 14));
      try {
        const appointment = await this.create(
          { ...dto, startsAt: at.toISOString(), endsAt: length !== null ? new Date(at.getTime() + length).toISOString() : undefined },
          user,
          ipAddress,
          seriesId,
        );
        booked.push(appointment);
      } catch (error) {
        skipped.push({ startsAt: at.toISOString(), reason: error instanceof Error ? error.message : "Couldn't be booked." });
      }
    }
    return { seriesId, booked, skipped };
  }

  /** Cancels the remaining visits in a series from this one on. */
  async cancelSeries(id: string, reason: string, user: AuthenticatedUser, ipAddress?: string) {
    const appointment = await this.prisma.appointment.findFirst({ where: { id, ...this.scope(user) }, select: { seriesId: true, startsAt: true } });
    if (!appointment?.seriesId) throw new BadRequestException("This visit isn't part of a series.");
    const upcoming = await this.prisma.appointment.findMany({
      where: { organizationId: user.organizationId, seriesId: appointment.seriesId, startsAt: { gte: appointment.startsAt }, status: { in: [S.SCHEDULED, S.CONFIRMED] } },
      select: { id: true },
      orderBy: { startsAt: "asc" },
    });
    let cancelled = 0;
    for (const visit of upcoming) {
      await this.changeStatus(visit.id, { status: S.CANCELLED, reason, waiveFee: true }, user, ipAddress);
      cancelled += 1;
    }
    return { cancelled };
  }

  /** Reschedule or edit details. Staff for any appointment; doctors for their own. */
  async update(id: string, dto: UpdateAppointmentDto, user: AuthenticatedUser, ipAddress?: string) {
    const actor = this.actor(user);
    if (actor === "patient") {
      // Patients change only the time. The doctor, length and kind of visit stay the same.
      if (!dto.startsAt) throw new BadRequestException("Choose a new time.");
      dto = { startsAt: dto.startsAt };
    }

    const existing = await this.prisma.appointment.findFirst({ where: { id, ...this.scope(user) }, select: appointmentSelect });
    if (!existing) throw new NotFoundException("Appointment not found.");
    if (existing.status !== S.SCHEDULED && existing.status !== S.CONFIRMED) {
      throw new BadRequestException("Only upcoming appointments that haven't started can be changed.");
    }
    if (actor === "patient") await this.assertPatientCanMove(existing, new Date(dto.startsAt!), user);

    const provider = await this.loadProvider(dto.providerId ?? existing.provider.id, user);
    if (actor === "doctor" && provider.userId !== user.id) {
      throw new ForbiddenException("Doctors can only manage appointments on their own schedule.");
    }

    const timeChanged = dto.startsAt !== undefined || dto.endsAt !== undefined || dto.providerId !== undefined;
    const resourcesChanged = dto.roomId !== undefined || dto.equipmentIds !== undefined || dto.locationId !== undefined;
    const resources = resourcesChanged
      ? await this.resolveResources(
          {
            locationId: dto.locationId !== undefined ? dto.locationId : existing.locationId,
            roomId: dto.roomId !== undefined ? dto.roomId : existing.roomId,
            equipmentIds: dto.equipmentIds ?? existing.equipmentIds,
          },
          user,
        )
      : { locationId: existing.locationId, roomId: existing.roomId, equipmentIds: existing.equipmentIds };
    const booking = await this.bookingSettings(user);
    const visitType = dto.visitType ?? existing.visitType;
    const rule = booking.rules[visitType as VisitTypeKey];
    const oldAddOns = parseAddOns(existing.addOns);
    const addOns = dto.addOnIds ? this.pickAddOns(booking.addOns, dto.addOnIds) : oldAddOns;
    const addOnDelta = (addOns.reduce((t, a) => t + a.minutes, 0) - oldAddOns.reduce((t, a) => t + a.minutes, 0)) * 60_000;
    const startsAt = dto.startsAt ? new Date(dto.startsAt) : existing.startsAt;
    const endsAt = dto.endsAt
      ? new Date(dto.endsAt)
      : new Date(startsAt.getTime() + (existing.endsAt.getTime() - existing.startsAt.getTime()) + (dto.addOnIds ? addOnDelta : 0));
    const lengthChanged = endsAt.getTime() - startsAt.getTime() !== existing.endsAt.getTime() - existing.startsAt.getTime();
    const scheduleChanged = timeChanged || lengthChanged || (dto.visitType !== undefined && dto.visitType !== existing.visitType);

    if (scheduleChanged) {
      this.assertTimes(startsAt, endsAt, { allowPast: false });
      await this.assertWithinHours(provider, startsAt, endsAt, user, dto.overrideWorkingHours, visitType);
      if (!dto.overrideWorkingHours) await this.assertDailyLimit(user, provider.id, visitType, rule.maxPerDay, startsAt, id);
    }

    const updated = await this.serializable(async (transaction) => {
      if (scheduleChanged || resourcesChanged) {
        await this.assertNoConflicts(transaction, user, {
          providerId: provider.id,
          patientId: existing.patient.id,
          startsAt,
          endsAt,
          excludeId: id,
          roomId: resources.roomId,
          equipmentIds: resources.equipmentIds,
          bufferMinutes: rule.bufferMinutes,
          buffers: this.buffers(booking.rules),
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
          locationId: resources.locationId,
          roomId: resources.roomId,
          equipmentIds: resources.equipmentIds,
          ...(dto.addOnIds ? { addOns: addOns as unknown as Prisma.InputJsonValue } : {}),
          ...((dto.visitType ?? existing.visitType) === "TELEHEALTH" && !existing.telehealthRoom ? { telehealthRoom: randomBytes(12).toString("base64url") } : {}),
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

    if (timeChanged && actor === "patient") {
      const when = this.describe(updated.startsAt, await this.timeZone(user));
      const notice = {
        type: "APPOINTMENT_RESCHEDULED",
        title: "Patient changed their appointment",
        body: `${updated.patient.firstName} ${updated.patient.lastName} moved to ${when} with ${updated.provider.fullName}. Please confirm it.`,
        link: "/dashboard/appointments",
      };
      await this.notifications.notifyRoles(user.organizationId, [UserRole.RECEPTIONIST, UserRole.ADMIN], notice);
      if (updated.provider.userId) await this.notifications.notifyUser(user.organizationId, updated.provider.userId, notice);
    } else if (timeChanged && updated.patient.userId) {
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
      // An unpaid fee is cancelled with its visit. A paid one is left for staff to decide about a refund.
      if (dto.status === S.CANCELLED && existing.consultationSaleId) {
        await transaction.sale.updateMany({
          where: { id: existing.consultationSaleId, organizationId: user.organizationId, status: "OPEN", paidAmount: 0 },
          data: { status: "VOID", voidedAt: now, voidReason: "Appointment cancelled" },
        });
      }
      return transaction.appointment.findUniqueOrThrow({ where: { id }, select: appointmentSelect });
    });
    if (dto.status === S.CANCELLED && existing.consultationSaleId) {
      const paid = await this.prisma.sale.count({
        where: { id: existing.consultationSaleId, organizationId: user.organizationId, paidAmount: { gt: 0 } },
      });
      if (paid) {
        await this.notifications.notifyRoles(user.organizationId, [UserRole.BILLING_SPECIALIST, UserRole.RECEPTIONIST, UserRole.ADMIN], {
          type: "CONSULTATION_FEE",
          title: "Cancelled visit has a paid fee",
          body: `${existing.code ?? "An appointment"} was cancelled after its consultation fee was paid. Check whether to refund it.`,
          link: `/dashboard/sales/${existing.consultationSaleId}`,
        });
      }
    }

    const when = this.describe(updated.startsAt, timeZone);
    let feeRaised = false;
    // Missed-visit fee: staff marking a no-show, or a late cancellation recorded by staff.
    if (actor === "staff" && !dto.waiveFee && (dto.status === S.NO_SHOW || dto.status === S.CANCELLED)) {
      const late = dto.status === S.CANCELLED && existing.startsAt.getTime() - now.getTime() < PATIENT_CANCELLATION_NOTICE_HOURS * 3_600_000;
      if (dto.status === S.NO_SHOW || late) {
        try {
          feeRaised = await this.raiseMissedVisitFee(user, id, dto.status === S.NO_SHOW ? "NO_SHOW" : "LATE_CANCEL", updated, when, ipAddress);
        } catch (error) {
          this.logger.warn(`Missed-visit fee for appointment ${id} failed: ${String(error)}`);
        }
      }
    }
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
      // Tell the front desk if a waitlisted patient fits the freed slot.
      try {
        await this.waitlist.onSlotFreed({ organizationId: user.organizationId, providerId: updated.provider.id, startsAt: updated.startsAt, visitType: updated.visitType });
      } catch (error) {
        this.logger.warn(`Waitlist check failed for appointment ${id}: ${String(error)}`);
      }
    }
    if (feeRaised) return this.present(await this.prisma.appointment.findUniqueOrThrow({ where: { id }, select: appointmentSelect }), user);
    return this.present(updated, user);
  }

  /**
   * Raises the doctor's consultation fee for this visit as a desk sale, so the patient can
   * pay it online or at the desk with everything else they owe.
   */
  private async raiseConsultationFee(
    tx: Prisma.TransactionClient,
    user: AuthenticatedUser,
    appointment: { id: string; startsAt: Date; patient: { id: string; firstName: string; lastName: string } },
    provider: { fullName: string; consultationFee: Prisma.Decimal | null },
  ) {
    if (!provider.consultationFee?.gt(0)) return null;
    const amount = provider.consultationFee.toDecimalPlaces(2);
    const { organizationId } = user;
    const { saleSequence, timezone } = await tx.organization.update({
      where: { id: organizationId },
      data: { saleSequence: { increment: 1 } },
      select: { saleSequence: true, timezone: true },
    });
    const description = `Consultation fee · ${provider.fullName} · ${this.describe(appointment.startsAt, timezone)}`;
    const sale = await tx.sale.create({
      data: {
        organizationId,
        number: `S-${String(saleSequence).padStart(6, "0")}`,
        patientId: appointment.patient.id,
        customerName: `${appointment.patient.firstName} ${appointment.patient.lastName}`,
        kind: "FEE",
        subtotal: amount,
        total: amount,
        createdById: user.id,
      },
    });
    await tx.saleLine.create({
      data: { organizationId, saleId: sale.id, kind: "FEE", refId: appointment.id, description, quantity: 1, unitPrice: amount, total: amount },
    });
    await tx.appointment.update({ where: { id: appointment.id }, data: { consultationSaleId: sale.id } });
    return sale.id;
  }

  /** The same online rules as booking, plus the usual notice for changing a visit. */
  private async assertPatientCanMove(existing: AppointmentRecord, startsAt: Date, user: AuthenticatedUser) {
    const now = Date.now();
    if (existing.groupSessionId) throw new BadRequestException("To change a class, cancel it and join another one.");
    if (existing.startsAt.getTime() - now < PATIENT_CANCELLATION_NOTICE_HOURS * 3_600_000) {
      throw new BadRequestException(`Online changes close ${PATIENT_CANCELLATION_NOTICE_HOURS} hours before your visit. Please call the practice.`);
    }
    const booking = await this.bookingSettings(user);
    const rule = booking.rules[existing.visitType as VisitTypeKey];
    if (!rule.onlineBookable) throw new BadRequestException("This kind of visit is changed by phone. Please call the practice.");
    if (startsAt.getTime() < now + rule.minNoticeHours * 3_600_000) {
      throw new BadRequestException(`Online bookings need at least ${rule.minNoticeHours} hour${rule.minNoticeHours === 1 ? "" : "s"} notice.`);
    }
    if (startsAt.getTime() > now + booking.onlineBookingDays * 86_400_000) {
      throw new BadRequestException(`You can book up to ${booking.onlineBookingDays} days ahead online.`);
    }
  }

  /**
   * Raises the practice's no-show or late-cancellation fee as a desk sale the patient
   * owes (paid at the desk or from their wallet; void the sale to waive it). Once per visit.
   */
  private async raiseMissedVisitFee(
    user: AuthenticatedUser,
    appointmentId: string,
    kind: "NO_SHOW" | "LATE_CANCEL",
    appointment: { patient: { firstName: string; lastName: string; userId: string | null }; patientId?: string },
    when: string,
    ipAddress?: string,
  ) {
    const organization = await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { noShowFee: true, lateCancelFee: true } });
    const fee = kind === "NO_SHOW" ? organization?.noShowFee : organization?.lateCancelFee;
    if (!fee || new Prisma.Decimal(fee).lte(0)) return false;
    const amount = new Prisma.Decimal(fee).toDecimalPlaces(2);
    const label = kind === "NO_SHOW" ? "No-show fee" : "Late cancellation fee";
    const sale = await this.prisma.$transaction(async (tx) => {
      const row = await tx.appointment.findFirst({ where: { id: appointmentId, organizationId: user.organizationId }, select: { patientId: true, feeSaleId: true } });
      if (!row || row.feeSaleId) return null;
      const sequence = await tx.organization.update({ where: { id: user.organizationId }, data: { saleSequence: { increment: 1 } }, select: { saleSequence: true } });
      const created = await tx.sale.create({
        data: {
          organizationId: user.organizationId,
          number: `S-${String(sequence.saleSequence).padStart(6, "0")}`,
          patientId: row.patientId,
          customerName: `${appointment.patient.firstName} ${appointment.patient.lastName}`,
          kind: "FEE",
          subtotal: amount,
          total: amount,
          notes: `${label} for the visit ${when}.`,
          createdById: user.id,
        },
      });
      await tx.saleLine.create({
        data: { organizationId: user.organizationId, saleId: created.id, kind: "FEE", refId: appointmentId, description: `${label} · ${when}`, quantity: 1, unitPrice: amount, total: amount },
      });
      const claimed = await tx.appointment.updateMany({ where: { id: appointmentId, organizationId: user.organizationId, feeSaleId: null }, data: { feeSaleId: created.id } });
      if (claimed.count !== 1) throw new ConflictException("A fee was just raised for this visit.");
      await recordAudit(tx, user, "MISSED_VISIT_FEE_RAISED", "Appointment", appointmentId, { details: { kind, saleId: created.id, amount: amount.toFixed(2) }, ipAddress });
      return created;
    });
    if (sale && appointment.patient.userId) {
      await this.notifications.notifyUser(user.organizationId, appointment.patient.userId, {
        type: "MISSED_VISIT_FEE",
        title: `${label} of ${await moneyFor(this.prisma, user.organizationId, amount)}`,
        body: `For your visit ${when}, under the practice's cancellation policy. Contact the practice with any questions.`,
        link: "/dashboard/patient/wallet",
      });
    }
    return Boolean(sale);
  }

  /* ---------- Group classes ---------- */

  async listGroups(user: AuthenticatedUser, range: { from?: string; to?: string }) {
    const from = range.from ? new Date(range.from) : new Date(Date.now() - 86_400_000);
    const to = range.to ? new Date(range.to) : new Date(Date.now() + 60 * 86_400_000);
    const actor = this.actor(user);
    const own = actor === "patient" ? await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } }) : null;
    const sessions = await this.prisma.groupSession.findMany({
      where: {
        organizationId: user.organizationId,
        startsAt: { gte: from, lt: to },
        ...(actor === "patient" ? { status: "SCHEDULED", openForPortal: true, startsAt: { gte: new Date(), lt: to } } : {}),
      },
      orderBy: { startsAt: "asc" },
    });
    const ids = sessions.map((session) => session.id);
    const attendees = await this.prisma.appointment.findMany({
      where: { organizationId: user.organizationId, groupSessionId: { in: ids }, status: { notIn: [S.CANCELLED] } },
      select: { id: true, groupSessionId: true, status: true, patientId: true, patient: { select: { id: true, firstName: true, lastName: true } } },
    });
    const providers = await this.prisma.provider.findMany({ where: { id: { in: sessions.map((session) => session.providerId) } }, select: { id: true, fullName: true } });
    return sessions.map(({ telehealthRoom: _room, ...session }) => {
      const list = attendees.filter((row) => row.groupSessionId === session.id);
      return {
        ...session,
        provider: providers.find((provider) => provider.id === session.providerId) ?? null,
        booked: list.length,
        spotsLeft: Math.max(0, session.capacity - list.length),
        ...(actor === "patient"
          ? { myAppointmentId: list.find((row) => row.patientId === own?.id)?.id ?? null }
          : { attendees: list.map((row) => ({ appointmentId: row.id, status: row.status, patient: row.patient })) }),
      };
    });
  }

  async createGroup(dto: CreateGroupDto, user: AuthenticatedUser, ipAddress?: string) {
    if (this.actor(user) === "patient") throw new ForbiddenException("Classes are set up by the practice.");
    const provider = await this.loadProvider(dto.providerId, user);
    if (this.actor(user) === "doctor" && provider.userId !== user.id) throw new ForbiddenException("Doctors can only schedule classes they run.");
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    this.assertTimes(startsAt, endsAt, { allowPast: false });
    await this.assertWithinHours(provider, startsAt, endsAt, user, dto.overrideWorkingHours);
    const resources = await this.resolveResources({ locationId: dto.locationId, roomId: dto.roomId }, user);
    const session = await this.serializable(async (transaction) => {
      const overlap = { organizationId: user.organizationId, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } };
      const busy = await transaction.appointment.count({ where: { ...overlap, status: { in: ACTIVE_APPOINTMENT_STATUSES }, providerId: provider.id } });
      const otherClass = await transaction.groupSession.count({ where: { ...overlap, status: "SCHEDULED", providerId: provider.id } });
      if (busy || otherClass) throw new ConflictException(`${provider.fullName} already has a visit or class at that time.`);
      if (resources.roomId) {
        const roomBusy = await transaction.appointment.count({ where: { ...overlap, status: { in: ACTIVE_APPOINTMENT_STATUSES }, roomId: resources.roomId } });
        const roomClass = await transaction.groupSession.count({ where: { ...overlap, status: "SCHEDULED", roomId: resources.roomId } });
        if (roomBusy || roomClass) throw new ConflictException("That room is already booked at that time.");
      }
      const created = await transaction.groupSession.create({
        data: {
          organizationId: user.organizationId,
          providerId: provider.id,
          title: dto.title.trim(),
          description: dto.description?.trim() || null,
          visitType: dto.visitType,
          startsAt,
          endsAt,
          capacity: dto.capacity,
          locationId: resources.locationId,
          roomId: resources.roomId,
          openForPortal: dto.openForPortal ?? true,
          telehealthRoom: dto.visitType === "TELEHEALTH" ? randomBytes(12).toString("base64url") : null,
          createdById: user.id,
        },
      });
      await recordAudit(transaction, user, "GROUP_SESSION_CREATED", "GroupSession", created.id, { ipAddress });
      return created;
    });
    return session;
  }

  /** Adds a patient to a class (staff choose the patient; patients add themselves). Respects capacity. */
  async joinGroup(sessionId: string, patientId: string | undefined, user: AuthenticatedUser, ipAddress?: string) {
    const actor = this.actor(user);
    let targetId = patientId;
    if (actor === "patient") targetId = await this.portalPatientId(user, patientId);
    if (!targetId) throw new BadRequestException("Choose the patient.");
    const session = await this.prisma.groupSession.findFirst({ where: { id: sessionId, organizationId: user.organizationId } });
    if (!session || session.status !== "SCHEDULED") throw new NotFoundException("Class not found.");
    if (actor === "patient" && !session.openForPortal) throw new NotFoundException("Class not found.");
    if (session.startsAt < new Date()) throw new BadRequestException("This class has already started.");
    const patient = await this.prisma.patient.findFirst({ where: { id: targetId, organizationId: user.organizationId }, select: { id: true, status: true, userId: true } });
    if (!patient || patient.status !== PatientStatus.ACTIVE) throw new NotFoundException("Patient not found.");

    const created = await this.serializable(async (transaction) => {
      const taken = await transaction.appointment.count({ where: { organizationId: user.organizationId, groupSessionId: session.id, status: { not: S.CANCELLED } } });
      if (taken >= session.capacity) throw new ConflictException("This class is full.");
      const already = await transaction.appointment.count({ where: { organizationId: user.organizationId, groupSessionId: session.id, patientId: patient.id, status: { not: S.CANCELLED } } });
      if (already) throw new ConflictException("Already booked into this class.");
      const clash = await transaction.appointment.count({
        where: { organizationId: user.organizationId, patientId: patient.id, status: { in: ACTIVE_APPOINTMENT_STATUSES }, startsAt: { lt: session.endsAt }, endsAt: { gt: session.startsAt } },
      });
      if (clash) throw new ConflictException("The patient already has an appointment at that time.");
      const appointment = await transaction.appointment.create({
        data: {
          organizationId: user.organizationId,
          patientId: patient.id,
          providerId: session.providerId,
          createdById: user.id,
          startsAt: session.startsAt,
          endsAt: session.endsAt,
          visitType: session.visitType,
          reason: session.title,
          locationId: session.locationId,
          roomId: session.roomId,
          telehealthRoom: session.telehealthRoom,
          groupSessionId: session.id,
          bookedVia: actor === "patient" ? "PORTAL" : "STAFF",
        },
        select: appointmentSelect,
      });
      await recordAudit(transaction, user, "GROUP_SESSION_JOINED", "Appointment", appointment.id, { details: { sessionId: session.id }, ipAddress });
      return appointment;
    });
    return this.present(created, user);
  }

  async cancelGroup(sessionId: string, reason: string, user: AuthenticatedUser, ipAddress?: string) {
    if (this.actor(user) === "patient") throw new ForbiddenException("Only the practice can cancel a class.");
    const session = await this.prisma.groupSession.findFirst({ where: { id: sessionId, organizationId: user.organizationId } });
    if (!session) throw new NotFoundException("Class not found.");
    if (session.status === "CANCELLED") throw new BadRequestException("This class is already cancelled.");
    const attendees = await this.prisma.appointment.findMany({
      where: { organizationId: user.organizationId, groupSessionId: sessionId, status: { in: [S.SCHEDULED, S.CONFIRMED] } },
      select: { id: true },
    });
    for (const attendee of attendees) await this.changeStatus(attendee.id, { status: S.CANCELLED, reason }, user, ipAddress);
    await this.prisma.groupSession.update({ where: { id: sessionId }, data: { status: "CANCELLED" } });
    await recordAudit(this.prisma, user, "GROUP_SESSION_CANCELLED", "GroupSession", sessionId, { details: { attendees: attendees.length }, ipAddress });
    return { cancelled: attendees.length };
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
        consultationFee: true,
        user: { select: { status: true } },
      },
    });
    if (!provider) throw new NotFoundException("Provider not found.");
    if (provider.user && provider.user.status !== "ACTIVE") {
      throw new BadRequestException(`${provider.fullName}'s access to this hospital is off.`);
    }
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
    provider: { fullName: string; userId?: string | null; weeklySchedule: Prisma.JsonValue; dateOverrides: Prisma.JsonValue },
    startsAt: Date,
    endsAt: Date,
    user: AuthenticatedUser,
    override: boolean | undefined,
    visitType?: string,
  ) {
    if (override) return;
    if (provider.userId) {
      const leave = await this.prisma.timeOff.findFirst({
        where: { organizationId: user.organizationId, userId: provider.userId, status: "APPROVED", startDate: { lt: endsAt }, endDate: { gt: startsAt } },
        select: { startDate: true, endDate: true },
      });
      if (leave) throw new BadRequestException(`${provider.fullName} is on approved time off then.`);
    }
    const timeZone = await this.timeZone(user);
    const start = zonedParts(startsAt, timeZone);
    const end = zonedParts(new Date(endsAt.getTime() - 1), timeZone);
    const windows = windowsForDate(
      parseWeeklySchedule(provider.weeklySchedule),
      parseDateOverrides(provider.dateOverrides),
      start.date,
      start.weekday,
    );
    const inside = (window: (typeof windows)[number]) => start.date === end.date && toMinutes(window.start) <= start.minutes && end.minutes < toMinutes(window.end);
    const fits = windows.some((window) => inside(window) && windowAllows(window, visitType));
    if (!fits && windows.some(inside)) {
      throw new BadRequestException(`${provider.fullName}'s hours at that time are kept for other kinds of visits.`);
    }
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
    input: {
      providerId: string; patientId: string; startsAt: Date; endsAt: Date; excludeId?: string; roomId?: string | null; equipmentIds?: string[];
      bufferMinutes?: number;
      /** Buffer kept after each kind of visit, so existing visits' buffers are respected too. */
      buffers?: Record<string, number>;
    },
  ) {
    // The provider needs the buffer after this visit, and after the one before it, kept free.
    const providerUntil = new Date(input.endsAt.getTime() + (input.bufferMinutes ?? 0) * 60_000);
    const maxBuffer = Math.max(0, ...Object.values(input.buffers ?? {}));
    const overlap = {
      organizationId: user.organizationId,
      status: { in: ACTIVE_APPOINTMENT_STATUSES },
      startsAt: { lt: input.endsAt },
      endsAt: { gt: input.startsAt },
      ...(input.excludeId ? { id: { not: input.excludeId } } : {}),
    };
    const [providerRows, patientClash, classClash] = await Promise.all([
      transaction.appointment.findMany({
        where: { ...overlap, startsAt: { lt: providerUntil }, endsAt: { gt: new Date(input.startsAt.getTime() - maxBuffer * 60_000) }, providerId: input.providerId },
        select: { endsAt: true, visitType: true },
      }),
      transaction.appointment.count({ where: { ...overlap, patientId: input.patientId } }),
      transaction.groupSession.count({
        where: { organizationId: overlap.organizationId, status: "SCHEDULED", providerId: input.providerId, startsAt: { lt: input.endsAt }, endsAt: { gt: input.startsAt } },
      }),
    ]);
    const providerClash = providerRows.some((row) => row.endsAt.getTime() + (input.buffers?.[row.visitType] ?? 0) * 60_000 > input.startsAt.getTime());
    if (classClash) throw new ConflictException("The provider is running a class at that time.");
    if (providerClash) {
      throw new ConflictException(maxBuffer || input.bufferMinutes ? "The provider already has an appointment at that time, or the buffer kept free around it overlaps. Choose another slot." : "The provider already has an appointment at that time. Choose another slot.");
    }
    if (patientClash) throw new ConflictException("This patient already has an appointment that overlaps that time.");
    if (input.roomId) {
      const roomClash = await transaction.appointment.count({ where: { ...overlap, roomId: input.roomId } });
      if (roomClash) throw new ConflictException("That room is already booked at that time.");
    }
    if (input.equipmentIds?.length) {
      const clash = await transaction.appointment.findFirst({ where: { ...overlap, equipmentIds: { hasSome: input.equipmentIds } }, select: { equipmentIds: true } });
      if (clash) {
        const busy = clash.equipmentIds.filter((value) => input.equipmentIds!.includes(value));
        const names = await transaction.room.findMany({ where: { id: { in: busy } }, select: { name: true } });
        throw new ConflictException(`${names.map((row) => row.name).join(", ") || "That equipment"} is already in use at that time.`);
      }
    }
  }

  /** Checks the location, room and equipment belong to the organization and are active. */
  private async resolveResources(input: { locationId?: string | null; roomId?: string | null; equipmentIds?: string[] }, user: AuthenticatedUser) {
    const locationId = input.locationId || null;
    const roomId = input.roomId || null;
    const equipmentIds = [...new Set(input.equipmentIds ?? [])];
    if (locationId) {
      const location = await this.prisma.location.findFirst({ where: { id: locationId, organizationId: user.organizationId, active: true }, select: { id: true } });
      if (!location) throw new BadRequestException("Choose an active location.");
    }
    const ids = [...(roomId ? [roomId] : []), ...equipmentIds];
    if (ids.length) {
      const found = await this.prisma.room.findMany({ where: { id: { in: ids }, organizationId: user.organizationId, active: true }, select: { id: true, kind: true } });
      const kind = new Map(found.map((row) => [row.id, row.kind]));
      if (roomId && kind.get(roomId) !== "ROOM") throw new BadRequestException("Choose an active room.");
      if (equipmentIds.some((id) => kind.get(id) !== "EQUIPMENT")) throw new BadRequestException("Choose active equipment.");
    }
    return { locationId, roomId, equipmentIds };
  }

  /**
   * The meeting link for a video visit, for the patient, their provider or staff.
   * Available from 30 minutes before until an hour after the visit.
   */
  async videoLink(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const appointment = await this.prisma.appointment.findFirst({
      where: { id, ...this.scope(user) },
      select: { id: true, visitType: true, startsAt: true, endsAt: true, status: true, telehealthRoom: true },
    });
    if (!appointment) throw new NotFoundException("Appointment not found.");
    if (appointment.visitType !== "TELEHEALTH") throw new BadRequestException("This isn't a video visit.");
    if (appointment.status === S.CANCELLED || appointment.status === S.NO_SHOW || appointment.status === S.COMPLETED) {
      throw new BadRequestException("This visit is no longer open.");
    }
    const now = Date.now();
    if (now < appointment.startsAt.getTime() - 30 * 60_000) throw new BadRequestException("The video room opens 30 minutes before the visit.");
    if (now > appointment.endsAt.getTime() + 60 * 60_000) throw new BadRequestException("This video visit has ended.");
    let room = appointment.telehealthRoom;
    if (!room) {
      room = randomBytes(12).toString("base64url");
      await this.prisma.appointment.update({ where: { id }, data: { telehealthRoom: room } });
    }
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { telehealthBaseUrl: true } });
    const base = (org.telehealthBaseUrl?.trim() || "https://meet.jit.si").replace(/\/$/, "");
    await recordAudit(this.prisma, user, "TELEHEALTH_JOINED", "Appointment", id, { ipAddress });
    return {
      url: `${base}/MedSync-${room}`,
      publicServer: base === "https://meet.jit.si",
    };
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

  private async bookingSettings(user: AuthenticatedUser) {
    const organization = await this.prisma.organization.findUniqueOrThrow({
      where: { id: user.organizationId },
      select: { visitTypeSettings: true, appointmentAddOns: true, onlineBookingDays: true },
    });
    return { rules: parseVisitTypeSettings(organization.visitTypeSettings), addOns: parseAddOns(organization.appointmentAddOns), onlineBookingDays: organization.onlineBookingDays };
  }

  private buffers(rules: Record<string, { bufferMinutes: number }>) {
    return Object.fromEntries(Object.entries(rules).map(([type, rule]) => [type, rule.bufferMinutes]));
  }

  private pickAddOns(available: AddOn[], ids: string[] | undefined): AddOn[] {
    if (!ids?.length) return [];
    const picked = [...new Set(ids)].map((id) => available.find((addOn) => addOn.id === id));
    if (picked.some((addOn) => !addOn)) throw new BadRequestException("One of the add-ons is no longer offered.");
    return picked as AddOn[];
  }

  /** The practice's cap on visits of one type per provider per day. */
  private async assertDailyLimit(user: AuthenticatedUser, providerId: string, visitType: string, maxPerDay: number | null, startsAt: Date, excludeId?: string) {
    if (!maxPerDay) return;
    const timeZone = await this.timeZone(user);
    const { date } = zonedParts(startsAt, timeZone);
    const { start, end } = zonedDayRange(date, timeZone);
    const count = await this.prisma.appointment.count({
      where: { organizationId: user.organizationId, providerId, visitType, status: { in: ACTIVE_APPOINTMENT_STATUSES }, startsAt: { gte: start, lt: end }, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (count >= maxPerDay) throw new BadRequestException(`The provider already has the most visits of this kind allowed that day (${maxPerDay}).`);
  }

  /**
   * A patient's attendance: no-shows, cancellations (late = under 24 hours before)
   * and completed visits, for the front desk and clinicians.
   */
  async attendance(patientId: string, user: AuthenticatedUser) {
    if (this.actor(user) === "patient") throw new ForbiddenException("Attendance history is for the practice.");
    const patient = await this.prisma.patient.findFirst({ where: { id: patientId, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Patient not found.");
    const rows = await this.prisma.appointment.findMany({
      where: { organizationId: user.organizationId, patientId, status: { in: [S.NO_SHOW, S.CANCELLED, S.COMPLETED] } },
      select: { status: true, startsAt: true, cancelledAt: true },
      orderBy: { startsAt: "desc" },
    });
    const yearAgo = Date.now() - 365 * 86_400_000;
    const late = (row: (typeof rows)[number]) => row.status === S.CANCELLED && row.cancelledAt !== null && row.startsAt.getTime() - row.cancelledAt.getTime() < PATIENT_CANCELLATION_NOTICE_HOURS * 3_600_000;
    const noShows = rows.filter((row) => row.status === S.NO_SHOW);
    const completed = rows.filter((row) => row.status === S.COMPLETED).length;
    return {
      completed,
      noShows: noShows.length,
      noShowsLastYear: noShows.filter((row) => row.startsAt.getTime() >= yearAgo).length,
      cancellations: rows.filter((row) => row.status === S.CANCELLED).length,
      lateCancellations: rows.filter(late).length,
      lastNoShowAt: noShows[0]?.startsAt ?? null,
      /** Share of finished visits the patient missed. */
      noShowRate: completed + noShows.length ? Math.round((noShows.length / (completed + noShows.length)) * 1000) / 10 : 0,
    };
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
    const { patient, provider, telehealthRoom: _room, addOns, ...rest } = appointment;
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
      canReschedule:
        (appointment.status === S.SCHEDULED || appointment.status === S.CONFIRMED) &&
        (actor !== "patient" ||
          (!appointment.groupSessionId && appointment.startsAt.getTime() - Date.now() >= PATIENT_CANCELLATION_NOTICE_HOURS * 3_600_000)),
      isVideoVisit: appointment.visitType === "TELEHEALTH",
      addOns: parseAddOns(addOns),
    };
  }
}
