// API › Front desk › frontdesk · business logic (service) · used by: Receptionist (waiting queue, waitlist, reminders)
// What it does: Every minute: "Your appointment is about to begin" for visits starting in the next 15 minutes.
import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { AppointmentStatus, OrganizationStatus, Prisma } from "@prisma/client";
import { runAsDemo } from "../../platform/common/demo-mode";
import { zonedParts } from "../../platform/common/zoned-time";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { QueueService } from "./queue.service";

/** How long before the start the "about to begin" notice goes out. */
export const STARTING_SOON_MS = 15 * 60_000;

/**
 * Every minute: "Your appointment is about to begin" for visits starting in the next 15 minutes.
 * A marker row per visit makes each notice go out once, even with several API servers running.
 */
@Injectable()
export class ReminderService {
  private readonly logger = new Logger(ReminderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly queue: QueueService,
  ) {}

  @Cron("0 * * * * *", { name: "starting-soon" })
  async tick() {
    if (process.env.AUTOMATIONS_SCHEDULER === "off") return;
    try {
      await this.run(new Date());
    } catch (error) {
      this.logger.warn(`Starting-soon reminders failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async run(now: Date) {
    const soon = new Date(now.getTime() + STARTING_SOON_MS);
    let sent = 0;

    const visits = await this.prisma.appointment.findMany({
      where: {
        startsAt: { gt: now, lte: soon },
        status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED, AppointmentStatus.CHECKED_IN] },
        organization: { status: OrganizationStatus.ACTIVE },
      },
      select: { id: true, organizationId: true, patientId: true, startsAt: true, visitType: true, patient: { select: { userId: true } }, provider: { select: { fullName: true } }, organization: { select: { timezone: true, isPublicDemo: true } } },
      take: 500,
    });
    for (const visit of visits) {
      if (!(await this.once(visit.organizationId, "APPOINTMENT_STARTING", visit.id))) continue;
      // The public demo hospital's notices stay in the app: no emails or texts.
      await runAsDemo(visit.organization.isPublicDemo, () => this.visitStarting(visit, now));
      sent += 1;
    }

    return sent;
  }

  /** "About to begin" for one visit: through the queue when they're waiting in it, otherwise a notice. */
  private async visitStarting(
    visit: { organizationId: string; patientId: string; startsAt: Date; visitType: string; patient: { userId: string | null }; provider: { fullName: string }; organization: { timezone: string } },
    now: Date,
  ) {
    // If they're in today's queue, the queue notice says the same thing and updates their link page.
    const day = zonedParts(now, visit.organization.timezone).date;
    const inQueue = await this.prisma.queueEntry.findFirst({ where: { organizationId: visit.organizationId, patientId: visit.patientId, queueDate: day, status: "WAITING" }, select: { id: true, lastNotice: true } });
    if (inQueue) {
      if (inQueue.lastNotice !== "CALLED") await this.queue.tell(inQueue.id, "APPROACHING");
    } else if (visit.patient.userId) {
      const time = new Intl.DateTimeFormat("en-US", { timeZone: visit.organization.timezone, hour: "numeric", minute: "2-digit" }).format(visit.startsAt);
      await this.notifications.notifyUser(visit.organizationId, visit.patient.userId, {
        type: "APPOINTMENT_STARTING",
        title: "Your appointment is about to begin. Please get ready.",
        body: `Your ${visit.visitType === "TELEHEALTH" ? "telehealth visit" : "visit"} with ${visit.provider.fullName} starts at ${time}.`,
        link: "/dashboard/appointments",
      });
    }
  }

  /** False when this notice already went out. */
  private async once(organizationId: string, key: string, entityId: string) {
    try {
      await this.prisma.automationMarker.create({ data: { organizationId, key, entityId, marker: "15m" } });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
      throw error;
    }
  }
}
