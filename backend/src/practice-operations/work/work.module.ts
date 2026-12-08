// API › Practice operations › work · module wiring · used by: all staff portals (My Work)
// What it does: Connects the work module's parts and holds its HTTP routes under /api/v1/work.
import { Controller, ForbiddenException, Get, Injectable, Module, UseGuards } from "@nestjs/common";
import { AppointmentStatus, ClaimStatus, CodingStatus, EligibilityStatus, EncounterStatus, PaymentStatus, UserRole } from "@prisma/client";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthModule } from "../../access/auth/auth.module";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { addDays, amount, EDITABLE_CLAIM_STATUSES, money } from "../../revenue-cycle/billing/billing-rules";
import { ClaimIssue } from "../../revenue-cycle/billing/claim-scrubber";
import { zonedDayRange, zonedParts, addDays as addLocalDays } from "../../platform/common/zoned-time";
import { EncounterModule } from "../../clinical-care/encounters/encounter.module";
import { EncounterService } from "../../clinical-care/encounters/encounter.service";
import { BusinessModule } from "../business/business.module";
import { TasksService } from "../business/tasks.service";
import { PrismaService } from "../../platform/prisma/prisma.service";

export type WorkPriority = "high" | "medium" | "low";

export type WorkItem = {
  id: string;
  /** Groups items in the UI, e.g. "Claims" or "Denials". */
  queue: string;
  title: string;
  detail: string;
  href: string;
  priority: WorkPriority;
  /** When it needs doing by (deadline, appointment time); null when open-ended. */
  dueAt: string | null;
  /** Dollars at stake, when relevant. */
  amount: string | null;
  assignedToMe: boolean;
  assignee: string | null;
};

const RANK: Record<WorkPriority, number> = { high: 0, medium: 1, low: 2 };
const P = Permission;
const S = ClaimStatus;
const DAY = 86_400_000;
/** Submitted claims with no payer response after this long need a follow-up. */
const FOLLOW_UP_AFTER_DAYS = 30;
const ELIGIBILITY_FRESH_DAYS = 30;

const personName = (person: { firstName: string | null; lastName: string | null } | null | undefined) =>
  person ? [person.firstName, person.lastName].filter(Boolean).join(" ") || null : null;

/**
 * "My work": one prioritized list of what needs doing, built from live records
 * the user's permissions cover. Nothing here is stored; every item links to the
 * page where the work happens.
 */
@Injectable()
export class WorkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encounters: EncounterService,
    private readonly tasks: TasksService,
  ) {}

  async forUser(user: AuthenticatedUser) {
    const has = (permission: Permission) => user.permissions.includes(permission);
    const organization = await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { timezone: true } });
    const timeZone = organization?.timezone ?? "America/New_York";
    const now = new Date();

    const groups = await Promise.all([
      has(P.ClaimsWrite) ? this.claims(user, now) : [],
      has(P.DenialsManage) ? this.denials(user, now) : [],
      has(P.PaymentsPost) ? this.payments(user, now) : [],
      has(P.CodingWrite) && user.role !== UserRole.DOCTOR ? this.coding(user) : [],
      user.role === UserRole.DOCTOR ? this.clinician(user, now) : [],
      user.role === UserRole.RECEPTIONIST ? this.frontDesk(user, now, timeZone) : [],
      has(P.UsersManage) ? this.administration(user, now) : [],
      this.staffTasks(user),
    ]);

    const items = groups
      .flat()
      .sort(
        (a, b) =>
          RANK[a.priority] - RANK[b.priority] ||
          (a.dueAt ?? "9999").localeCompare(b.dueAt ?? "9999") ||
          Number(b.amount ?? 0) - Number(a.amount ?? 0),
      )
      .slice(0, 300);
    return {
      generatedAt: now.toISOString(),
      timeZone,
      counts: {
        total: items.length,
        high: items.filter((item) => item.priority === "high").length,
        assignedToMe: items.filter((item) => item.assignedToMe).length,
      },
      items,
    };
  }

  /* ---------- Billing ---------- */

  private async claims(user: AuthenticatedUser, now: Date): Promise<WorkItem[]> {
    const canSubmit = user.permissions.includes(P.ClaimsSubmit);
    const claims = await this.prisma.claim.findMany({
      where: {
        organizationId: user.organizationId,
        OR: [
          { status: { in: [...EDITABLE_CLAIM_STATUSES, S.REJECTED] } },
          { status: { in: [S.SUBMITTED, S.ACKNOWLEDGED, S.IN_ADJUDICATION] }, submittedAt: { lt: new Date(now.getTime() - FOLLOW_UP_AFTER_DAYS * DAY) } },
        ],
      },
      select: {
        id: true, claimNumber: true, status: true, serviceDate: true, submittedAt: true, payerName: true, billedAmount: true, validationIssues: true, assignedToId: true,
        payer: { select: { timelyFilingDays: true } },
        patient: { select: { firstName: true, lastName: true } },
        assignedTo: { select: { firstName: true, lastName: true } },
      },
    });

    const items: WorkItem[] = [];
    for (const claim of claims) {
      const patient = `${claim.patient.firstName} ${claim.patient.lastName}`;
      const deadline = claim.payer ? addDays(claim.serviceDate, claim.payer.timelyFilingDays) : null;
      const daysLeft = deadline ? Math.floor((deadline.getTime() - now.getTime()) / DAY) : null;
      const urgent = daysLeft !== null && daysLeft <= 30;
      const base = {
        id: `claim-${claim.id}`,
        queue: "Claims",
        href: `/dashboard/billing/claims/${claim.id}`,
        amount: amount(money(claim.billedAmount)),
        assignedToMe: claim.assignedToId === user.id,
        assignee: personName(claim.assignedTo),
      };
      const filing = daysLeft === null ? "" : daysLeft < 0 ? " Filing deadline has passed." : ` ${daysLeft} day${daysLeft === 1 ? "" : "s"} left to file.`;
      const firstError = ((claim.validationIssues as ClaimIssue[] | null) ?? []).find((issue) => issue.level === "error");

      switch (claim.status) {
        case S.VALIDATION_FAILED:
          items.push({ ...base, title: `Fix claim ${claim.claimNumber}`, detail: `${patient} · ${claim.payerName}. ${firstError?.message ?? "It failed the claim checks."}${filing}`, priority: urgent ? "high" : "medium", dueAt: deadline?.toISOString() ?? null });
          break;
        case S.REJECTED:
          items.push({ ...base, title: `Correct rejected claim ${claim.claimNumber}`, detail: `${patient} · ${claim.payerName}. The payer rejected it; correct and resubmit.${filing}`, priority: "high", dueAt: deadline?.toISOString() ?? null });
          break;
        case S.READY_FOR_REVIEW:
          if (canSubmit) items.push({ ...base, title: `Review and approve claim ${claim.claimNumber}`, detail: `${patient} · ${claim.payerName}. Passed the claim checks.${filing}`, priority: urgent ? "high" : "medium", dueAt: deadline?.toISOString() ?? null });
          break;
        case S.APPROVED:
          if (canSubmit) items.push({ ...base, title: `Submit claim ${claim.claimNumber}`, detail: `${patient} · ${claim.payerName}. Approved and waiting to be submitted.${filing}`, priority: urgent ? "high" : "medium", dueAt: deadline?.toISOString() ?? null });
          break;
        case S.DRAFT:
        case S.CORRECTED:
          items.push({ ...base, title: `Finish claim ${claim.claimNumber}`, detail: `${patient} · ${claim.payerName}. Not checked yet.${filing}`, priority: urgent ? "high" : "low", dueAt: deadline?.toISOString() ?? null });
          break;
        default: {
          const waited = claim.submittedAt ? Math.floor((now.getTime() - claim.submittedAt.getTime()) / DAY) : 0;
          items.push({ ...base, title: `Follow up on claim ${claim.claimNumber}`, detail: `${patient} · ${claim.payerName}. Submitted ${waited} days ago with no payment or denial recorded.`, priority: waited > 60 ? "high" : "medium", dueAt: null });
        }
      }
    }
    return items;
  }

  private async denials(user: AuthenticatedUser, now: Date): Promise<WorkItem[]> {
    const denials = await this.prisma.denial.findMany({
      where: { organizationId: user.organizationId, resolvedAt: null },
      select: {
        id: true, reasonCode: true, groupCode: true, payerReason: true, deniedAmount: true, appealDueAt: true, appealStatus: true, assignedToId: true,
        assignedTo: { select: { firstName: true, lastName: true } },
        claim: { select: { id: true, claimNumber: true, payerName: true, patient: { select: { firstName: true, lastName: true } } } },
      },
    });
    return denials.map((denial) => {
      const code = denial.groupCode && denial.reasonCode ? `${denial.groupCode}-${denial.reasonCode}` : denial.reasonCode ?? "no code";
      const daysLeft = denial.appealDueAt ? Math.floor((denial.appealDueAt.getTime() - now.getTime()) / DAY) : null;
      const due = daysLeft === null ? "No appeal deadline recorded." : daysLeft < 0 ? "Appeal deadline has passed." : `Appeal due in ${daysLeft} day${daysLeft === 1 ? "" : "s"}.`;
      return {
        id: `denial-${denial.id}`,
        queue: "Denials",
        title: `Work denial on claim ${denial.claim.claimNumber} (${code})`,
        detail: `${denial.claim.patient.firstName} ${denial.claim.patient.lastName} · ${denial.claim.payerName}. ${denial.payerReason}. ${due}${denial.assignedToId ? "" : " Unassigned."}`,
        href: "/dashboard/billing/denials",
        priority: daysLeft !== null && daysLeft <= 14 ? "high" : "medium",
        dueAt: denial.appealDueAt?.toISOString() ?? null,
        amount: denial.deniedAmount ? amount(money(denial.deniedAmount)) : null,
        assignedToMe: denial.assignedToId === user.id,
        assignee: personName(denial.assignedTo),
      } satisfies WorkItem;
    });
  }

  private async payments(user: AuthenticatedUser, now: Date): Promise<WorkItem[]> {
    const payments = await this.prisma.payment.findMany({
      where: {
        organizationId: user.organizationId,
        OR: [
          { status: { in: [PaymentStatus.RECEIVED, PaymentStatus.EXCEPTION] } },
          { status: PaymentStatus.POSTED, reconciledAt: null, paymentDate: { lt: new Date(now.getTime() - 7 * DAY) } },
        ],
      },
      select: { id: true, reference: true, status: true, amount: true, paymentDate: true, payerName: true },
    });
    return payments.map((payment) => {
      const label = payment.reference ? `payment ${payment.reference}` : "a payment";
      const source = payment.payerName ?? "patient";
      const [title, detail, priority]: [string, string, WorkPriority] =
        payment.status === PaymentStatus.EXCEPTION
          ? [`Resolve ${label}`, `${source}. Marked as an exception during posting.`, "high"]
          : payment.status === PaymentStatus.RECEIVED
            ? [`Post ${label}`, `${source}. Received but not posted to claims yet.`, "medium"]
            : [`Reconcile ${label}`, `${source}. Posted more than a week ago and not matched to a deposit.`, "low"];
      return {
        id: `payment-${payment.id}`,
        queue: "Payments",
        title,
        detail,
        href: `/dashboard/billing/payments/${payment.id}`,
        priority,
        dueAt: null,
        amount: amount(money(payment.amount)),
        assignedToMe: false,
        assignee: null,
      };
    });
  }

  private async coding(user: AuthenticatedUser): Promise<WorkItem[]> {
    const canCharge = user.permissions.includes(P.ChargesWrite);
    const [encounters, uncharged] = await Promise.all([
      this.prisma.encounter.findMany({
        where: {
          organizationId: user.organizationId,
          status: { in: [EncounterStatus.SIGNED, EncounterStatus.AMENDED] },
          codingStatus: { in: [CodingStatus.READY_FOR_CODING, CodingStatus.IN_REVIEW, CodingStatus.QUERY_OPEN] },
        },
        select: { id: true, serviceAt: true, codingStatus: true, patient: { select: { firstName: true, lastName: true } }, provider: { select: { fullName: true } } },
        orderBy: { serviceAt: "asc" },
      }),
      canCharge
        ? this.prisma.encounter.findMany({
            where: { organizationId: user.organizationId, codingStatus: CodingStatus.CODED, claims: { none: { status: { not: S.CLOSED } } } },
            select: { id: true, serviceAt: true, patient: { select: { firstName: true, lastName: true } }, provider: { select: { fullName: true } } },
            orderBy: { serviceAt: "asc" },
          })
        : [],
    ]);
    const visit = (encounter: { serviceAt: Date; patient: { firstName: string; lastName: string }; provider: { fullName: string } }) =>
      `${encounter.patient.firstName} ${encounter.patient.lastName} · ${encounter.provider.fullName} · ${encounter.serviceAt.toISOString().slice(0, 10)}`;
    return [
      ...encounters.map((encounter) => ({
        id: `coding-${encounter.id}`,
        queue: "Coding",
        title: encounter.codingStatus === CodingStatus.QUERY_OPEN ? "Waiting on the clinician's answer" : encounter.codingStatus === CodingStatus.IN_REVIEW ? "Finish coding review" : "Code a signed visit",
        detail: visit(encounter),
        href: `/dashboard/encounters/${encounter.id}`,
        priority: (encounter.codingStatus === CodingStatus.QUERY_OPEN ? "low" : "medium") as WorkPriority,
        dueAt: null,
        amount: null,
        assignedToMe: false,
        assignee: null,
      })),
      ...uncharged.map((encounter) => ({
        id: `charge-${encounter.id}`,
        queue: "Charges",
        title: "Create the claim for a coded visit",
        detail: visit(encounter),
        href: "/dashboard/billing/charges",
        priority: "medium" as WorkPriority,
        dueAt: null,
        amount: null,
        assignedToMe: false,
        assignee: null,
      })),
    ];
  }

  /* ---------- Clinicians ---------- */

  private async clinician(user: AuthenticatedUser, now: Date): Promise<WorkItem[]> {
    let tasks: Awaited<ReturnType<EncounterService["attention"]>>;
    try {
      tasks = await this.encounters.attention(user);
    } catch {
      // A clinician account not yet linked to a provider has no documentation queue.
      return [];
    }
    const name = (patient: { firstName: string; lastName: string }) => `${patient.firstName} ${patient.lastName}`;
    return [
      ...tasks.drafts.map((draft) => ({
        id: `draft-${draft.id}`,
        queue: "Documentation",
        title: `Sign the note for ${name(draft.patient)}`,
        detail: `${draft.chiefComplaint ?? "Visit"} · ${draft.serviceAt.toISOString().slice(0, 10)}${draft.late ? " · more than 72 hours old" : ""}`,
        href: `/dashboard/encounters/${draft.id}`,
        priority: (draft.late ? "high" : "medium") as WorkPriority,
        dueAt: null,
        amount: null,
        assignedToMe: true,
        assignee: null,
      })),
      ...tasks.undocumentedVisits.map((visit) => ({
        id: `undocumented-${visit.id}`,
        queue: "Documentation",
        title: `Document the visit with ${name(visit.patient)}`,
        detail: `No note started · ${visit.startsAt.toISOString().slice(0, 10)}`,
        href: "/dashboard/encounters",
        priority: (now.getTime() - visit.startsAt.getTime() > DAY ? "high" : "medium") as WorkPriority,
        dueAt: null,
        amount: null,
        assignedToMe: true,
        assignee: null,
      })),
      ...tasks.openQueries.map((query) => ({
        id: `query-${query.id}`,
        queue: "Coder questions",
        title: `Answer a coder's question about ${name(query.encounter.patient)}`,
        detail: query.question.length > 140 ? `${query.question.slice(0, 140)}…` : query.question,
        href: `/dashboard/encounters/${query.encounter.id}`,
        priority: "medium" as WorkPriority,
        dueAt: null,
        amount: null,
        assignedToMe: true,
        assignee: null,
      })),
    ];
  }

  /* ---------- Front desk ---------- */

  private async frontDesk(user: AuthenticatedUser, now: Date, timeZone: string): Promise<WorkItem[]> {
    const today = zonedParts(now, timeZone).date;
    const horizon = zonedDayRange(addLocalDays(today, 2), timeZone).end;
    const time = (instant: Date) => new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", minute: "2-digit" }).format(instant);
    const [upcoming, late, followUps] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { organizationId: user.organizationId, startsAt: { gte: now, lt: horizon }, status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED] } },
        select: {
          id: true, startsAt: true,
          patient: {
            select: {
              id: true, firstName: true, lastName: true,
              policies: { where: { isPrimary: true }, take: 1, select: { eligibilityStatus: true, eligibilityChecks: { orderBy: { checkedAt: "desc" }, take: 1, select: { checkedAt: true } } } },
            },
          },
        },
        orderBy: { startsAt: "asc" },
      }),
      this.prisma.appointment.findMany({
        where: {
          organizationId: user.organizationId,
          startsAt: { gte: zonedDayRange(today, timeZone).start, lt: new Date(now.getTime() - 15 * 60_000) },
          status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED] },
        },
        select: { id: true, startsAt: true, patient: { select: { firstName: true, lastName: true } }, provider: { select: { fullName: true } } },
      }),
      this.prisma.followUp.findMany({
        where: { organizationId: user.organizationId, status: "OPEN", dueDate: { lte: new Date(`${addLocalDays(today, 14)}T00:00:00Z`) } },
        select: { id: true, dueDate: true, reason: true, patient: { select: { firstName: true, lastName: true } }, provider: { select: { fullName: true } } },
      }),
    ]);

    const items: WorkItem[] = [];
    for (const appointment of upcoming) {
      const policy = appointment.patient.policies[0];
      if (!policy) continue; // Self-pay: nothing to verify.
      const checkedAt = policy.eligibilityChecks[0]?.checkedAt;
      const fresh = policy.eligibilityStatus === EligibilityStatus.VERIFIED_ACTIVE && checkedAt && now.getTime() - checkedAt.getTime() <= ELIGIBILITY_FRESH_DAYS * DAY;
      if (fresh) continue;
      items.push({
        id: `eligibility-${appointment.id}`,
        queue: "Insurance",
        title: `Verify insurance for ${appointment.patient.firstName} ${appointment.patient.lastName}`,
        detail: `Visit ${time(appointment.startsAt)}. ${policy.eligibilityStatus === EligibilityStatus.VERIFIED_ACTIVE ? "Last verified more than 30 days ago." : "Not verified."}`,
        href: "/dashboard/eligibility",
        priority: appointment.startsAt.getTime() - now.getTime() < DAY ? "high" : "medium",
        dueAt: appointment.startsAt.toISOString(),
        amount: null,
        assignedToMe: false,
        assignee: null,
      });
    }
    for (const appointment of late) {
      items.push({
        id: `checkin-${appointment.id}`,
        queue: "Today's visits",
        title: `Check in or mark no-show: ${appointment.patient.firstName} ${appointment.patient.lastName}`,
        detail: `Booked for ${time(appointment.startsAt)} with ${appointment.provider.fullName}; still not checked in.`,
        href: "/dashboard/appointments",
        priority: "high",
        dueAt: appointment.startsAt.toISOString(),
        amount: null,
        assignedToMe: false,
        assignee: null,
      });
    }
    for (const followUp of followUps) {
      const overdue = followUp.dueDate.toISOString().slice(0, 10) < today;
      items.push({
        id: `followup-${followUp.id}`,
        queue: "Follow-ups",
        title: `Book a follow-up for ${followUp.patient.firstName} ${followUp.patient.lastName}`,
        detail: `${followUp.reason} · ${followUp.provider.fullName} · due ${followUp.dueDate.toISOString().slice(0, 10)}${overdue ? " (overdue)" : ""}`,
        href: "/dashboard/follow-ups",
        priority: overdue ? "high" : "medium",
        dueAt: followUp.dueDate.toISOString(),
        amount: null,
        assignedToMe: false,
        assignee: null,
      });
    }
    return items;
  }

  /* ---------- Tasks colleagues set ---------- */

  private async staffTasks(user: AuthenticatedUser): Promise<WorkItem[]> {
    const tasks = await this.tasks.openForWork(user);
    return tasks.map((task) => ({
      id: `task-${task.id}`,
      queue: "Tasks",
      title: task.title,
      detail: [
        task.createdBy.id === user.id ? "Your own task" : `From ${task.createdBy.name}`,
        task.patient ? task.patient.name : null,
        task.dueDate ? `due ${task.dueDate}${task.overdue ? " (overdue)" : ""}` : null,
      ].filter(Boolean).join(" · "),
      href: task.patient ? `/dashboard/patients/${task.patient.id}` : "/dashboard/tasks",
      priority: (task.overdue || task.priority === "HIGH" ? "high" : task.priority === "LOW" ? "low" : "medium") as WorkPriority,
      dueAt: task.dueDate ? `${task.dueDate}T23:59:59.000Z` : null,
      amount: null,
      assignedToMe: true,
      assignee: null,
    }));
  }

  /* ---------- Administrators ---------- */

  private async administration(user: AuthenticatedUser, now: Date): Promise<WorkItem[]> {
    const [locked, failed, integrations, neverSignedIn] = await Promise.all([
      this.prisma.user.findMany({ where: { organizationId: user.organizationId, lockedUntil: { gt: now } }, select: { id: true, email: true, firstName: true, lastName: true, lockedUntil: true } }),
      this.prisma.auditEvent.count({ where: { organizationId: user.organizationId, action: "AUTH_LOGIN_FAILED", createdAt: { gte: new Date(now.getTime() - DAY) } } }),
      this.prisma.integrationConnection.findMany({ where: { organizationId: user.organizationId, lastError: { not: null } }, select: { id: true, type: true, lastError: true } }),
      this.prisma.user.count({ where: { organizationId: user.organizationId, role: { not: UserRole.PATIENT }, lastLoginAt: null, createdAt: { lt: new Date(now.getTime() - 7 * DAY) } } }),
    ]);
    const items: WorkItem[] = locked.map((account) => ({
      id: `locked-${account.id}`,
      queue: "Accounts",
      title: `Account locked: ${personName(account) ?? account.email}`,
      detail: `${account.email} · locked after repeated failed sign-ins until ${account.lockedUntil!.toISOString().slice(11, 16)} UTC.`,
      href: "/dashboard/admin/users",
      priority: "high",
      dueAt: null,
      amount: null,
      assignedToMe: false,
      assignee: null,
    }));
    if (failed >= 10) {
      items.push({ id: "failed-logins", queue: "Security", title: `${failed} failed sign-ins in the last 24 hours`, detail: "Review the audit log for repeated attempts on one account.", href: "/dashboard/admin/audit-logs", priority: "medium", dueAt: null, amount: null, assignedToMe: false, assignee: null });
    }
    for (const integration of integrations) {
      items.push({ id: `integration-${integration.id}`, queue: "Integrations", title: `Integration error: ${integration.type}`, detail: integration.lastError ?? "", href: "/dashboard/admin/integrations", priority: "high", dueAt: null, amount: null, assignedToMe: false, assignee: null });
    }
    if (neverSignedIn) {
      items.push({ id: "never-signed-in", queue: "Accounts", title: `${neverSignedIn} staff account${neverSignedIn === 1 ? " has" : "s have"} never signed in`, detail: "Created more than a week ago. Resend the invitation or deactivate unused accounts.", href: "/dashboard/admin/users", priority: "low", dueAt: null, amount: null, assignedToMe: false, assignee: null });
    }
    return items;
  }
}

@Controller("work")
@UseGuards(AccessTokenGuard)
export class WorkController {
  constructor(private readonly work: WorkService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    // "My Work" is a staff to-do list. Patients have their own portal.
    if (user.role === UserRole.PATIENT) throw new ForbiddenException("My Work is for staff accounts.");
    return this.work.forUser(user);
  }
}

@Module({
  imports: [AuthModule, EncounterModule, BusinessModule],
  controllers: [WorkController],
  providers: [WorkService],
  // Read by MedBot ("what should I do first?").
  exports: [WorkService],
})
export class WorkModule {}
