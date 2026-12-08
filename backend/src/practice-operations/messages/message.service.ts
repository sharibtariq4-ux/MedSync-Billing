// API › Practice operations › messages · business logic (service) · used by: Patient and staff (secure messages)
// What it does: Secure messages between patients and the care team: threads, replies and read status.
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { MessageCategory, Prisma, ThreadStatus, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { DocumentCategory, DocumentsService } from "../../clinical-care/patient-records/documents.service";
import { ChatService } from "../chat/chat.service";
import { recordAudit } from "../../platform/common/audit";
import { NotificationService } from "../../platform/notifications/notification.service";
import { pageAfter } from "../../platform/common/paging";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { CreateThreadDto, ListThreadsDto, ReplyDto, UpdateThreadDto } from "./dto/message.dto";

/**
 * Which conversations each staff role works. Clinical questions go to clinicians,
 * billing questions to billing, scheduling and general questions to the front desk.
 * Administrators don't read patient messages (they may hold clinical information).
 */
const STAFF_CATEGORIES: Partial<Record<UserRole, MessageCategory[]>> = {
  RECEPTIONIST: [MessageCategory.APPOINTMENTS, MessageCategory.GENERAL],
  DOCTOR: [MessageCategory.CLINICAL],
  BILLING_SPECIALIST: [MessageCategory.BILLING],
};
const ROLES_FOR_CATEGORY: Record<MessageCategory, UserRole[]> = {
  GENERAL: [UserRole.RECEPTIONIST],
  APPOINTMENTS: [UserRole.RECEPTIONIST],
  CLINICAL: [UserRole.DOCTOR],
  BILLING: [UserRole.BILLING_SPECIALIST],
};

const threadInclude = {
  patient: { select: { id: true, firstName: true, lastName: true } },
  messages: {
    orderBy: { createdAt: "asc" },
    include: { sender: { select: { firstName: true, lastName: true, role: true, jobTitle: true } } },
  },
} satisfies Prisma.MessageThreadInclude;

type ThreadDetail = Prisma.MessageThreadGetPayload<{ include: typeof threadInclude }>;

@Injectable()
export class MessageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly documents: DocumentsService,
    private readonly chats: ChatService,
  ) {}

  /**
   * Patients and doctors can exchange clinical messages only while their appointment chat is
   * open, and nobody can send any while an administrator has their chat turned off.
   */
  private async assertCanSend(user: AuthenticatedUser, category: MessageCategory, patientId: string) {
    await this.chats.assertChatOn(user);
    if (category !== MessageCategory.CLINICAL) return;
    const doctorUserId = user.role === UserRole.DOCTOR ? user.id : undefined;
    if (!(await this.chats.hasOpenVisit(user.organizationId, patientId, doctorUserId))) {
      throw new ForbiddenException(
        "Clinical messages open after the appointment is confirmed and its fee is paid. They lock 24 hours after the visit.",
      );
    }
  }

  private isPatient(user: AuthenticatedUser) {
    return user.role === UserRole.PATIENT;
  }

  private categories(user: AuthenticatedUser): MessageCategory[] {
    const categories = STAFF_CATEGORIES[user.role];
    if (!categories) throw new ForbiddenException("Your role doesn't handle patient messages.");
    return categories;
  }

  private async ownPatientId(user: AuthenticatedUser) {
    const patient = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new BadRequestException("Your portal account isn't linked to a patient record yet. Contact the practice.");
    return patient.id;
  }

  private async scope(user: AuthenticatedUser): Promise<Prisma.MessageThreadWhereInput> {
    if (this.isPatient(user)) return { organizationId: user.organizationId, patientId: await this.ownPatientId(user) };
    return { organizationId: user.organizationId, category: { in: this.categories(user) } };
  }

  async list(query: ListThreadsDto, user: AuthenticatedUser) {
    const threads = await this.prisma.messageThread.findMany({
      where: {
        NOT: { id: query.after },
        ...(await this.scope(user)),
        status: query.status ?? ThreadStatus.OPEN,
        ...(query.patientId && !this.isPatient(user) ? { patientId: query.patientId } : {}),
      },
      include: {
        patient: { select: { id: true, firstName: true, lastName: true } },
        messages: { orderBy: { createdAt: "desc" }, take: 1, select: { body: true, fromPatient: true, createdAt: true } },
      },
      orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
      ...(await pageAfter(this.prisma.messageThread, user.organizationId, query.after)),
    });
    return threads.map((thread) => this.summary(thread, user));
  }

  async unreadCount(user: AuthenticatedUser) {
    const threads = await this.prisma.messageThread.findMany({
      where: { ...(await this.scope(user)), status: ThreadStatus.OPEN },
      select: { lastMessageAt: true, patientReadAt: true, staffReadAt: true, messages: { orderBy: { createdAt: "desc" }, take: 1, select: { fromPatient: true } } },
    });
    return { count: threads.filter((thread) => this.unread(thread, user)).length };
  }

  async get(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const thread = await this.load(id, user);
    // Opening the thread marks it read for this side.
    await this.prisma.messageThread.update({
      where: { id: thread.id },
      data: this.isPatient(user) ? { patientReadAt: new Date() } : { staffReadAt: new Date() },
    });
    if (!this.isPatient(user)) await recordAudit(this.prisma, user, "MESSAGE_THREAD_VIEWED", "MessageThread", thread.id, { ipAddress });
    const attachments = await this.documents.forMessages(user.organizationId, thread.messages.map((message) => message.id));
    return this.present(thread, attachments);
  }

  /** Sends a reply carrying one file (PDF or photo), filed on the patient's record. */
  async sendAttachment(
    id: string,
    file: { buffer: Buffer; originalname: string; size: number } | undefined,
    body: string | undefined,
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    const thread = await this.load(id, user);
    if (thread.status === ThreadStatus.CLOSED) {
      throw new BadRequestException(this.isPatient(user) ? "This conversation is closed. Start a new message." : "Reopen the conversation to reply.");
    }
    await this.assertCanSend(user, thread.category, thread.patientId);
    this.documents.checkFile(file);
    const text = body?.trim().slice(0, 5000) || `Sent a file: ${file!.originalname.slice(0, 120)}`;
    const fromPatient = this.isPatient(user);
    const category: DocumentCategory = fromPatient
      ? "OTHER"
      : thread.category === MessageCategory.CLINICAL && user.permissions.includes(Permission.ClinicalWrite)
        ? "CLINICAL"
        : thread.category === MessageCategory.BILLING
          ? "BILLING"
          : "OTHER";
    const now = new Date();
    const message = await this.prisma.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: { organizationId: user.organizationId, threadId: thread.id, senderId: user.id, fromPatient, body: text },
      });
      await tx.messageThread.update({
        where: { id: thread.id },
        data: { lastMessageAt: now, ...(fromPatient ? { patientReadAt: now } : { staffReadAt: now }) },
      });
      await recordAudit(tx, user, "MESSAGE_SENT", "MessageThread", thread.id, { details: { attachment: true }, ipAddress });
      return created;
    });
    try {
      await this.documents.attachToMessage(thread.patientId, message.id, file!, category, fromPatient, user, ipAddress);
    } catch (error) {
      // Don't leave a message that claims a file it doesn't have.
      await this.prisma.message.delete({ where: { id: message.id } }).catch(() => undefined);
      throw error;
    }
    await this.notifyOtherSide(thread.id, user, false);
    return this.get(thread.id, user);
  }

  async attachment(id: string, documentId: string, user: AuthenticatedUser, ipAddress?: string) {
    const thread = await this.load(id, user);
    return this.documents.readAttachment(user.organizationId, thread.messages.map((message) => message.id), documentId, user, ipAddress);
  }

  async create(dto: CreateThreadDto, user: AuthenticatedUser, ipAddress?: string) {
    let patientId: string;
    let category: MessageCategory = dto.category;
    if (this.isPatient(user)) {
      patientId = await this.ownPatientId(user);
    } else {
      const allowed = this.categories(user);
      if (!dto.patientId) throw new BadRequestException("Choose the patient to message.");
      if (!allowed.includes(category)) category = allowed[0];
      const patient = await this.prisma.patient.findFirst({ where: { id: dto.patientId, organizationId: user.organizationId }, select: { id: true, userId: true } });
      if (!patient) throw new NotFoundException("Patient not found.");
      if (!patient.userId) throw new BadRequestException("This patient doesn't use the portal yet. Invite them first, or contact them by phone.");
      patientId = patient.id;
    }
    await this.assertCanSend(user, category, patientId);

    const now = new Date();
    const thread = await this.prisma.$transaction(async (tx) => {
      const created = await tx.messageThread.create({
        data: {
          organizationId: user.organizationId,
          patientId,
          subject: dto.subject.trim(),
          category,
          startedById: user.id,
          lastMessageAt: now,
          ...(this.isPatient(user) ? { patientReadAt: now } : { staffReadAt: now }),
          // organizationId comes from the thread through the composite relation.
          messages: { create: { senderId: user.id, fromPatient: this.isPatient(user), body: dto.body.trim() } },
        },
      });
      await recordAudit(tx, user, "MESSAGE_THREAD_STARTED", "MessageThread", created.id, { details: { category }, ipAddress });
      return created;
    });
    await this.notifyOtherSide(thread.id, user, true);
    return this.get(thread.id, user);
  }

  async reply(id: string, dto: ReplyDto, user: AuthenticatedUser, ipAddress?: string) {
    const thread = await this.load(id, user);
    if (thread.status === ThreadStatus.CLOSED) {
      throw new BadRequestException(this.isPatient(user) ? "This conversation is closed. Start a new message." : "Reopen the conversation to reply.");
    }
    await this.assertCanSend(user, thread.category, thread.patientId);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.message.create({
        data: { organizationId: user.organizationId, threadId: thread.id, senderId: user.id, fromPatient: this.isPatient(user), body: dto.body.trim() },
      });
      await tx.messageThread.update({
        where: { id: thread.id },
        data: { lastMessageAt: now, ...(this.isPatient(user) ? { patientReadAt: now } : { staffReadAt: now }) },
      });
      await recordAudit(tx, user, "MESSAGE_SENT", "MessageThread", thread.id, { ipAddress });
    });
    await this.notifyOtherSide(thread.id, user, false);
    return this.get(thread.id, user);
  }

  /** Staff: close, reopen, or route the conversation to another team. */
  async update(id: string, dto: UpdateThreadDto, user: AuthenticatedUser, ipAddress?: string) {
    if (this.isPatient(user)) throw new ForbiddenException("Only the care team can change a conversation.");
    const thread = await this.load(id, user);
    await this.prisma.messageThread.update({ where: { id: thread.id }, data: { status: dto.status, category: dto.category } });
    await recordAudit(this.prisma, user, "MESSAGE_THREAD_UPDATED", "MessageThread", thread.id, {
      details: { status: dto.status, category: dto.category },
      ipAddress,
    });
    if (dto.category && dto.category !== thread.category) {
      await this.notifications.notifyRoles(user.organizationId, ROLES_FOR_CATEGORY[dto.category], {
        type: "PATIENT_MESSAGE",
        title: "Patient message routed to your team",
        body: `"${thread.subject}" from ${thread.patient.firstName} ${thread.patient.lastName}.`,
        link: `/dashboard/messages/${thread.id}`,
      });
      // The thread may now be outside this user's categories.
      return { id: thread.id, movedTo: dto.category };
    }
    return this.get(thread.id, user);
  }

  /* ---------- Helpers ---------- */

  private async load(id: string, user: AuthenticatedUser): Promise<ThreadDetail> {
    const thread = await this.prisma.messageThread.findFirst({ where: { id, ...(await this.scope(user)) }, include: threadInclude });
    if (!thread) throw new NotFoundException("Conversation not found.");
    return thread;
  }

  /** Notifications carry no message text: it may be clinical, and notifications are less protected. */
  private async notifyOtherSide(threadId: string, user: AuthenticatedUser, started: boolean) {
    const thread = await this.prisma.messageThread.findFirst({
      where: { id: threadId, organizationId: user.organizationId },
      select: { id: true, category: true, patient: { select: { userId: true, firstName: true, lastName: true } } },
    });
    if (!thread) return;
    if (this.isPatient(user)) {
      await this.notifications.notifyRoles(user.organizationId, ROLES_FOR_CATEGORY[thread.category], {
        type: "PATIENT_MESSAGE",
        title: started ? "New patient message" : "Patient replied",
        body: `${thread.patient.firstName} ${thread.patient.lastName} sent a secure message.`,
        link: `/dashboard/messages/${thread.id}`,
      });
    } else if (thread.patient.userId) {
      await this.notifications.notifyUser(user.organizationId, thread.patient.userId, {
        type: "CARE_TEAM_MESSAGE",
        title: "New message from your care team",
        body: "Open Messages in the patient portal to read it.",
        link: `/dashboard/messages/${thread.id}`,
      });
    }
  }

  private unread(
    thread: { lastMessageAt: Date; patientReadAt: Date | null; staffReadAt: Date | null; messages: Array<{ fromPatient: boolean }> },
    user: AuthenticatedUser,
  ) {
    const last = thread.messages[0];
    if (!last) return false;
    if (this.isPatient(user)) return !last.fromPatient && (!thread.patientReadAt || thread.patientReadAt < thread.lastMessageAt);
    return last.fromPatient && (!thread.staffReadAt || thread.staffReadAt < thread.lastMessageAt);
  }

  private summary(
    thread: Prisma.MessageThreadGetPayload<{
      include: { patient: { select: { id: true; firstName: true; lastName: true } }; messages: { select: { body: true; fromPatient: true; createdAt: true } } };
    }>,
    user: AuthenticatedUser,
  ) {
    const last = thread.messages[0];
    return {
      id: thread.id,
      subject: thread.subject,
      category: thread.category,
      status: thread.status,
      lastMessageAt: thread.lastMessageAt,
      patient: thread.patient,
      preview: last ? last.body.slice(0, 140) : "",
      lastFromPatient: last?.fromPatient ?? false,
      unread: this.unread(thread, user),
    };
  }

  private present(thread: ThreadDetail, attachments: Array<{ id: string; messageId: string | null; fileName: string; mimeType: string; sizeBytes: number }> = []) {
    return {
      id: thread.id,
      subject: thread.subject,
      category: thread.category,
      status: thread.status,
      createdAt: thread.createdAt,
      lastMessageAt: thread.lastMessageAt,
      patient: thread.patient,
      messages: thread.messages.map((message) => ({
        id: message.id,
        body: message.body,
        fromPatient: message.fromPatient,
        createdAt: message.createdAt,
        attachments: attachments
          .filter((attachment) => attachment.messageId === message.id)
          .map(({ id, fileName, mimeType, sizeBytes }) => ({ id, fileName, mimeType, sizeBytes })),
        sender: message.fromPatient
          ? `${thread.patient.firstName} ${thread.patient.lastName}`
          : [message.sender.firstName, message.sender.lastName].filter(Boolean).join(" ") + (message.sender.jobTitle ? ` · ${message.sender.jobTitle}` : ""),
      })),
    };
  }
}
