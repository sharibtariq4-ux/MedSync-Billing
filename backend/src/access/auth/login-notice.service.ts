// API › Access › auth · business logic (service) · used by: all portals (sign-in)
// What it does: One successful sign-in = one Login activity entry, one email to the hospital's email, and one notice to the Super Admin (the owner of MedSync).
import { Injectable, Logger } from "@nestjs/common";
import { AccountType, User } from "@prisma/client";
import { MailService } from "../../platform/mail/mail.service";
import { PrismaService } from "../../platform/prisma/prisma.service";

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
 * One successful sign-in = one Login activity entry, one email to the hospital's email, and one
 * notice to the Super Admin (the owner of MedSync).
 * Called only when a sign-in finishes (never on a token refresh, a hospital switch or a failed try).
 * The emails are sent in the background, so a slow or broken mail server never slows or blocks
 * the sign-in; the entry is saved first either way.
 */
@Injectable()
export class LoginNoticeService {
  private readonly logger = new Logger(LoginNoticeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  /** The Super Admin's sign-in email, lower-cased (normally one). */
  private async ownerEmails(): Promise<string[]> {
    const owners = await this.prisma.user.findMany({
      where: { isSuperAdmin: true, primaryUserId: null, deletedAt: null, status: "ACTIVE" },
      select: { email: true },
    });
    return [...new Set(owners.map((owner) => owner.email.trim().toLowerCase()).filter(Boolean))];
  }

  async record(profile: Pick<User, "id" | "organizationId" | "role" | "firstName" | "lastName" | "email" | "memberCode">, client: { ipAddress?: string; userAgent?: string }) {
    const org = await this.prisma.organization.findUnique({
      where: { id: profile.organizationId },
      select: { name: true, joinCode: true, hospitalEmail: true, accountType: true, timezone: true, isPublicDemo: true },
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
    // Anyone can sign in to the public demo hospital, so those sign-ins are listed but not emailed.
    if (!org.isPublicDemo && this.mail.isConfigured()) {
      const hospitalEmail = org.hospitalEmail?.trim().toLowerCase() || null;
      setImmediate(() => void this.notify(event.id, hospitalEmail, { name: org.name, code: org.joinCode, timeZone: org.timezone }));
    }
    return event;
  }

  private async notify(eventId: string, hospitalEmail: string | null, hospital: { name: string; code: string | null; timeZone: string }) {
    let owners: string[] = [];
    try {
      owners = await this.ownerEmails();
    } catch (error) {
      this.logger.warn(`The Super Admin's email couldn't be looked up: ${error instanceof Error ? error.message : error}`);
    }
    // When the hospital email is the Super Admin's own, one notice (the Super Admin's) is enough.
    const hospitalIsOwner = Boolean(hospitalEmail && owners.includes(hospitalEmail));
    if (owners.length) await this.notifyOwners(eventId, owners, hospital, hospitalIsOwner);
    if (hospitalEmail && !hospitalIsOwner) await this.email(eventId, hospitalEmail, hospital.name, hospital.timeZone);
  }

  /**
   * The Super Admin's notice: who signed in, where, when, from which address, and that it succeeded.
   * The sign-in is claimed once, then the notice goes to every Super Admin address.
   */
  private async notifyOwners(eventId: string, owners: string[], hospital: { name: string; code: string | null; timeZone: string }, alsoHospital: boolean) {
    try {
      // One notice per sign-in, even if this were ever called twice.
      const claimed = await this.prisma.loginEvent.updateMany({ where: { id: eventId, ownerEmailedAt: null }, data: { ownerEmailedAt: new Date() } });
      if (!claimed.count) return;
      const event = await this.prisma.loginEvent.findUniqueOrThrow({ where: { id: eventId } });
      const local = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: hospital.timeZone }).format(event.createdAt);
      const lines = [
        "A successful sign-in to MedSync Billing.",
        "",
        `Name: ${event.name}`,
        `User ID: ${event.memberCode ?? "Not assigned yet"}`,
        `Role: ${ROLE_NAMES[event.role]}`,
        `Hospital: ${hospital.name}${hospital.code ? ` (${hospital.code})` : ""}`,
        `Time: ${local} (${hospital.timeZone}), ${event.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC`,
        `IP address: ${event.ipAddress ?? "Not available"}`,
        `Device: ${describeDevice(event.userAgent)}`,
        "Status: Successful sign-in",
        "",
        "Failed sign-ins are never sent as notices. If this sign-in wasn't expected, suspend the account in the Admin Panel.",
      ];
      let sent = 0;
      let failure: unknown = null;
      for (const to of owners) {
        try {
          await this.mail.send({
            to,
            subject: `MedSync sign-in: ${event.name} (${ROLE_NAMES[event.role]}) at ${hospital.name}`,
            text: lines.join("\n"),
            html: lines.map((line) => (line ? `<p style="margin:0 0 6px">${escape(line)}</p>` : "<br>")).join(""),
          });
          sent += 1;
        } catch (error) {
          failure = error;
        }
      }
      if (!sent) {
        // Not sent: clear the mark, so the list shows it wasn't emailed.
        await this.prisma.loginEvent.update({ where: { id: eventId }, data: { ownerEmailedAt: null } });
        throw failure;
      }
      if (failure) this.logger.warn(`A sign-in notice reached ${sent} of ${owners.length} Super Admin addresses: ${failure instanceof Error ? failure.message : failure}`);
      // The hospital email is the Super Admin's own: this notice covers it too.
      if (alsoHospital) await this.prisma.loginEvent.updateMany({ where: { id: eventId, emailedAt: null }, data: { emailedAt: new Date() } });
      await this.prisma.auditEvent.create({
        data: { organizationId: event.organizationId, actorUserId: null, action: "LOGIN_NOTICE_SENT", entityType: "LoginEvent", entityId: event.id, details: { userId: event.userId, to: "SUPER_ADMIN", sent } },
      });
    } catch (error) {
      this.logger.warn(`The Super Admin's sign-in notice couldn't be sent: ${error instanceof Error ? error.message : error}`);
    }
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
