// API › Practice operations › chat · helper · used by: all portals (team chat)
// What it does: Who may chat with whom (by role and by visit), and chat opening hours.
import { AppointmentStatus, UserRole, UserStatus } from "@prisma/client";

const { ADMIN, DOCTOR, RECEPTIONIST, BILLING_SPECIALIST, PATIENT } = UserRole;

/** Hours after a visit ends until its chat locks. */
export const CHAT_OPEN_HOURS = 24;

/** Role-to-role conversations, either way round. A doctor and patient can only use an appointment chat. */
export const ROLE_CHATS: ReadonlyArray<readonly [UserRole, UserRole]> = [
  [ADMIN, ADMIN],
  [ADMIN, DOCTOR],
  [ADMIN, RECEPTIONIST],
  [ADMIN, BILLING_SPECIALIST],
  [ADMIN, PATIENT],
  [DOCTOR, DOCTOR],
  [DOCTOR, RECEPTIONIST],
  [DOCTOR, BILLING_SPECIALIST],
  [RECEPTIONIST, PATIENT],
  [BILLING_SPECIALIST, PATIENT],
  [BILLING_SPECIALIST, RECEPTIONIST],
];

export function canTalk(a: UserRole, b: UserRole): boolean {
  return ROLE_CHATS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

export function rolesFor(role: UserRole): UserRole[] {
  return Object.values(UserRole).filter((other) => canTalk(role, other));
}

/** The same key whichever way round the two people are given. */
export function pairKey(a: string, b: string): string {
  return [a, b].sort().join(":");
}

export type VisitForChat = {
  status: AppointmentStatus;
  endsAt: Date;
  completedAt: Date | null;
  /** The consultation fee's sale status, or null when there's no fee. VOID means the hospital waived it. */
  feeStatus: string | null;
};

/** Why an appointment's chat is locked, or null when it's open. */
export function visitLock(visit: VisitForChat, now = new Date()): string | null {
  if (visit.status === AppointmentStatus.CANCELLED) return "This appointment was cancelled.";
  if (visit.status === AppointmentStatus.NO_SHOW) return "This appointment was missed.";
  if (visit.status === AppointmentStatus.SCHEDULED) return "Chat opens after the hospital confirms the appointment.";
  if (visit.feeStatus !== null && visit.feeStatus !== "PAID" && visit.feeStatus !== "VOID") {
    return "Chat opens after the consultation fee is paid.";
  }
  const ended = visit.completedAt ?? visit.endsAt;
  if (now.getTime() > ended.getTime() + CHAT_OPEN_HOURS * 3_600_000) {
    return `Chat locked ${CHAT_OPEN_HOURS} hours after the appointment ended.`;
  }
  return null;
}

export type PersonForChat = { status: UserStatus; chatEnabled: boolean };

/** Why these two people can't chat at all, or null when they can. */
export function peopleLock(people: PersonForChat[], blocked: boolean): string | null {
  if (people.length !== 2 || people.some((person) => person.status !== UserStatus.ACTIVE)) {
    return "One of these accounts isn't active.";
  }
  if (people.some((person) => !person.chatEnabled) || blocked) return "An administrator turned this chat off.";
  return null;
}
