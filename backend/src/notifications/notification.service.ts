import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../auth/auth.types";
import { MANDATORY_IN_APP, NOTIFICATION_TYPE_CATEGORY, resolvePreferences } from "../me/preferences";
import { PrismaService } from "../prisma/prisma.service";

export type NotificationInput = {
  type: string;
  title: string;
  body?: string;
  /** In-app path only (e.g. /dashboard/patients/abc); never an external URL. */
  link?: string;
};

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

  constructor(private readonly prisma: PrismaService) {}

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
}
