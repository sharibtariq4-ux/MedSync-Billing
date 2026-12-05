import { Injectable, Logger } from "@nestjs/common";
import { AccountType, User } from "@prisma/client";
import { MailService } from "../mail/mail.service";
import { PrismaService } from "../prisma/prisma.service";

const ROLE_NAMES: Record<User["role"], string> = {
  ADMIN: "Admin",
  DOCTOR: "Doctor",
  RECEPTIONIST: "Receptionist",
  BILLING_SPECIALIST: "Biller",
  PATIENT: "Patient",
};

/** "Chrome on Windows", "Safari on iPhone"... from the browser's user agent. Good enough for a notice. */
export function describeDevice(userAgent?: string | null): string {
  const ua = userAgent ?? "";
  if (!ua) return "Unknown device";
  const browser =
    /Edg\//.test(ua) ? "Edge" :
    /OPR\/|Opera/.test(ua) ? "Opera" :
    /SamsungBrowser/.test(ua) ? "Samsung Internet" :
    /Firefox\//.test(ua) ? "Firefox" :
    /Chrome\//.test(ua) ? "Chrome" :
    /Safari\//.test(ua) ? "Safari" : "A browser";
  const system =
    /iPhone/.test(ua) ? "iPhone" :
    /iPad/.test(ua) ? "iPad" :
    /Android/.test(ua) ? "Android" :
    /Windows/.test(ua) ? "Windows" :
    /Mac OS X|Macintosh/.test(ua) ? "Mac" :
    /Linux/.test(ua) ? "Linux" : "an unknown system";
  return `${browser} on ${system}`;
}

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/**
 * One successful sign-in = one Login activity entry and one email to the hospital's email.
 * Called only when a sign-in finishes (never on a token refresh or a hospital switch).
 * The email is sent in the background, so a slow mail server never slows the sign-in.
 */
@Injectable()
export class LoginNoticeService {
  private readonly logger = new Logger(LoginNoticeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  async record(profile: Pick<User, "id" | "organizationId" | "role" | "firstName" | "lastName" | "email" | "memberCode">, client: { ipAddress?: string; userAgent?: string }) {
    const org = await this.prisma.organization.findUnique({
      where: { id: profile.organizationId },
      select: { name: true, hospitalEmail: true, accountType: true, timezone: true },
    });
    // The Super Admin's own workspace isn't a hospital.
    if (!org || org.accountType === AccountType.PLATFORM) return null;
    const name = [profile.firstName, profile.lastName].filter(Boolean).join(" ") || profile.email;
    const event = await this.prisma.loginEvent.create({
      data: {
        organizationId: profile.organizationId,
        userId: profile.id,
        role: profile.role,
        name,
        memberCode: profile.memberCode,
        ipAddress: client.ipAddress,
        userAgent: client.userAgent?.slice(0, 300),
      },
    });
    if (org.hospitalEmail && this.mail.isConfigured()) {
      const to = org.hospitalEmail;
      setImmediate(() => void this.email(event.id, to, org.name, org.timezone));
    }
    return event;
  }

  private async email(eventId: string, to: string, hospital: string, timeZone: string) {
    try {
      const event = await this.prisma.loginEvent.findUniqueOrThrow({ where: { id: eventId } });
      // One email per sign-in, even if this were ever called twice.
      const claimed = await this.prisma.loginEvent.updateMany({ where: { id: eventId, emailedAt: null }, data: { emailedAt: new Date() } });
      if (!claimed.count) return;
      const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone }).format(event.createdAt);
      const device = describeDevice(event.userAgent);
      const who = `${event.name} (${ROLE_NAMES[event.role]}${event.memberCode ? `, ${event.memberCode}` : ""})`;
      const lines = [
        `${who} signed in to ${hospital}.`,
        "",
        `Time: ${when} (${timeZone})`,
        `Device: ${device}`,
        event.ipAddress ? `Network address: ${event.ipAddress}` : null,
        "",
        "If this wasn't expected, suspend the account in the Admin Panel and ask the person to change their password.",
      ].filter((line): line is string => line !== null);
      try {
        await this.mail.send({
          to,
          subject: `MedSync sign-in: ${event.name} (${ROLE_NAMES[event.role]})`,
          text: lines.join("\n"),
          html: lines.map((line) => (line ? `<p>${escape(line)}</p>` : "")).join(""),
        });
      } catch (error) {
        // Not sent: clear the mark, so the feed shows it wasn't emailed.
        await this.prisma.loginEvent.update({ where: { id: eventId }, data: { emailedAt: null } });
        throw error;
      }
      await this.prisma.auditEvent.create({
        data: { organizationId: event.organizationId, actorUserId: null, action: "LOGIN_NOTICE_SENT", entityType: "LoginEvent", entityId: event.id, details: { userId: event.userId } },
      });
    } catch (error) {
      this.logger.warn(`The sign-in email couldn't be sent: ${error instanceof Error ? error.message : error}`);
    }
  }
}
