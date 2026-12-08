// API › Clinical care › patient-records · business logic (service) · used by: Receptionist, Doctor and Patient
// What it does: Patients waiting for an earlier or specific appointment.
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";

export const WAITLIST_STATUSES = ["WAITING", "OFFERED", "BOOKED", "REMOVED"] as const;
export type WaitlistStatus = (typeof WAITLIST_STATUSES)[number];

export type WaitlistInput = {
  patientId?: string;
  providerId?: string | null;
  visitType?: string | null;
  earliestDate?: string | null;
  latestDate?: string | null;
  preferredTimes?: string | null;
  notes?: string | null;
};

const day = (value: string | null | undefined, end = false) =>
  value ? new Date(`${value}T${end ? "23:59:59" : "00:00:00"}Z`) : value === null ? null : undefined;

/**
 * Patients waiting for an earlier or specific appointment. When a visit is cancelled
 * the front desk is told who fits the freed slot, and can offer it to them.
 */
@Injectable()
export class WaitlistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  async list(user: AuthenticatedUser, status?: string) {
    this.frontDesk(user);
    const entries = await this.prisma.waitlistEntry.findMany({
      where: { organizationId: user.organizationId, ...(status ? { status } : { status: { in: ["WAITING", "OFFERED"] } }) },
      include: { patient: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } } },
      orderBy: { createdAt: "asc" },
    });
    const providerIds = [...new Set(entries.map((entry) => entry.providerId).filter((id): id is string => Boolean(id)))];
    const providers = await this.prisma.provider.findMany({ where: { id: { in: providerIds }, organizationId: user.organizationId }, select: { id: true, fullName: true } });
    const name = new Map(providers.map((provider) => [provider.id, provider.fullName]));
    return entries.map((entry) => ({ ...entry, providerName: entry.providerId ? name.get(entry.providerId) ?? null : null, waitingDays: Math.floor((Date.now() - entry.createdAt.getTime()) / 86_400_000) }));
  }

  /** Staff (the front desk) add a patient to the waitlist. Patients can't add themselves. */
  async create(input: WaitlistInput, user: AuthenticatedUser, ipAddress?: string) {
    this.frontDesk(user);
    const patientId = input.patientId;
    if (!patientId) throw new BadRequestException("Choose the patient.");
    const patient = await this.prisma.patient.findFirst({ where: { id: patientId, organizationId: user.organizationId }, select: { id: true, userId: true } });
    if (!patient) throw new NotFoundException("Patient not found.");
    if (input.providerId) {
      const provider = await this.prisma.provider.findFirst({ where: { id: input.providerId, organizationId: user.organizationId }, select: { id: true } });
      if (!provider) throw new BadRequestException("Provider not found.");
    }
    if (input.earliestDate && input.latestDate && input.earliestDate > input.latestDate) throw new BadRequestException("The latest date is before the earliest date.");
    const open = await this.prisma.waitlistEntry.count({ where: { organizationId: user.organizationId, patientId, status: { in: ["WAITING", "OFFERED"] } } });
    if (open >= 3) throw new BadRequestException("This patient is already on the waitlist three times.");

    const entry = await this.prisma.$transaction(async (tx) => {
      const created = await tx.waitlistEntry.create({
        data: {
          organizationId: user.organizationId,
          patientId,
          providerId: input.providerId || null,
          visitType: input.visitType || null,
          earliestDate: day(input.earliestDate) ?? null,
          latestDate: day(input.latestDate, true) ?? null,
          preferredTimes: input.preferredTimes?.trim().slice(0, 200) || null,
          notes: input.notes?.trim().slice(0, 1000) || null,
          createdById: user.id,
        },
      });
      await recordAudit(tx, user, "WAITLIST_ADDED", "WaitlistEntry", created.id, { details: { patientId }, ipAddress });
      return created;
    });
    if (patient.userId) {
      await this.notifications.notifyUser(user.organizationId, patient.userId, {
        type: "WAITLIST_JOINED",
        title: "You were added to the waitlist",
        body: "The front desk will contact you if an earlier time opens up.",
        link: "/dashboard/patient/waitlist",
      });
    }
    return entry;
  }

  async update(id: string, input: WaitlistInput & { status?: WaitlistStatus; offeredSlot?: string | null }, user: AuthenticatedUser, ipAddress?: string) {
    this.frontDesk(user);
    const entry = await this.prisma.waitlistEntry.findFirst({
      where: { id, organizationId: user.organizationId },
      include: { patient: { select: { userId: true } } },
    });
    if (!entry) throw new NotFoundException("Waitlist entry not found.");
    if (input.status && !WAITLIST_STATUSES.includes(input.status)) throw new BadRequestException("Unknown status.");
    const offering = input.status === "OFFERED";
    const slot = input.offeredSlot ? new Date(input.offeredSlot) : null;
    if (offering && (!slot || Number.isNaN(slot.getTime()))) throw new BadRequestException("Choose the date and time you're offering.");

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.waitlistEntry.update({
        where: { id },
        data: {
          status: input.status,
          providerId: input.providerId === undefined ? undefined : input.providerId || null,
          visitType: input.visitType === undefined ? undefined : input.visitType || null,
          earliestDate: day(input.earliestDate),
          latestDate: day(input.latestDate, true),
          preferredTimes: input.preferredTimes === undefined ? undefined : input.preferredTimes?.trim().slice(0, 200) || null,
          notes: input.notes === undefined ? undefined : input.notes?.trim().slice(0, 1000) || null,
          ...(offering ? { offeredAt: new Date(), offeredSlot: slot } : {}),
        },
      });
      await recordAudit(tx, user, "WAITLIST_UPDATED", "WaitlistEntry", id, { details: { status: input.status }, ipAddress });
      return result;
    });
    if (offering && entry.patient.userId) {
      await this.notifications.notifyUser(user.organizationId, entry.patient.userId, {
        type: "WAITLIST_OFFER",
        title: "An earlier appointment is available",
        body: `${slot!.toISOString().slice(0, 16).replace("T", " ")} UTC. Call the practice or reply in Messages to take it.`,
        link: "/dashboard/appointments",
      });
    }
    return updated;
  }

  /**
   * A booked slot was freed (cancellation): tell the front desk which waiting patients
   * fit it. Nothing is booked automatically; staff offer the slot.
   */
  async onSlotFreed(appointment: { organizationId: string; providerId: string; startsAt: Date; visitType: string }) {
    const matches = await this.prisma.waitlistEntry.findMany({
      where: {
        organizationId: appointment.organizationId,
        status: "WAITING",
        AND: [
          { OR: [{ providerId: null }, { providerId: appointment.providerId }] },
          { OR: [{ visitType: null }, { visitType: appointment.visitType }] },
          { OR: [{ earliestDate: null }, { earliestDate: { lte: appointment.startsAt } }] },
          { OR: [{ latestDate: null }, { latestDate: { gte: appointment.startsAt } }] },
        ],
      },
      include: { patient: { select: { firstName: true, lastName: true } } },
      orderBy: { createdAt: "asc" },
      take: 5,
    });
    if (!matches.length || appointment.startsAt < new Date()) return 0;
    const names = matches.map((entry) => `${entry.patient.firstName} ${entry.patient.lastName}`).join(", ");
    await this.notifications.notifyRoles(appointment.organizationId, [UserRole.RECEPTIONIST], {
      type: "WAITLIST_MATCH",
      title: `A cancelled slot fits ${matches.length} waitlisted patient${matches.length === 1 ? "" : "s"}`,
      body: `${appointment.startsAt.toISOString().slice(0, 16).replace("T", " ")} UTC · ${names}`,
      link: "/dashboard/waitlist",
    });
    return matches.length;
  }

  /* ---------- Patient portal ---------- */
  // Patients only see and withdraw their own entries. The front desk adds them (create above).

  async mine(user: AuthenticatedUser) {
    const patient = await this.ownPatient(user);
    return this.prisma.waitlistEntry.findMany({
      where: { organizationId: user.organizationId, patientId: patient.id, status: { in: ["WAITING", "OFFERED"] } },
      orderBy: { createdAt: "desc" },
    });
  }

  async leave(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const patient = await this.ownPatient(user);
    const entry = await this.prisma.waitlistEntry.findFirst({ where: { id, organizationId: user.organizationId, patientId: patient.id }, select: { id: true } });
    if (!entry) throw new NotFoundException("Waitlist entry not found.");
    await this.prisma.waitlistEntry.update({ where: { id }, data: { status: "REMOVED" } });
    await recordAudit(this.prisma, user, "WAITLIST_LEFT", "WaitlistEntry", id, { ipAddress });
    return { removed: true };
  }

  /** The staff waitlist is run by the front desk only. */
  private frontDesk(user: AuthenticatedUser) {
    if (user.role !== UserRole.RECEPTIONIST) throw new ForbiddenException("The waitlist is managed by the front desk.");
  }

  private async ownPatient(user: AuthenticatedUser) {
    if (user.role !== UserRole.PATIENT) throw new ForbiddenException("This view is for patients.");
    const patient = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Your portal account isn't linked to a patient record yet. Contact the practice.");
    return patient;
  }
}
