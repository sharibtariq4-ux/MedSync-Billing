// API › Front desk › frontdesk · business logic (service) · used by: Receptionist (waiting queue, waitlist, reminders)
// What it does: An important update from a doctor or the front desk, shown in the patient's notifications.
import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";

const SENDERS: UserRole[] = [UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.DOCTOR];

/** An important update from a doctor or the front desk, shown in the patient's notifications. */
@Injectable()
export class PatientUpdateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  async send(patientId: string, input: { title: string; message?: string }, user: AuthenticatedUser, ipAddress?: string) {
    if (!SENDERS.includes(user.role)) throw new ForbiddenException("Only doctors and the front desk send updates to patients.");
    const patient = await this.prisma.patient.findFirst({ where: { id: patientId, organizationId: user.organizationId, mergedIntoId: null }, select: { id: true, userId: true } });
    if (!patient) throw new NotFoundException("Patient not found.");
    if (!patient.userId) {
      return { delivered: false, reason: "This patient has no portal account yet, so they can't get in-app updates. Call them or send them a QR code to sign up." };
    }
    const me = await this.prisma.user.findUnique({ where: { id: user.id }, select: { firstName: true, lastName: true } });
    const sender = [me?.firstName, me?.lastName].filter(Boolean).join(" ") || "Your care team";
    await this.notifications.notifyUser(user.organizationId, patient.userId, {
      type: "PATIENT_UPDATE",
      title: input.title.trim(),
      body: [input.message?.trim(), `From ${user.role === UserRole.DOCTOR ? "Dr. " : ""}${sender}`].filter(Boolean).join("\n\n"),
      link: "/dashboard/patient",
    });
    // The words aren't stored in the audit log (they may be health information), only that it was sent.
    await recordAudit(this.prisma, user, "PATIENT_UPDATE_SENT", "Patient", patient.id, { ipAddress });
    return { delivered: true };
  }
}
