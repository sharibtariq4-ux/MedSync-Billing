// API › Platform › notifications · business logic (service) · used by: all portals
// What it does: Creates notifications and sends them by email or text when the user's preferences allow.
import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { MANDATORY_IN_APP, NOTIFICATION_TYPE_CATEGORY, resolvePreferences, type NotificationCategory } from "../../access/me/preferences";
import { emailLayout, escapeHtml, MailService } from "../mail/mail.service";
import { PrismaService } from "../prisma/prisma.service";

export type NotificationInput = {
  type: string;
  title: string;
  body?: string;
  /** In-app path only (e.g. /dashboard/patients/abc); never an external URL. */
  link?: string;
};

/**
 * No "you have a notification" email for these: appointment reminders send their own email,
 * and queue and "starting now" notices only matter in the moment.
 */
const EMAILED_ELSEWHERE = ["APPOINTMENT_REMINDER", "QUEUE_NEXT", "QUEUE_CALLED", "QUEUE_APPROACHING", "QUEUE_SELF_JOINED", "APPOINTMENT_STARTING"];

const notificationSelect = {
  id: true,
  type: true,
  title: true,
  body: true,
  link: true,
  readAt: true,
  createdAt: true,
} as const;

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  list(user: AuthenticatedUser, options: { unreadOnly?: boolean; limit?: number } = {}) {
    return this.prisma.notification.findMany({
      where: {
        organizationId: user.organizationId,
        userId: user.id,
        ...(options.unreadOnly ? { readAt: null } : {}),
      },
      select: notificationSelect,
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(options.limit ?? 20, 1), 100),
    });
  }

  async unreadCount(user: AuthenticatedUser) {
    const count = await this.prisma.notification.count({
      where: { organizationId: user.organizationId, userId: user.id, readAt: null },
    });
    return { count };
  }

  async markRead(id: string, user: AuthenticatedUser) {
    const updated = await this.prisma.notification.updateMany({
      where: { id, organizationId: user.organizationId, userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    if (updated.count === 0) {
      const exists = await this.prisma.notification.count({
        where: { id, organizationId: user.organizationId, userId: user.id },
      });
      if (!exists) throw new NotFoundException("Notification not found.");
    }
    return { success: true };
  }

  async markAllRead(user: AuthenticatedUser) {
    const updated = await this.prisma.notification.updateMany({
      where: { organizationId: user.organizationId, userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: updated.count };
  }

  /**
   * Notifies active users with any of the given roles. Notifications are a side
   * effect: failures are logged, never thrown, so they cannot undo the action
   * that triggered them.
   */
  async notifyRoles(organizationId: string, roles: UserRole[], input: NotificationInput) {
    try {
      const recipients = await this.prisma.user.findMany({
        where: { organizationId, role: { in: roles }, status: UserStatus.ACTIVE },
        select: { id: true },
      });
      await this.create(organizationId, recipients.map((recipient) => recipient.id), input);
    } catch (error) {
      this.logger.warn(`Could not create ${input.type} notifications: ${String(error)}`);
    }
  }

  async notifyUser(organizationId: string, userId: string, input: NotificationInput) {
    try {
      await this.create(organizationId, [userId], input);
    } catch (error) {
      this.logger.warn(`Could not create ${input.type} notification: ${String(error)}`);
    }
  }

  private async create(organizationId: string, userIds: string[], input: NotificationInput) {
    if (!userIds.length) return;
    if (input.link && !input.link.startsWith("/dashboard")) {
      throw new Error("Notification links must be in-app dashboard paths.");
    }

    // Respect each recipient's in-app preference for this category.
    const category = NOTIFICATION_TYPE_CATEGORY[input.type];
    let recipients = userIds;
    if (category && !MANDATORY_IN_APP.includes(category)) {
      const users = await this.prisma.user.findMany({
        where: { organizationId, id: { in: userIds } },
        select: { id: true, preferences: true },
      });
      recipients = users
        .filter((user) => resolvePreferences(user.preferences).notifications[category].inApp)
        .map((user) => user.id);
    }
    // Email is its own choice, so it's sent even when someone turned in-app off.
    if (category && !EMAILED_ELSEWHERE.includes(input.type)) void this.email(organizationId, userIds, category);
    if (!recipients.length) return;

    await this.prisma.notification.createMany({
      data: recipients.map((userId) => ({
        organizationId,
        userId,
        type: input.type,
        title: input.title,
        body: input.body,
        link: input.link,
      })),
    });
  }

  /**
   * Emails people who chose email for this category. Email isn't private, so it says only
   * that something is waiting: no names, titles or details. Never throws.
   */
  private async email(organizationId: string, userIds: string[], category: NotificationCategory) {
    if (!this.mail.isConfigured()) return;
    try {
      const users = await this.prisma.user.findMany({
        where: { organizationId, id: { in: userIds }, status: UserStatus.ACTIVE, emailVerifiedAt: { not: null } },
        select: { email: true, preferences: true },
      });
      const origin = this.config.get<string>("FRONTEND_ORIGIN", "http://localhost:3000").replace(/\/$/, "");
      const link = `${origin}/dashboard`;
      for (const user of users.filter((candidate) => resolvePreferences(candidate.preferences).notifications[category].email)) {
        await this.mail.send({
          to: user.email,
          subject: "You have a new MedSync notification",
          text: `You have a new notification in MedSync. Sign in to see it: ${link}\n\nYou can turn these emails off in Settings > Notifications.`,
          html: emailLayout(
            "You have a new notification",
            `<p style="margin:0 0 20px;line-height:1.6">Sign in to MedSync to see it.</p>
<p style="margin:0 0 20px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#438bff;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:10px">Open MedSync</a></p>
<p style="margin:0;line-height:1.6">You can turn these emails off in Settings &gt; Notifications.</p>`,
          ),
        }).catch((error: unknown) => this.logger.warn(`Notification email failed: ${String(error)}`));
      }
    } catch (error) {
      this.logger.warn(`Notification emails failed: ${String(error)}`);
    }
  }
}
