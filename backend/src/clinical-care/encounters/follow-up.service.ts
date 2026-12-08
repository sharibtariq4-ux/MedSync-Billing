// API › Clinical care › encounters · business logic (service) · used by: Doctor and Biller
// What it does: Return visits a clinician asks for.
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { AppointmentStatus, FollowUpStatus, PatientStatus, Prisma, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { zonedParts } from "../../platform/common/zoned-time";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { CreateFollowUpDto, ListFollowUpsDto, UpdateFollowUpDto } from "./dto/encounter.dto";

const followUpSelect = {
  id: true,
  dueDate: true,
  reason: true,
  status: true,
  closedAt: true,
  createdAt: true,
  encounterId: true,
  patient: { select: { id: true, firstName: true, lastName: true, phone: true } },
  provider: { select: { id: true, fullName: true, userId: true } },
  appointment: { select: { id: true, startsAt: true, status: true } },
  createdBy: { select: { firstName: true, lastName: true } },
} satisfies Prisma.FollowUpSelect;

type FollowUpRecord = Prisma.FollowUpGetPayload<{ select: typeof followUpSelect }>;

/**
 * Return visits a clinician asks for. Doctors see and manage their own; the front
 * desk (appointments.write) sees the organization's and links the booked visit.
 */
@Injectable()
export class FollowUpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  private scope(user: AuthenticatedUser): Prisma.FollowUpWhereInput {
    const base = { organizationId: user.organizationId };
    return user.role === UserRole.DOCTOR ? { ...base, provider: { userId: user.id } } : base;
  }

  async list(query: ListFollowUpsDto, user: AuthenticatedUser) {
    const [rows, timeZone] = await Promise.all([
      this.prisma.followUp.findMany({
        where: {
          ...this.scope(user),
          status: { in: query.status?.length ? query.status : [FollowUpStatus.OPEN] },
          ...(query.patientId ? { patientId: query.patientId } : {}),
        },
        select: followUpSelect,
        orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
        take: query.limit,
      }),
      this.timeZone(user),
    ]);
    const today = zonedParts(new Date(), timeZone).date;
    return rows.map((row) => this.present(row, today));
  }

  async create(dto: CreateFollowUpDto, user: AuthenticatedUser, ipAddress?: string) {
    const isDoctor = user.role === UserRole.DOCTOR;
    let patientId = dto.patientId;
    let providerId = dto.providerId;

    if (dto.encounterId) {
      const encounter = await this.prisma.encounter.findFirst({
        where: { id: dto.encounterId, organizationId: user.organizationId },
        select: { id: true, patientId: true, providerId: true, provider: { select: { userId: true } } },
      });
      if (!encounter) throw new NotFoundException("Encounter not found.");
      if (isDoctor && encounter.provider.userId !== user.id) {
        throw new ForbiddenException("You can only request follow-ups for your own encounters.");
      }
      patientId = encounter.patientId;
      providerId = encounter.providerId;
    }
    if (isDoctor && !providerId) {
      const own = await this.prisma.provider.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
      if (!own) throw new ForbiddenException("Your account isn't linked to a provider record.");
      providerId = own.id;
    }
    if (!patientId || !providerId) throw new BadRequestException("Choose the patient and the provider for the follow-up.");

    const [patient, provider, timeZone] = await Promise.all([
      this.prisma.patient.findFirst({ where: { id: patientId, organizationId: user.organizationId }, select: { id: true, status: true } }),
      this.prisma.provider.findFirst({ where: { id: providerId, organizationId: user.organizationId }, select: { id: true, userId: true, fullName: true } }),
      this.timeZone(user),
    ]);
    if (!patient) throw new NotFoundException("Patient not found.");
    if (patient.status !== PatientStatus.ACTIVE) throw new BadRequestException("This patient's record isn't active.");
    if (!provider) throw new NotFoundException("Provider not found.");
    if (isDoctor && provider.userId !== user.id) throw new ForbiddenException("Doctors request follow-ups on their own schedule.");
    if (dto.dueDate < zonedParts(new Date(), timeZone).date) throw new BadRequestException("The due date can't be in the past.");

    const created = await this.prisma.followUp.create({
      data: {
        organizationId: user.organizationId,
        patientId: patient.id,
        providerId: provider.id,
        encounterId: dto.encounterId ?? null,
        dueDate: new Date(`${dto.dueDate}T00:00:00Z`),
        reason: dto.reason.trim(),
        createdById: user.id,
      },
      select: followUpSelect,
    });
    await recordAudit(this.prisma, user, "FOLLOW_UP_CREATED", "FollowUp", created.id, { details: { fromEncounter: Boolean(dto.encounterId) }, ipAddress });
    await this.notifications.notifyRoles(user.organizationId, [UserRole.RECEPTIONIST], {
      type: "FOLLOW_UP_REQUESTED",
      title: "Follow-up visit to book",
      body: `${provider.fullName} · due ${dto.dueDate}.`,
      link: "/dashboard/follow-ups",
    });
    return this.present(created, zonedParts(new Date(), timeZone).date);
  }

  async update(id: string, dto: UpdateFollowUpDto, user: AuthenticatedUser, ipAddress?: string) {
    const existing = await this.prisma.followUp.findFirst({ where: { id, ...this.scope(user) }, select: followUpSelect });
    if (!existing) throw new NotFoundException("Follow-up not found.");

    let appointmentId: string | null = null;
    if (dto.status === FollowUpStatus.SCHEDULED) {
      if (!dto.appointmentId) throw new BadRequestException("Choose the appointment that was booked for this follow-up.");
      const appointment = await this.prisma.appointment.findFirst({
        where: { id: dto.appointmentId, organizationId: user.organizationId, patientId: existing.patient.id },
        select: { id: true, status: true },
      });
      if (!appointment) throw new BadRequestException("That appointment isn't for this patient.");
      const bookable: AppointmentStatus[] = [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED];
      if (!bookable.includes(appointment.status)) throw new BadRequestException("Link an upcoming appointment.");
      appointmentId = appointment.id;
    }

    const closing = dto.status === FollowUpStatus.COMPLETED || dto.status === FollowUpStatus.CANCELLED;
    const updated = await this.prisma.followUp.update({
      where: { id: existing.id },
      data: {
        status: dto.status,
        appointmentId: dto.status === FollowUpStatus.OPEN ? null : (appointmentId ?? existing.appointment?.id ?? null),
        closedAt: closing ? new Date() : null,
      },
      select: followUpSelect,
    });
    await recordAudit(this.prisma, user, "FOLLOW_UP_UPDATED", "FollowUp", existing.id, {
      details: { from: existing.status, to: dto.status },
      ipAddress,
    });
    return this.present(updated, zonedParts(new Date(), await this.timeZone(user)).date);
  }

  private async timeZone(user: AuthenticatedUser) {
    const organization = await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { timezone: true } });
    return organization?.timezone ?? "America/New_York";
  }

  private present(row: FollowUpRecord, today: string) {
    const dueDate = row.dueDate.toISOString().slice(0, 10);
    return {
      id: row.id,
      dueDate,
      reason: row.reason,
      status: row.status,
      overdue: row.status === FollowUpStatus.OPEN && dueDate < today,
      closedAt: row.closedAt,
      createdAt: row.createdAt,
      encounterId: row.encounterId,
      patient: row.patient,
      provider: { id: row.provider.id, fullName: row.provider.fullName },
      appointment: row.appointment,
      requestedBy: [row.createdBy.firstName, row.createdBy.lastName].filter(Boolean).join(" "),
    };
  }
}
