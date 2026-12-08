// API › Practice operations › chat · business logic (service) · used by: all portals (team chat)
// What it does: Chats between two people inside one hospital.
import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { canTalk, pairKey, peopleLock, rolesFor, visitLock } from "./chat-rules";

type Client = Prisma.TransactionClient | PrismaService;

const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Admin",
  DOCTOR: "Doctor",
  PATIENT: "Patient",
  RECEPTIONIST: "Receptionist",
  BILLING_SPECIALIST: "Biller",
};

const MESSAGE_PAGE = 200;

const personSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  role: true,
  memberCode: true,
  status: true,
  chatEnabled: true,
  providerProfile: { select: { fullName: true } },
} satisfies Prisma.UserSelect;
type Person = Prisma.UserGetPayload<{ select: typeof personSelect }>;

const visitSelect = {
  id: true,
  code: true,
  status: true,
  startsAt: true,
  endsAt: true,
  completedAt: true,
  consultationSaleId: true,
  organizationId: true,
  patient: { select: { user: { select: personSelect } } },
  provider: { select: { user: { select: personSelect } } },
} satisfies Prisma.AppointmentSelect;
type Visit = Prisma.AppointmentGetPayload<{ select: typeof visitSelect }>;

export const roomInclude = {
  organization: { select: { name: true } },
  appointment: { select: visitSelect },
  members: { select: { userId: true, readAt: true, user: { select: personSelect } } },
  messages: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { body: true, senderId: true, createdAt: true } },
} satisfies Prisma.ChatRoomInclude;
export type Room = Prisma.ChatRoomGetPayload<{ include: typeof roomInclude }>;

/** "Dr. Ali - Doctor - DOC-2001 - Shifa Hospital" */
export function describePerson(person: Person, hospital: string) {
  const name =
    person.providerProfile?.fullName ?? ([person.firstName, person.lastName].filter(Boolean).join(" ") || "Name not set");
  return {
    id: person.id,
    name,
    role: person.role,
    roleLabel: ROLE_LABELS[person.role],
    memberCode: person.memberCode,
    hospital,
    label: [name, ROLE_LABELS[person.role], person.memberCode ?? "No ID", hospital].join(" - "),
  };
}

/**
 * Chats between two people inside one hospital. Everyone is identified by their profile in
 * that hospital, so a doctor's chats in two hospitals are always separate.
 *
 * For an appointment chat, the two people come from the appointment itself. If the visit
 * moves to another doctor, the first doctor loses the chat straight away.
 */
@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  /* ---------- Lists ---------- */

  async list(user: AuthenticatedUser) {
    const rooms = await this.prisma.chatRoom.findMany({
      where: { organizationId: user.organizationId, ...this.mine(user) },
      include: roomInclude,
      orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }, { id: "desc" }],
    });
    const locks = await this.locks(rooms);
    return rooms.map((room) => this.summary(room, user, locks.get(room.id) ?? null));
  }

  async unreadCount(user: AuthenticatedUser) {
    const rooms = await this.prisma.chatRoom.findMany({
      where: { organizationId: user.organizationId, lastMessageAt: { not: null }, ...this.mine(user) },
      select: {
        members: { where: { userId: user.id }, select: { readAt: true } },
        messages: { where: { senderId: { not: user.id } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { createdAt: true } },
      },
    });
    return {
      count: rooms.filter(({ members, messages }) => messages[0] && (!members[0]?.readAt || members[0].readAt < messages[0].createdAt)).length,
    };
  }

  /** People this person can start a conversation with, and their appointments that have a chat. */
  async contacts(user: AuthenticatedUser, q?: string) {
    const term = q?.trim();
    const hospital = await this.hospitalName(user.organizationId);
    const roles = rolesFor(user.role);
    // Patients see staff; staff search for patients rather than listing every one.
    const listed = term ? roles : roles.filter((role) => role !== UserRole.PATIENT);
    const people = await this.prisma.user.findMany({
      where: {
        organizationId: user.organizationId,
        id: { not: user.id },
        role: { in: listed },
        status: UserStatus.ACTIVE,
        chatEnabled: true,
        ...(term
          ? {
              OR: [
                { memberCode: { contains: term, mode: "insensitive" } },
                { firstName: { contains: term, mode: "insensitive" } },
                { lastName: { contains: term, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: personSelect,
      orderBy: [{ role: "asc" }, { lastName: "asc" }, { id: "asc" }],
      take: 100,
    });

    const visits =
      user.role === UserRole.PATIENT || user.role === UserRole.DOCTOR
        ? await this.prisma.appointment.findMany({
            where: {
              organizationId: user.organizationId,
              status: { notIn: ["CANCELLED", "NO_SHOW"] },
              endsAt: { gt: new Date(Date.now() - 2 * 86_400_000) },
              patient: { userId: user.role === UserRole.PATIENT ? user.id : { not: null } },
              provider: { userId: user.role === UserRole.DOCTOR ? user.id : { not: null } },
            },
            select: visitSelect,
            orderBy: [{ startsAt: "asc" }, { id: "asc" }],
            take: 100,
          })
        : [];
    const fees = await this.feeStatuses(visits);
    const blocked = await this.blockedPairs(user.organizationId);
    return {
      people: people.filter((person) => !blocked.has(pairKey(user.id, person.id))).map((person) => describePerson(person, hospital)),
      appointments: visits.flatMap((visit) => {
        const pair = this.visitPeople(visit);
        const other = pair.find((person) => person.id !== user.id);
        if (!other) return [];
        return [{
          id: visit.id,
          code: visit.code,
          startsAt: visit.startsAt,
          person: describePerson(other, hospital),
          lockedReason: this.visitPeopleLock(visit, fees, blocked),
        }];
      }),
    };
  }

  /* ---------- Opening chats ---------- */

  async openConversation(userId: string, user: AuthenticatedUser, ipAddress?: string) {
    const other = await this.prisma.user.findFirst({ where: { id: userId, organizationId: user.organizationId }, select: personSelect });
    if (!other || other.id === user.id) throw new NotFoundException("That person wasn't found in this hospital.");
    if (!canTalk(user.role, other.role)) {
      throw new ForbiddenException(
        user.role !== other.role && [user.role, other.role].every((role) => role === UserRole.PATIENT || role === UserRole.DOCTOR)
          ? "Doctors and patients chat from a confirmed appointment."
          : "These two roles can't chat with each other.",
      );
    }
    const key = pairKey(user.id, other.id);
    const where = { organizationId_pairKey: { organizationId: user.organizationId, pairKey: key } };
    let room = await this.prisma.chatRoom.findUnique({ where, select: { id: true } });
    if (!room) {
      const me = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: personSelect });
      const lock = peopleLock([me, other], await this.isBlocked(this.prisma, user.organizationId, key));
      if (lock) throw new ForbiddenException(lock);
      try {
        room = await this.prisma.chatRoom.create({
          data: {
            organizationId: user.organizationId,
            pairKey: key,
            members: { create: [{ userId: user.id }, { userId: other.id }] },
          },
          select: { id: true },
        });
        await recordAudit(this.prisma, user, "CHAT_STARTED", "ChatRoom", room.id, { ipAddress });
      } catch (error) {
        // The other person opened it at the same moment.
        if (!this.isDuplicate(error)) throw error;
        room = await this.prisma.chatRoom.findUniqueOrThrow({ where, select: { id: true } });
      }
    }
    return this.get(room.id, user);
  }

  async openAppointment(appointmentId: string, user: AuthenticatedUser, ipAddress?: string) {
    const visit = await this.prisma.appointment.findFirst({
      where: { id: appointmentId, organizationId: user.organizationId, OR: [{ patient: { userId: user.id } }, { provider: { userId: user.id } }] },
      select: { ...visitSelect, chatRoom: { select: { id: true } } },
    });
    if (!visit) throw new NotFoundException("Appointment not found.");
    let room = visit.chatRoom;
    if (!room) {
      const lock = this.visitPeopleLock(visit, await this.feeStatuses([visit]), await this.blockedPairs(user.organizationId));
      if (lock) throw new ForbiddenException(lock);
      try {
        room = await this.prisma.chatRoom.create({
          data: { organizationId: user.organizationId, appointmentId: visit.id },
          select: { id: true },
        });
        await recordAudit(this.prisma, user, "CHAT_STARTED", "ChatRoom", room.id, { ipAddress });
      } catch (error) {
        if (!this.isDuplicate(error)) throw error;
        room = await this.prisma.chatRoom.findUniqueOrThrow({ where: { appointmentId: visit.id }, select: { id: true } });
      }
    }
    return this.get(room.id, user);
  }

  /* ---------- Reading and sending ---------- */

  async get(id: string, user: AuthenticatedUser) {
    const room = await this.load(this.prisma, id, user);
    const messages = await this.prisma.chatMessage.findMany({
      where: { roomId: room.id },
      include: { sender: { select: personSelect } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: MESSAGE_PAGE,
    });
    // Read up to the newest message shown, so one that arrives meanwhile stays unread.
    if (messages[0]) {
      await this.prisma.chatMember.upsert({
        where: { roomId_userId: { roomId: room.id, userId: user.id } },
        create: { roomId: room.id, userId: user.id, organizationId: room.organizationId, readAt: messages[0].createdAt },
        update: { readAt: messages[0].createdAt },
      });
    }
    const locks = await this.locks([room]);
    return {
      ...this.summary(room, user, locks.get(room.id) ?? null),
      unread: false,
      /** Only the newest messages are shown. */
      older: messages.length === MESSAGE_PAGE,
      messages: messages.reverse().map((message) => ({
        id: message.id,
        body: message.body,
        createdAt: message.createdAt,
        mine: message.senderId === user.id,
        sender: describePerson(message.sender, room.organization.name).label,
      })),
    };
  }

  async older(id: string, before: string, user: AuthenticatedUser) {
    const room = await this.load(this.prisma, id, user);
    const from = await this.prisma.chatMessage.findFirst({ where: { id: before, roomId: room.id }, select: { id: true, createdAt: true } });
    if (!from) throw new NotFoundException("Message not found.");
    const messages = await this.prisma.chatMessage.findMany({
      where: { roomId: room.id, OR: [{ createdAt: { lt: from.createdAt } }, { createdAt: from.createdAt, id: { lt: from.id } }] },
      include: { sender: { select: personSelect } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: MESSAGE_PAGE,
    });
    return {
      older: messages.length === MESSAGE_PAGE,
      messages: messages.reverse().map((message) => ({
        id: message.id,
        body: message.body,
        createdAt: message.createdAt,
        mine: message.senderId === user.id,
        sender: describePerson(message.sender, room.organization.name).label,
      })),
    };
  }

  async send(id: string, body: string, user: AuthenticatedUser, ipAddress?: string) {
    const now = new Date();
    const room = await this.prisma.$transaction(async (tx) => {
      const current = await this.load(tx, id, user);
      // Checked with the message, so a chat that was just locked or turned off can't take one more.
      const lock = (await this.locks([current], tx)).get(current.id);
      if (lock) throw new ForbiddenException({ code: "CHAT_LOCKED", message: lock });
      await tx.chatMessage.create({ data: { roomId: current.id, organizationId: current.organizationId, senderId: user.id, body: body.trim(), createdAt: now } });
      await tx.chatRoom.update({ where: { id: current.id }, data: { lastMessageAt: now } });
      await recordAudit(tx, user, "CHAT_MESSAGE_SENT", "ChatRoom", current.id, { ipAddress });
      return current;
    });

    const other = this.people(room).find((person) => person.id !== user.id);
    const readAt = room.members.find((member) => member.userId === other?.id)?.readAt;
    const last = room.messages[0];
    // One notification for each group of unread messages, with no message text.
    const alreadyTold = last && last.senderId === user.id && (!readAt || readAt < last.createdAt);
    if (other && !alreadyTold) {
      await this.notifications.notifyUser(room.organizationId, other.id, {
        type: "CHAT_MESSAGE",
        title: "New chat message",
        body: `From ${room.organization.name}. Open Chat to read it.`,
        link: `/dashboard/chat?room=${room.id}`,
      });
    }
    return this.get(room.id, user);
  }

  /**
   * Whether a patient has an open appointment chat, with any doctor or this one. The older
   * Messages page uses it, so clinical messages can't get around the appointment rule.
   */
  async hasOpenVisit(organizationId: string, patientId: string, doctorUserId?: string) {
    const visits = await this.prisma.appointment.findMany({
      where: {
        organizationId,
        patientId,
        status: { in: ["CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"] },
        patient: { userId: { not: null } },
        provider: { userId: doctorUserId ?? { not: null } },
      },
      select: visitSelect,
      orderBy: { startsAt: "desc" },
      take: 200,
    });
    if (!visits.length) return false;
    const [fees, blocked] = [await this.feeStatuses(visits), await this.blockedPairs(organizationId)];
    return visits.some((visit) => this.visitPeopleLock(visit, fees, blocked) === null);
  }

  /** Chat turned off for this person by an administrator. */
  async assertChatOn(user: AuthenticatedUser) {
    const record = await this.prisma.user.findFirst({ where: { id: user.id }, select: { chatEnabled: true } });
    if (!record?.chatEnabled) throw new ForbiddenException("An administrator turned chat off for your account.");
  }

  /* ---------- Shared with the Admin Panel ---------- */

  /** The two people in a room. Appointment chats always use the appointment's current doctor. */
  people(room: Room): Person[] {
    return room.appointment ? this.visitPeople(room.appointment) : room.members.map((member) => member.user);
  }

  /** Why each locked room is locked. Open rooms aren't in the result. */
  async locks(rooms: Room[], client: Client = this.prisma): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    if (!rooms.length) return result;
    const fees = await this.feeStatuses(rooms.flatMap((room) => room.appointment ?? []), client);
    const blocks = await client.chatBlock.findMany({
      where: { organizationId: { in: [...new Set(rooms.map((room) => room.organizationId))] } },
      select: { organizationId: true, pairKey: true },
    });
    const blocked = new Set(blocks.map((block) => `${block.organizationId}/${block.pairKey}`));
    for (const room of rooms) {
      const people = this.people(room);
      const isBlocked = people.length === 2 && blocked.has(`${room.organizationId}/${pairKey(people[0].id, people[1].id)}`);
      const lock =
        (room.enabled ? null : "An administrator turned this chat off.") ??
        peopleLock(people, isBlocked) ??
        // Roles can change after a conversation starts.
        (!room.appointment && !canTalk(people[0].role, people[1].role) ? "These two roles can't chat with each other." : null) ??
        (room.appointment
          ? visitLock({ ...room.appointment, feeStatus: this.feeStatus(room.appointment, fees) })
          : null);
      if (lock) result.set(room.id, lock);
    }
    return result;
  }

  /* ---------- Helpers ---------- */

  private mine(user: AuthenticatedUser): Prisma.ChatRoomWhereInput {
    return {
      OR: [
        { appointmentId: null, members: { some: { userId: user.id } } },
        { appointment: { OR: [{ patient: { userId: user.id } }, { provider: { userId: user.id } }] } },
      ],
    };
  }

  private async load(client: Client, id: string, user: AuthenticatedUser): Promise<Room> {
    const room = await client.chatRoom.findFirst({
      where: { id, organizationId: user.organizationId, ...this.mine(user) },
      include: roomInclude,
    });
    if (!room) throw new NotFoundException("Chat not found.");
    return room;
  }

  private visitPeople(visit: Visit): Person[] {
    return [visit.patient.user, visit.provider.user].filter((person): person is Person => Boolean(person));
  }

  private visitPeopleLock(visit: Visit, fees: Map<string, string>, blocked: Set<string>) {
    const people = this.visitPeople(visit);
    const isBlocked = people.length === 2 && blocked.has(pairKey(people[0].id, people[1].id));
    return peopleLock(people, isBlocked) ?? visitLock({ ...visit, feeStatus: this.feeStatus(visit, fees) });
  }

  /** A fee whose sale can't be found counts as unpaid. */
  private feeStatus(visit: { consultationSaleId: string | null }, fees: Map<string, string>) {
    return visit.consultationSaleId ? (fees.get(visit.consultationSaleId) ?? "MISSING") : null;
  }

  private async feeStatuses(visits: Array<{ consultationSaleId: string | null }>, client: Client = this.prisma) {
    const ids = visits.flatMap((visit) => visit.consultationSaleId ?? []);
    if (!ids.length) return new Map<string, string>();
    const sales = await client.sale.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } });
    return new Map(sales.map((sale) => [sale.id, sale.status]));
  }

  private async blockedPairs(organizationId: string) {
    const rows = await this.prisma.chatBlock.findMany({ where: { organizationId }, select: { pairKey: true } });
    return new Set(rows.map((row) => row.pairKey));
  }

  private async isBlocked(client: Client, organizationId: string, key: string) {
    return (await client.chatBlock.count({ where: { organizationId, pairKey: key } })) > 0;
  }

  private async hospitalName(organizationId: string) {
    return (await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true } })).name;
  }

  private isDuplicate(error: unknown) {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
  }

  private summary(room: Room, user: AuthenticatedUser, lockedReason: string | null) {
    const other = this.people(room).find((person) => person.id !== user.id);
    const last = room.messages[0];
    const readAt = room.members.find((member) => member.userId === user.id)?.readAt;
    return {
      id: room.id,
      /** The appointment ID or the conversation ID. */
      linkId: room.appointment?.code ?? room.conversationId,
      kind: room.appointment ? ("APPOINTMENT" as const) : ("CONVERSATION" as const),
      appointment: room.appointment ? { id: room.appointment.id, startsAt: room.appointment.startsAt } : null,
      person: other ? describePerson(other, room.organization.name) : null,
      hospital: room.organization.name,
      lockedReason,
      lastMessageAt: room.lastMessageAt,
      preview: last?.body.slice(0, 120) ?? "",
      unread: Boolean(last && last.senderId !== user.id && (!readAt || readAt < last.createdAt)),
    };
  }
}
