// API › Practice operations › practice · business logic (service) · used by: all staff portals
// What it does: Treatment plans (goals, how often, how many visits, progress) and patient ratings of completed visits.
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { AppointmentStatus, Prisma, UserRole } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { recordAudit } from "../../platform/common/audit";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";

type Goal = { id: string; text: string; status: "OPEN" | "MET" | "DROPPED" };
export type PlanInput = {
  patientId?: string;
  providerId?: string | null;
  title?: string;
  goals?: Array<{ id?: string; text: string; status?: string }>;
  plannedVisits?: number | null;
  frequency?: string | null;
  startDate?: string;
  endDate?: string | null;
  status?: string;
  notes?: string | null;
  sharedWithPatient?: boolean;
};

function cleanGoals(goals: PlanInput["goals"]): Goal[] | undefined {
  if (goals === undefined) return undefined;
  if (goals.length > 30) throw new BadRequestException("A plan can have at most 30 goals.");
  return goals
    .map((goal) => ({
      id: goal.id && /^[\w-]{1,40}$/.test(goal.id) ? goal.id : randomUUID(),
      text: String(goal.text ?? "").trim().slice(0, 500),
      status: (["OPEN", "MET", "DROPPED"].includes(goal.status ?? "") ? goal.status : "OPEN") as Goal["status"],
    }))
    .filter((goal) => goal.text);
}

/**
 * Treatment plans (goals, how often, how many visits, progress) and patient ratings
 * of completed visits.
 */
@Injectable()
export class CareService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  /* ---------- Treatment plans ---------- */

  private clinical(user: AuthenticatedUser) {
    if (!user.permissions.includes(Permission.ClinicalRead)) throw new ForbiddenException("Treatment plans are part of the clinical record.");
  }

  async plans(patientId: string, user: AuthenticatedUser) {
    this.clinical(user);
    const plans = await this.prisma.treatmentPlan.findMany({ where: { organizationId: user.organizationId, patientId }, orderBy: [{ status: "asc" }, { startDate: "desc" }] });
    return this.withProgress(plans, user.organizationId);
  }

  private async withProgress<T extends { id: string; patientId: string; providerId: string | null; startDate: Date; endDate: Date | null; plannedVisits: number | null; goals: Prisma.JsonValue }>(plans: T[], organizationId: string) {
    return Promise.all(
      plans.map(async (plan) => {
        const visitsDone = await this.prisma.appointment.count({
          where: {
            organizationId,
            patientId: plan.patientId,
            ...(plan.providerId ? { providerId: plan.providerId } : {}),
            status: AppointmentStatus.COMPLETED,
            startsAt: { gte: plan.startDate, ...(plan.endDate ? { lte: plan.endDate } : {}) },
          },
        });
        const goals = (plan.goals as Goal[]) ?? [];
        return {
          ...plan,
          goals,
          visitsDone,
          checkIns: await this.prisma.planCheckIn.findMany({
            where: { organizationId, planId: plan.id },
            orderBy: { createdAt: "desc" },
            take: 20,
            select: { id: true, progress: true, note: true, createdAt: true },
          }),
          goalsMet: goals.filter((goal) => goal.status === "MET").length,
          provider: plan.providerId ? await this.prisma.provider.findFirst({ where: { id: plan.providerId }, select: { id: true, fullName: true } }) : null,
        };
      }),
    );
  }

  async savePlan(id: string | null, input: PlanInput, user: AuthenticatedUser, ipAddress?: string) {
    if (!user.permissions.includes(Permission.ClinicalWrite)) throw new ForbiddenException("Only clinicians can change treatment plans.");
    const goals = cleanGoals(input.goals);
    if (input.status && !["ACTIVE", "COMPLETED", "CANCELLED"].includes(input.status)) throw new BadRequestException("Unknown status.");
    const date = (value: string | null | undefined) => (value === undefined ? undefined : value ? new Date(`${value}T00:00:00Z`) : null);
    if (input.providerId) {
      const provider = await this.prisma.provider.findFirst({ where: { id: input.providerId, organizationId: user.organizationId }, select: { id: true } });
      if (!provider) throw new BadRequestException("Provider not found.");
    }
    const existing = id ? await this.prisma.treatmentPlan.findFirst({ where: { id, organizationId: user.organizationId } }) : null;
    if (id && !existing) throw new NotFoundException("Plan not found.");
    if (!id) {
      if (!input.patientId) throw new BadRequestException("Choose the patient.");
      const patient = await this.prisma.patient.findFirst({ where: { id: input.patientId, organizationId: user.organizationId }, select: { id: true } });
      if (!patient) throw new NotFoundException("Patient not found.");
      if (!input.title?.trim()) throw new BadRequestException("Give the plan a title.");
    }
    const plan = await this.prisma.$transaction(async (tx) => {
      const data = {
        providerId: input.providerId === undefined ? undefined : input.providerId || null,
        title: input.title?.trim().slice(0, 200) || undefined,
        goals: goals as unknown as Prisma.InputJsonValue | undefined,
        plannedVisits: input.plannedVisits,
        frequency: input.frequency === undefined ? undefined : input.frequency?.trim().slice(0, 100) || null,
        startDate: date(input.startDate) ?? undefined,
        endDate: date(input.endDate),
        status: input.status,
        notes: input.notes === undefined ? undefined : input.notes?.trim().slice(0, 5000) || null,
        sharedWithPatient: input.sharedWithPatient,
      };
      const saved = id
        ? await tx.treatmentPlan.update({ where: { id }, data })
        : await tx.treatmentPlan.create({
            data: {
              ...data,
              organizationId: user.organizationId,
              patientId: input.patientId!,
              title: data.title!,
              goals: (goals ?? []) as unknown as Prisma.InputJsonValue,
              startDate: data.startDate ?? new Date(),
              createdById: user.id,
            },
          });
      await recordAudit(tx, user, id ? "TREATMENT_PLAN_UPDATED" : "TREATMENT_PLAN_CREATED", "TreatmentPlan", saved.id, { details: { patientId: saved.patientId }, ipAddress });
      return saved;
    });
    return (await this.withProgress([plan], user.organizationId))[0];
  }

  async myPlans(user: AuthenticatedUser) {
    const patient = await this.ownPatient(user);
    const plans = await this.prisma.treatmentPlan.findMany({
      where: { organizationId: user.organizationId, patientId: patient.id, sharedWithPatient: true, status: { not: "CANCELLED" } },
      orderBy: { startDate: "desc" },
    });
    return this.withProgress(plans, user.organizationId);
  }

  /** The patient says how a shared plan is going. */
  async checkIn(planId: string, input: { progress: number; note?: string }, user: AuthenticatedUser, ipAddress?: string) {
    const patient = await this.ownPatient(user);
    const plan = await this.prisma.treatmentPlan.findFirst({
      where: { id: planId, organizationId: user.organizationId, patientId: patient.id, sharedWithPatient: true },
      select: { id: true, status: true, title: true, providerId: true },
    });
    if (!plan) throw new NotFoundException("Care plan not found.");
    if (plan.status !== "ACTIVE") throw new BadRequestException("This plan has ended.");
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.planCheckIn.create({
        data: { organizationId: user.organizationId, patientId: patient.id, planId: plan.id, progress: input.progress, note: input.note?.trim().slice(0, 1000) || null },
      });
      await recordAudit(tx, user, "CARE_PLAN_CHECK_IN", "TreatmentPlan", plan.id, { details: { checkInId: row.id }, ipAddress });
    });
    const provider = plan.providerId ? await this.prisma.provider.findFirst({ where: { id: plan.providerId, organizationId: user.organizationId }, select: { userId: true } }) : null;
    if (provider?.userId) {
      await this.notifications.notifyUser(user.organizationId, provider.userId, {
        type: "CARE_PLAN_CHECK_IN",
        title: "A patient updated their care plan progress",
        link: `/dashboard/patients/${patient.id}/care`,
      });
    }
    return this.myPlans(user);
  }

  /* ---------- Reviews ---------- */

  /** Automation: ask patients to rate visits completed in the last two days (once per visit). */
  async requestReviews(organizationId: string) {
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { reviewRequestsEnabled: true } });
    if (!org.reviewRequestsEnabled) return { items: 0, summary: "Review requests are turned off in Organization Settings." };
    const since = new Date(Date.now() - 2 * 86_400_000);
    const visits = await this.prisma.appointment.findMany({
      where: { organizationId, status: AppointmentStatus.COMPLETED, completedAt: { gte: since }, patient: { userId: { not: null } } },
      select: { id: true, patientId: true, providerId: true, patient: { select: { userId: true } }, provider: { select: { fullName: true } } },
    });
    let sent = 0;
    for (const visit of visits) {
      const exists = await this.prisma.review.findUnique({ where: { appointmentId: visit.id }, select: { id: true } });
      if (exists) continue;
      await this.prisma.review.create({ data: { organizationId, appointmentId: visit.id, patientId: visit.patientId, providerId: visit.providerId } });
      await this.notifications.notifyUser(organizationId, visit.patient.userId!, {
        type: "REVIEW_REQUESTED",
        title: `How was your visit with ${visit.provider.fullName}?`,
        body: "It takes a few seconds and helps us improve.",
        link: "/dashboard/patient/reviews",
      });
      sent += 1;
    }
    return { items: sent, summary: sent ? `Asked ${sent} patient${sent === 1 ? "" : "s"} to rate their visit.` : "No new visits to ask about." };
  }

  async myReviews(user: AuthenticatedUser) {
    const patient = await this.ownPatient(user);
    const reviews = await this.prisma.review.findMany({ where: { organizationId: user.organizationId, patientId: patient.id }, orderBy: { requestedAt: "desc" } });
    const providers = await this.prisma.provider.findMany({ where: { id: { in: reviews.map((row) => row.providerId) } }, select: { id: true, fullName: true } });
    const appointments = await this.prisma.appointment.findMany({ where: { id: { in: reviews.map((row) => row.appointmentId) } }, select: { id: true, startsAt: true } });
    const name = new Map(providers.map((row) => [row.id, row.fullName]));
    const when = new Map(appointments.map((row) => [row.id, row.startsAt]));
    return reviews.map(({ repliedById: _repliedBy, handledAt: _handledAt, ...row }) => ({ ...row, providerName: name.get(row.providerId) ?? null, visitAt: when.get(row.appointmentId) ?? null }));
  }

  async submitReview(id: string, input: { rating: number; comment?: string }, user: AuthenticatedUser) {
    const patient = await this.ownPatient(user);
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) throw new BadRequestException("Choose 1 to 5 stars.");
    const review = await this.prisma.review.findFirst({ where: { id, organizationId: user.organizationId, patientId: patient.id } });
    if (!review) throw new NotFoundException("Review not found.");
    if (review.status === "COMPLETED") throw new BadRequestException("You've already rated this visit. Thank you!");
    await this.prisma.review.update({ where: { id }, data: { rating: input.rating, comment: input.comment?.trim().slice(0, 2000) || null, status: "COMPLETED", completedAt: new Date() } });
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { publicReviewUrl: true } });
    if (input.rating <= 2) {
      await this.notifications.notifyRoles(user.organizationId, [UserRole.ADMIN], {
        type: "LOW_RATING",
        title: `A patient rated a visit ${input.rating} star${input.rating === 1 ? "" : "s"}`,
        body: input.comment?.slice(0, 140),
        link: "/dashboard/reviews",
      });
    }
    // Happy patients may be invited to leave a public review; the private rating stays in MedSync either way.
    return { thanks: true, publicReviewUrl: input.rating >= 4 ? org.publicReviewUrl : null };
  }

  async reviewSummary(user: AuthenticatedUser) {
    const [completed, requested] = await Promise.all([
      this.prisma.review.findMany({ where: { organizationId: user.organizationId, status: "COMPLETED" }, orderBy: { completedAt: "desc" } }),
      this.prisma.review.count({ where: { organizationId: user.organizationId } }),
    ]);
    const providers = await this.prisma.provider.findMany({ where: { organizationId: user.organizationId }, select: { id: true, fullName: true } });
    const average = (rows: typeof completed) => (rows.length ? Math.round((rows.reduce((total, row) => total + (row.rating ?? 0), 0) / rows.length) * 10) / 10 : null);
    return {
      average: average(completed),
      count: completed.length,
      responseRate: requested ? Math.round((completed.length / requested) * 100) : null,
      distribution: [5, 4, 3, 2, 1].map((stars) => ({ stars, count: completed.filter((row) => row.rating === stars).length })),
      byProvider: providers
        .map((provider) => {
          const rows = completed.filter((row) => row.providerId === provider.id);
          return { providerId: provider.id, name: provider.fullName, average: average(rows), count: rows.length };
        })
        .filter((row) => row.count > 0)
        .sort((a, b) => (b.average ?? 0) - (a.average ?? 0)),
      needsAttention: completed.filter((row) => (row.rating ?? 5) <= 2 && !row.handledAt).length,
      recent: completed.filter((row) => row.comment || (row.rating ?? 5) <= 2).slice(0, 100).map((row) => ({
        id: row.id,
        patientId: row.patientId,
        staffReply: row.staffReply,
        repliedAt: row.repliedAt,
        handledAt: row.handledAt,
        rating: row.rating,
        comment: row.comment,
        completedAt: row.completedAt,
        provider: providers.find((provider) => provider.id === row.providerId)?.fullName ?? null,
      })),
    };
  }

  /** Replies to the patient and/or marks the rating as handled (or not). */
  async respondToReview(id: string, input: { reply?: string; handled?: boolean }, user: AuthenticatedUser, ipAddress?: string) {
    const review = await this.prisma.review.findFirst({ where: { id, organizationId: user.organizationId, status: "COMPLETED" } });
    if (!review) throw new NotFoundException("Rating not found.");
    const reply = input.reply?.trim();
    if (reply && review.staffReply) throw new BadRequestException("A reply was already sent, so it can't be changed.");
    if (!reply && input.handled === undefined) throw new BadRequestException("Write a reply, or mark the rating as handled.");
    const handled = input.handled ?? Boolean(reply);
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.review.updateMany({
        where: { id, organizationId: user.organizationId, ...(reply ? { staffReply: null } : {}) },
        data: {
          ...(reply ? { staffReply: reply.slice(0, 2000), repliedAt: new Date(), repliedById: user.id } : {}),
          handledAt: handled ? (review.handledAt ?? new Date()) : null,
        },
      });
      if (changed.count !== 1) throw new BadRequestException("Someone just replied to this rating.");
      await recordAudit(tx, user, reply ? "REVIEW_REPLIED" : handled ? "REVIEW_HANDLED" : "REVIEW_REOPENED", "Review", id, { ipAddress });
    });
    if (reply) {
      const patient = await this.prisma.patient.findFirst({ where: { id: review.patientId, organizationId: user.organizationId }, select: { userId: true } });
      if (patient?.userId) {
        await this.notifications.notifyUser(user.organizationId, patient.userId, {
          type: "REVIEW_REPLY", title: "The practice replied to your visit rating", link: "/dashboard/patient/reviews",
        });
      }
    }
    return this.reviewSummary(user);
  }

  private async ownPatient(user: AuthenticatedUser) {
    if (user.role !== UserRole.PATIENT) throw new ForbiddenException("This view is for patients.");
    const patient = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Your portal account isn't linked to a patient record yet. Contact the practice.");
    return patient;
  }
}
