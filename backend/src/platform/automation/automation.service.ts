// API › Platform › automation · business logic (service) · used by: Admin › Automations
// What it does: Runs the built-in automations.
import { ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { AppointmentStatus, ClaimStatus, EligibilityStatus, EncounterStatus, OrganizationStatus, Prisma, UserRole, UserStatus } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../common/audit";
import { runAsDemo } from "../common/demo-mode";
import { addDays as addLocalDays, zonedDayRange, zonedParts } from "../common/zoned-time";
import { addDays, EDITABLE_CLAIM_STATUSES } from "../../revenue-cycle/billing/billing-rules";
import { AutopayService } from "../../revenue-cycle/billing/autopay.service";
import { ClaimService } from "../../revenue-cycle/billing/claim.service";
import { CasesService } from "../../practice-operations/cases/cases.service";
import { CustomReportsService } from "../../practice-operations/cases/custom-reports.service";
import { MailService } from "../mail/mail.service";
import { SmsService } from "../sms/sms.service";
import { CareService } from "../../practice-operations/practice/care.service";
import { SalesService } from "../../revenue-cycle/sales/sales.service";
import { claimFinancials } from "../../revenue-cycle/billing/claim-scrubber";
import { NotificationService } from "../notifications/notification.service";
import { moneyFor } from "../common/currency";
import { PrismaService } from "../prisma/prisma.service";
import { AUTOMATIONS, AutomationDefinition, AutomationKey, automationDefinition, describeCadence } from "./automations";

type Organization = { id: string; timezone: string };
type JobResult = { items: number; summary: string };

const DAY = 86_400_000;
const SCHEDULER_LEASE = "automation-scheduler";
/** Longer than any single pass should take; a crashed instance's lease expires. */
const SCHEDULER_LEASE_MS = 9 * 60_000;
const JOB_LEASE_MS = 15 * 60_000;
const ELIGIBILITY_FRESH_DAYS = 30;

const daysUntil = (when: Date, now: Date) => Math.floor((when.getTime() - now.getTime()) / DAY);

/**
 * Runs the built-in automations. A cron tick every ten minutes runs whatever is
 * due for each organization; a database lease makes sure only one API instance
 * does so at a time, and markers make every reminder fire only once.
 */
@Injectable()
export class AutomationService {
  private readonly logger = new Logger(AutomationService.name);
  private readonly instance = randomUUID();

  constructor(
    private readonly prisma: PrismaService,
    private readonly claims: ClaimService,
    private readonly notifications: NotificationService,
    private readonly mail: MailService,
    private readonly care: CareService,
    private readonly sales: SalesService,
    private readonly sms: SmsService,
    private readonly autopay: AutopayService,
    private readonly cases: CasesService,
    private readonly reports: CustomReportsService,
  ) {}

  /* ---------- Settings and history ---------- */

  async list(user: AuthenticatedUser) {
    const [settings, runs] = await Promise.all([
      this.prisma.automationSetting.findMany({ where: { organizationId: user.organizationId } }),
      this.prisma.automationRun.findMany({
        where: { organizationId: user.organizationId },
        orderBy: { startedAt: "desc" },
        distinct: ["key"],
      }),
    ]);
    return AUTOMATIONS.map((automation) => {
      const setting = settings.find((row) => row.key === automation.key);
      return {
        key: automation.key,
        name: automation.name,
        description: automation.description,
        effect: automation.effect,
        schedule: describeCadence(automation.cadence),
        enabled: setting?.enabled ?? automation.defaultEnabled,
        defaultEnabled: automation.defaultEnabled,
        lastRun: runs.find((run) => run.key === automation.key) ?? null,
      };
    });
  }

  async history(user: AuthenticatedUser, key?: string) {
    return this.prisma.automationRun.findMany({
      where: { organizationId: user.organizationId, ...(key ? { key } : {}) },
      orderBy: { startedAt: "desc" },
      take: 50,
    });
  }

  async setEnabled(key: string, enabled: boolean, user: AuthenticatedUser, ipAddress?: string) {
    const automation = automationDefinition(key);
    if (!automation) throw new NotFoundException("Automation not found.");
    await this.prisma.$transaction(async (tx) => {
      await tx.automationSetting.upsert({
        where: { organizationId_key: { organizationId: user.organizationId, key } },
        create: { organizationId: user.organizationId, key, enabled },
        update: { enabled },
      });
      await recordAudit(tx, user, "AUTOMATION_SETTING_UPDATED", "Automation", key, { details: { enabled }, ipAddress });
    });
    return (await this.list(user)).find((row) => row.key === key);
  }

  /** "Run now" from the admin page. Runs even when the automation is switched off. */
  async runNow(key: string, user: AuthenticatedUser, ipAddress?: string) {
    const automation = automationDefinition(key);
    if (!automation) throw new NotFoundException("Automation not found.");
    const organization = await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { id: true, timezone: true } });
    if (!organization) throw new NotFoundException("Organization not found.");
    const run = await this.execute(automation, organization, "MANUAL", user.id);
    if (!run) throw new ConflictException("This automation is already running. Try again in a few minutes.");
    await recordAudit(this.prisma, user, "AUTOMATION_RUN_STARTED", "Automation", key, { details: { runId: run.id, status: run.status }, ipAddress });
    return run;
  }

  /* ---------- Scheduler ---------- */

  @Cron("0 */10 * * * *", { name: "automations" })
  async tick() {
    if (process.env.AUTOMATIONS_SCHEDULER === "off") return;
    if (!(await this.acquire(SCHEDULER_LEASE, SCHEDULER_LEASE_MS))) return;
    try {
      await this.runDue(new Date());
    } catch (error) {
      this.logger.error(`Automation pass failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      await this.release(SCHEDULER_LEASE);
    }
  }

  /** Runs every enabled automation that is due, for every active organization. */
  async runDue(now: Date) {
    const organizations = await this.prisma.organization.findMany({ where: { status: OrganizationStatus.ACTIVE }, select: { id: true, timezone: true, isPublicDemo: true } });
    for (const { isPublicDemo, ...organization } of organizations) {
      const settings = await this.prisma.automationSetting.findMany({ where: { organizationId: organization.id } });
      for (const automation of AUTOMATIONS) {
        const enabled = settings.find((row) => row.key === automation.key)?.enabled ?? automation.defaultEnabled;
        // The public demo hospital's runs never email or text anyone.
        if (enabled && (await this.isDue(automation, organization, now))) await runAsDemo(isPublicDemo, () => this.execute(automation, organization, "SCHEDULED", null));
      }
    }
  }

  private async isDue(automation: AutomationDefinition, organization: Organization, now: Date): Promise<boolean> {
    const last = await this.prisma.automationRun.findFirst({
      where: { organizationId: organization.id, key: automation.key, trigger: "SCHEDULED" },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true },
    });
    if (automation.cadence.type === "hourly") return !last || now.getTime() - last.startedAt.getTime() >= 55 * 60_000;
    const local = zonedParts(now, organization.timezone);
    if (local.minutes < automation.cadence.hour * 60) return false;
    return !last || zonedParts(last.startedAt, organization.timezone).date !== local.date;
  }

  /** Runs one automation for one organization and records the run. Null when another run holds the lease. */
  private async execute(automation: AutomationDefinition, organization: Organization, trigger: "SCHEDULED" | "MANUAL", userId: string | null) {
    const lease = `${organization.id}:${automation.key}`;
    if (!(await this.acquire(lease, JOB_LEASE_MS))) return null;
    const run = await this.prisma.automationRun.create({
      data: { organizationId: organization.id, key: automation.key, trigger, status: "RUNNING", triggeredById: userId },
    });
    try {
      const result = await this.perform(automation.key, organization, new Date());
      return await this.prisma.automationRun.update({
        where: { id: run.id },
        data: { status: "SUCCESS", itemsAffected: result.items, summary: result.summary, finishedAt: new Date() },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`${automation.key} failed for ${organization.id}: ${message}`);
      return await this.prisma.automationRun.update({
        where: { id: run.id },
        data: { status: "FAILED", error: message.slice(0, 500), finishedAt: new Date() },
      });
    } finally {
      await this.release(lease);
    }
  }

  private perform(key: AutomationKey, organization: Organization, now: Date): Promise<JobResult> {
    switch (key) {
      case "CLAIM_RECHECK":
        return this.claimRecheck(organization);
      case "FILING_DEADLINE_ALERTS":
        return this.filingDeadlines(organization, now);
      case "APPEAL_DEADLINE_REMINDERS":
        return this.appealDeadlines(organization, now);
      case "ELIGIBILITY_REMINDERS":
        return this.eligibility(organization, now);
      case "UNSIGNED_NOTE_REMINDERS":
        return this.unsignedNotes(organization, now);
      case "DENIAL_AUTO_ASSIGN":
        return this.assignDenials(organization);
      case "APPOINTMENT_REMINDERS":
        return this.appointmentReminders(organization, now);
      case "REVIEW_REQUESTS":
        return this.care.requestReviews(organization.id);
      case "MEMBERSHIP_DUES":
        return this.sales.runMembershipDues(organization.id, now);
      case "BALANCE_REMINDERS":
        return this.balanceReminders(organization, now);
      case "AUTOPAY":
        return this.autopay.run(organization.id, now);
      case "CASE_REMINDERS":
        return this.cases.remindOverdue(organization.id);
      case "REPORT_REMINDERS":
        return this.reports.remind(organization.id, now);
      case "RETURN_VISIT_REMINDERS":
        return this.returnVisits(organization, now);
    }
  }

  /* ---------- Lease (works through connection poolers: a row, not a session lock) ---------- */

  private async acquire(key: string, ms: number): Promise<boolean> {
    const now = new Date();
    const until = new Date(now.getTime() + ms);
    const taken = await this.prisma.jobLease.updateMany({ where: { key, lockedUntil: { lt: now } }, data: { holder: this.instance, lockedUntil: until } });
    if (taken.count === 1) return true;
    try {
      await this.prisma.jobLease.create({ data: { key, holder: this.instance, lockedUntil: until } });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false; // Someone else holds it.
      throw error;
    }
  }

  private async release(key: string) {
    await this.prisma.jobLease.updateMany({ where: { key, holder: this.instance }, data: { lockedUntil: new Date(0) } });
  }

  /** Marks something as handled; false when it already was (so the caller skips it). */
  private async mark(organizationId: string, key: AutomationKey, entityId: string, marker: string): Promise<boolean> {
    try {
      await this.prisma.automationMarker.create({ data: { organizationId, key, entityId, marker } });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
      throw error;
    }
  }

  private async marked(organizationId: string, key: AutomationKey, entityId: string, marker: string) {
    return (await this.prisma.automationMarker.count({ where: { organizationId, key, entityId, marker } })) > 0;
  }

  /** Notifies the assignee when there is an active one, otherwise everyone with the role. */
  private async notifyOwner(organizationId: string, assigneeId: string | null, role: UserRole, input: Parameters<NotificationService["notifyUser"]>[2]) {
    if (assigneeId) {
      const assignee = await this.prisma.user.findFirst({ where: { id: assigneeId, organizationId, status: UserStatus.ACTIVE }, select: { id: true } });
      if (assignee) return this.notifications.notifyUser(organizationId, assignee.id, input);
    }
    return this.notifications.notifyRoles(organizationId, [role], input);
  }

  /** Thresholds crossed (days left at or below) that haven't been announced yet; all crossed ones are then marked. */
  private async newlyCrossed(organizationId: string, key: AutomationKey, entityId: string, left: number, thresholds: number[]) {
    const crossed = thresholds.filter((threshold) => left <= threshold);
    let fresh = false;
    for (const threshold of crossed) if (!(await this.marked(organizationId, key, entityId, `${threshold}d`))) fresh = true;
    if (fresh) for (const threshold of crossed) await this.mark(organizationId, key, entityId, `${threshold}d`);
    return fresh;
  }

  /* ---------- The automations ---------- */

  /** Only a month-long window, so turning this on never messages everyone from years ago. */
  private async returnVisits(organization: Organization, now: Date): Promise<JobResult> {
    const newest = new Date(now.getTime() - 182 * DAY);
    const oldest = new Date(now.getTime() - 213 * DAY);
    const visits = await this.prisma.appointment.findMany({
      where: {
        organizationId: organization.id,
        status: AppointmentStatus.COMPLETED,
        startsAt: { gte: oldest, lt: newest },
        patient: {
          status: "ACTIVE",
          mergedIntoId: null,
          userId: { not: null },
          // No later visit, past or booked, unless it was cancelled or missed.
          appointments: { none: { startsAt: { gte: newest }, status: { notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW] } } },
        },
      },
      orderBy: { startsAt: "desc" },
      distinct: ["patientId"],
      select: { id: true, patient: { select: { userId: true } } },
    });
    let sent = 0;
    for (const visit of visits) {
      if (!(await this.mark(organization.id, "RETURN_VISIT_REMINDERS", visit.id, "sent"))) continue;
      await this.notifications.notifyUser(organization.id, visit.patient.userId!, {
        type: "RETURN_VISIT",
        title: "It's been a while since your last visit",
        body: "If you'd like to come back, you can book a time here.",
        link: "/dashboard/appointments",
      });
      sent += 1;
    }
    return { items: sent, summary: sent ? `Invited ${sent} patient${sent === 1 ? "" : "s"} to book again.` : "No patients to remind." };
  }

  private async claimRecheck(organization: Organization): Promise<JobResult> {
    const { checked, changed } = await this.claims.recheckOpenClaims(organization.id);
    return { items: checked, summary: `Re-checked ${checked} unsubmitted claim${checked === 1 ? "" : "s"}; ${changed} changed status.` };
  }

  private async filingDeadlines(organization: Organization, now: Date): Promise<JobResult> {
    const claims = await this.prisma.claim.findMany({
      where: { organizationId: organization.id, status: { in: [...EDITABLE_CLAIM_STATUSES, ClaimStatus.REJECTED] }, payerId: { not: null } },
      select: { id: true, claimNumber: true, serviceDate: true, payerName: true, assignedToId: true, payer: { select: { timelyFilingDays: true } } },
    });
    let sent = 0;
    for (const claim of claims) {
      if (!claim.payer) continue;
      const left = daysUntil(addDays(claim.serviceDate, claim.payer.timelyFilingDays), now);
      if (left < 0 || left > 30) continue;
      if (!(await this.newlyCrossed(organization.id, "FILING_DEADLINE_ALERTS", claim.id, left, [30, 14, 7]))) continue;
      await this.notifyOwner(organization.id, claim.assignedToId, UserRole.BILLING_SPECIALIST, {
        type: "CLAIM_FILING_DEADLINE",
        title: `Claim ${claim.claimNumber}: ${left} day${left === 1 ? "" : "s"} left to file`,
        body: `${claim.payerName}'s filing deadline is approaching. Submit it or fix what's blocking it.`,
        link: `/dashboard/billing/claims/${claim.id}`,
      });
      sent += 1;
    }
    return { items: sent, summary: sent ? `Sent ${sent} filing-deadline alert${sent === 1 ? "" : "s"}.` : "No claims crossed a deadline threshold." };
  }

  private async appealDeadlines(organization: Organization, now: Date): Promise<JobResult> {
    const denials = await this.prisma.denial.findMany({
      where: { organizationId: organization.id, resolvedAt: null, appealDueAt: { not: null } },
      select: { id: true, appealDueAt: true, assignedToId: true, claim: { select: { claimNumber: true } } },
    });
    let sent = 0;
    for (const denial of denials) {
      const left = daysUntil(denial.appealDueAt!, now);
      if (left < 0 || left > 14) continue;
      if (!(await this.newlyCrossed(organization.id, "APPEAL_DEADLINE_REMINDERS", denial.id, left, [14, 7, 3]))) continue;
      await this.notifyOwner(organization.id, denial.assignedToId, UserRole.BILLING_SPECIALIST, {
        type: "APPEAL_DEADLINE",
        title: `Appeal for claim ${denial.claim.claimNumber} due in ${left} day${left === 1 ? "" : "s"}`,
        link: "/dashboard/billing/denials",
      });
      sent += 1;
    }
    return { items: sent, summary: sent ? `Sent ${sent} appeal-deadline reminder${sent === 1 ? "" : "s"}.` : "No appeal deadlines crossed a reminder threshold." };
  }

  private async eligibility(organization: Organization, now: Date): Promise<JobResult> {
    const today = zonedParts(now, organization.timezone).date;
    const horizon = zonedDayRange(addLocalDays(today, 2), organization.timezone).end;
    const visits = await this.prisma.appointment.findMany({
      where: { organizationId: organization.id, startsAt: { gte: now, lt: horizon }, status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED] } },
      select: {
        patient: {
          select: {
            policies: { where: { isPrimary: true }, take: 1, select: { eligibilityStatus: true, eligibilityChecks: { orderBy: { checkedAt: "desc" }, take: 1, select: { checkedAt: true } } } },
          },
        },
      },
    });
    const needing = visits.filter(({ patient }) => {
      const policy = patient.policies[0];
      if (!policy) return false;
      const checkedAt = policy.eligibilityChecks[0]?.checkedAt;
      return !(policy.eligibilityStatus === EligibilityStatus.VERIFIED_ACTIVE && checkedAt && now.getTime() - checkedAt.getTime() <= ELIGIBILITY_FRESH_DAYS * DAY);
    }).length;
    if (!needing) return { items: 0, summary: "Every upcoming visit's insurance is verified." };
    if (!(await this.mark(organization.id, "ELIGIBILITY_REMINDERS", organization.id, today))) return { items: 0, summary: "Today's reminder was already sent." };
    await this.notifications.notifyRoles(organization.id, [UserRole.RECEPTIONIST], {
      type: "ELIGIBILITY_REMINDER",
      title: `${needing} upcoming visit${needing === 1 ? " needs" : "s need"} insurance verified`,
      body: "Visits in the next two days with unverified or out-of-date eligibility. They're listed in My work.",
      link: "/dashboard/work",
    });
    return { items: needing, summary: `Reminded the front desk about ${needing} visit${needing === 1 ? "" : "s"}.` };
  }

  private async unsignedNotes(organization: Organization, now: Date): Promise<JobResult> {
    const drafts = await this.prisma.encounter.findMany({
      where: { organizationId: organization.id, status: EncounterStatus.OPEN, serviceAt: { lt: new Date(now.getTime() - 3 * DAY) } },
      select: { id: true, serviceAt: true, patient: { select: { firstName: true, lastName: true } }, provider: { select: { userId: true } } },
    });
    let sent = 0;
    for (const draft of drafts) {
      if (!draft.provider.userId) continue;
      const age = Math.floor((now.getTime() - draft.serviceAt.getTime()) / DAY);
      const marker = age >= 7 ? "7d" : "72h";
      if (!(await this.mark(organization.id, "UNSIGNED_NOTE_REMINDERS", draft.id, marker))) continue;
      // Patient names stay out of notification text; the link opens the note.
      await this.notifications.notifyUser(organization.id, draft.provider.userId, {
        type: "NOTE_UNSIGNED",
        title: `A visit note from ${age} days ago is still unsigned`,
        body: "Sign it so coding and billing can continue.",
        link: `/dashboard/encounters/${draft.id}`,
      });
      sent += 1;
    }
    return { items: sent, summary: sent ? `Reminded clinicians about ${sent} unsigned note${sent === 1 ? "" : "s"}.` : "No new unsigned-note reminders were due." };
  }

  private async assignDenials(organization: Organization): Promise<JobResult> {
    const [unassigned, staff] = await Promise.all([
      this.prisma.denial.findMany({
        where: { organizationId: organization.id, resolvedAt: null, assignedToId: null },
        orderBy: [{ appealDueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
        select: { id: true, claim: { select: { claimNumber: true } } },
      }),
      this.prisma.user.findMany({
        where: { organizationId: organization.id, role: UserRole.BILLING_SPECIALIST, status: UserStatus.ACTIVE },
        select: { id: true, _count: { select: { assignedDenials: { where: { resolvedAt: null } } } } },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    if (!unassigned.length) return { items: 0, summary: "No unassigned open denials." };
    if (!staff.length) return { items: 0, summary: "No active billing specialists to assign denials to." };
    const load = new Map(staff.map((person) => [person.id, person._count.assignedDenials]));
    for (const denial of unassigned) {
      const [assigneeId] = [...load.entries()].sort((a, b) => a[1] - b[1])[0];
      // Only assign if still unassigned: someone may have picked it up meanwhile.
      const updated = await this.prisma.denial.updateMany({ where: { id: denial.id, assignedToId: null }, data: { assignedToId: assigneeId } });
      if (!updated.count) continue;
      load.set(assigneeId, load.get(assigneeId)! + 1);
      await this.prisma.auditEvent.create({
        data: { organizationId: organization.id, actorUserId: null, action: "DENIAL_AUTO_ASSIGNED", entityType: "Denial", entityId: denial.id, details: { assignedToId: assigneeId } },
      });
      await this.notifications.notifyUser(organization.id, assigneeId, {
        type: "DENIAL_ASSIGNED",
        title: `Denial on claim ${denial.claim.claimNumber} was assigned to you`,
        link: "/dashboard/billing/denials",
      });
    }
    return { items: unassigned.length, summary: `Assigned ${unassigned.length} denial${unassigned.length === 1 ? "" : "s"} across ${staff.length} billing specialist${staff.length === 1 ? "" : "s"}.` };
  }

  /**
   * Reminds patients what they owe: insurance balances (from their latest issued
   * statement, at 7 days before due, on the due date and 14 days after) and unpaid
   * desk sales (7 and 21 days after the sale). Each reminder fires once.
   */
  private async balanceReminders(organization: Organization, now: Date): Promise<JobResult> {
    const [statements, saleBalances, practice] = await Promise.all([
      this.prisma.patientStatement.findMany({
        where: { organizationId: organization.id, status: "ISSUED", dueDate: { gte: new Date(now.getTime() - 30 * DAY) } },
        orderBy: { statementDate: "desc" },
        select: { id: true, patientId: true, dueDate: true },
      }),
      this.sales.openSaleBalances(organization.id),
      this.prisma.organization.findUniqueOrThrow({ where: { id: organization.id }, select: { name: true, phone: true } }),
    ]);
    const latest = new Map<string, { id: string; dueDate: Date }>();
    for (const statement of statements) if (!latest.has(statement.patientId)) latest.set(statement.patientId, statement);

    type Due = { marker: string; entityId: string; reason: string };
    const due = new Map<string, Due>();
    for (const [patientId, statement] of latest) {
      const days = Math.floor((now.getTime() - statement.dueDate.getTime()) / DAY);
      const step = days >= 14 ? "overdue14" : days >= 0 ? "due" : days >= -7 ? "soon" : null;
      if (step) due.set(patientId, { marker: step, entityId: statement.id, reason: step === "soon" ? "is due in a few days" : step === "due" ? "is due now" : "is overdue" });
    }
    for (const [patientId, entry] of saleBalances) {
      if (due.has(patientId)) continue;
      const days = Math.floor((now.getTime() - entry.oldest.getTime()) / DAY);
      const step = days >= 21 ? "sale21" : days >= 7 ? "sale7" : null;
      if (step) due.set(patientId, { marker: `${step}:${entry.oldest.toISOString().slice(0, 10)}`, entityId: patientId, reason: "is waiting to be paid" });
    }
    if (!due.size) return { items: 0, summary: "No balance reminders were due." };

    const patients = await this.prisma.patient.findMany({
      where: { organizationId: organization.id, id: { in: [...due.keys()] }, collectionsStatus: null, paymentPlans: { none: { status: "ACTIVE" } } },
      select: {
        id: true, firstName: true, userId: true, email: true,
        claims: {
          where: { status: { not: ClaimStatus.CLOSED } },
          select: {
            billedAmount: true, transferredToSecondary: true,
            allocations: { select: { amount: true, adjustment: true, patientResponsibility: true, payment: { select: { source: true, status: true } } } },
            refunds: { select: { amount: true, status: true } },
          },
        },
      },
    });
    const emailOn = this.mail.isConfigured();
    let sent = 0;
    for (const patient of patients) {
      const plan = due.get(patient.id)!;
      const insurance = patient.claims.reduce(
        (total, claim) => total.plus(claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary).patientBalance),
        new Prisma.Decimal(0),
      );
      const desk = saleBalances.get(patient.id)?.owed ?? new Prisma.Decimal(0);
      const owed = Prisma.Decimal.max(insurance, 0).plus(desk);
      if (owed.lte(0)) continue;
      if (!patient.userId && !(emailOn && patient.email)) continue;
      if (!(await this.mark(organization.id, "BALANCE_REMINDERS", plan.entityId, plan.marker))) continue;
      const total = await moneyFor(this.prisma, organization.id, owed);
      if (patient.userId) {
        await this.notifications.notifyUser(organization.id, patient.userId, {
          type: "BALANCE_REMINDER",
          title: `Your balance of ${total} ${plan.reason}`,
          body: "See the details and ways to pay under Statements & Payments, or call the practice. Ask us about a payment plan if that helps.",
          link: "/dashboard/patient/billing",
        });
      }
      if (emailOn && patient.email) {
        const text = [
          `Hi ${patient.firstName},`,
          "",
          `Your balance of ${total} with ${practice.name} ${plan.reason}.`,
          "You can see the details in the patient portal under Statements & Payments.",
          `To pay, or to ask about a payment plan, call ${practice.phone ?? "the practice"} or pay at your next visit.`,
        ].join("\n");
        try {
          await this.mail.send({
            to: patient.email,
            subject: `Your balance with ${practice.name}`,
            text,
            html: text.split("\n").map((line) => (line ? `<p>${escapeHtml(line)}</p>` : "")).join(""),
          });
        } catch (error) {
          this.logger.warn(`Balance reminder email failed for patient ${patient.id}: ${String(error)}`);
        }
      }
      sent += 1;
    }
    return { items: sent, summary: sent ? `Reminded ${sent} patient${sent === 1 ? "" : "s"} about a balance.` : "No balance reminders were due." }
  }

  private async appointmentReminders(organization: Organization, now: Date): Promise<JobResult> {
    const appointments = await this.prisma.appointment.findMany({
      where: {
        organizationId: organization.id,
        startsAt: { gte: now, lt: new Date(now.getTime() + DAY) },
        status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED] },
        patient: { OR: [{ userId: { not: null } }, { email: { not: null } }, { smsOptIn: true, phone: { not: null } }] },
      },
      select: {
        id: true, startsAt: true, location: true,
        patient: { select: { id: true, userId: true, email: true, phone: true, smsOptIn: true, firstName: true, formSubmissions: { where: { status: "SENT" }, select: { id: true } } } },
        provider: { select: { fullName: true } },
      },
    });
    const emailOn = this.mail.isConfigured();
    const smsOn = await this.sms.isConfigured(organization.id);
    let texted = 0;
    const practice = await this.prisma.organization.findUniqueOrThrow({ where: { id: organization.id }, select: { name: true, phone: true } });
    let sent = 0;
    let emailed = 0;
    for (const appointment of appointments) {
      if (!(await this.mark(organization.id, "APPOINTMENT_REMINDERS", appointment.id, "24h"))) continue;
      const when = new Intl.DateTimeFormat("en-US", { timeZone: organization.timezone, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(appointment.startsAt);
      const forms = appointment.patient.formSubmissions.length;
      const formsLine = forms ? ` You have ${forms} form${forms === 1 ? "" : "s"} to complete before your visit.` : "";
      if (appointment.patient.userId) {
        await this.notifications.notifyUser(organization.id, appointment.patient.userId, {
          type: "APPOINTMENT_REMINDER",
          title: `Reminder: your visit with ${appointment.provider.fullName} is ${when}`,
          body: `Need to change it? Use Appointments in the portal or call the practice.${formsLine}`,
          link: forms ? "/dashboard/patient/forms" : "/dashboard/appointments",
        });
      }
      if (emailOn && appointment.patient.email) {
        const text = [
          `Hi ${appointment.patient.firstName},`,
          "",
          `This is a reminder of your visit with ${appointment.provider.fullName} at ${practice.name} on ${when}.`,
          appointment.location ? `Location: ${appointment.location}` : "",
          formsLine.trim(),
          "",
          `To change or cancel, sign in to the patient portal or call ${practice.phone ?? "the practice"}.`,
        ].filter((line, index, lines) => line !== "" || lines[index - 1] !== "").join("\n");
        try {
          await this.mail.send({
            to: appointment.patient.email,
            subject: `Reminder: your visit on ${when}`,
            text,
            html: text.split("\n").map((line) => (line ? `<p>${escapeHtml(line)}</p>` : "")).join(""),
          });
          emailed += 1;
        } catch (error) {
          this.logger.warn(`Reminder email failed for appointment ${appointment.id}: ${String(error)}`);
        }
      }
      // Texts carry the practice and time only (no provider or reason), and only with consent.
      if (smsOn && appointment.patient.smsOptIn && SmsService.toE164(appointment.patient.phone)) {
        try {
          await this.sms.send(
            organization.id,
            appointment.patient.phone!,
            `${practice.name}: reminder of your appointment ${when}.${practice.phone ? ` To change it, call ${practice.phone}.` : ""} Reply STOP to opt out.`,
          );
          texted += 1;
        } catch (error) {
          this.logger.warn(`Reminder text failed for appointment ${appointment.id}: ${String(error)}`);
        }
      }
      sent += 1;
    }
    return {
      items: sent,
      summary: sent
        ? `Reminded ${sent} patient${sent === 1 ? "" : "s"}${emailOn || smsOn ? ` (${[emailOn ? `${emailed} by email` : "", smsOn ? `${texted} by text` : ""].filter(Boolean).join(", ")})` : ""}.`
        : "No new reminders were due.",
    };
  }
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
