// API › Practice operations › cases · business logic (service) · used by: Doctor, Receptionist, Biller and Admin
// What it does: Cases worked for patients, with steps copied from the practice's own workflows.
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { CareCase, Prisma, UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission, permissionsForRole } from "../../access/auth/permissions";
import { recordAudit } from "../../platform/common/audit";
import { pageAfter } from "../../platform/common/paging";
import { zonedParts } from "../../platform/common/zoned-time";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";

/** Clinical cases are part of the health record: only people with clinical access see them. */
export const CASE_TYPES = {
  CARE_MANAGEMENT: { label: "Care management", clinical: true },
  DISEASE_MANAGEMENT: { label: "Disease management", clinical: true },
  BEHAVIORAL_HEALTH: { label: "Behavioral health", clinical: true },
  UTILIZATION_REVIEW: { label: "Utilization review", clinical: true },
  MEDICATION_MANAGEMENT: { label: "Medication management", clinical: true },
  APPEAL: { label: "Appeal", clinical: false },
  GRIEVANCE: { label: "Grievance", clinical: false },
  ENROLLMENT: { label: "Enrollment", clinical: false },
  SOCIAL_SERVICES: { label: "Social services", clinical: false },
  WORKERS_COMP: { label: "Workers' compensation", clinical: false },
  OTHER: { label: "Other", clinical: false },
} as const;
export type CaseType = keyof typeof CASE_TYPES;
export const CASE_TYPE_KEYS = Object.keys(CASE_TYPES) as CaseType[];
export const CASE_PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;
export const CASE_STATUSES = ["OPEN", "ON_HOLD", "CLOSED"] as const;
const CLINICAL_TYPES = CASE_TYPE_KEYS.filter((type) => CASE_TYPES[type].clinical) as string[];
export const NON_CLINICAL_TYPES = CASE_TYPE_KEYS.filter((type) => !CASE_TYPES[type].clinical) as string[];

type Tx = Prisma.TransactionClient;
type Step = { title: string; dueDays: number };
export type CaseInput = {
  patientId: string; type: CaseType; title: string; summary?: string; priority?: string; ownerId: string; dueDate?: string; workflowId?: string;
};
export type CaseUpdate = { title?: string; summary?: string; priority?: string; ownerId?: string; dueDate?: string; status?: string; outcome?: string };

const DAY = 86_400_000;
const day = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;

/** Cases worked for patients, with steps copied from the practice's own workflows. */
@Injectable()
export class CasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  /* ---------- Access ---------- */

  private seesClinical(user: { permissions: Permission[] }) {
    return user.permissions.includes(Permission.ClinicalRead);
  }

  private scope(user: AuthenticatedUser): Prisma.CareCaseWhereInput {
    if (user.role === UserRole.PATIENT || !user.permissions.includes(Permission.PatientsRead)) throw new ForbiddenException("Cases are for staff.");
    return { organizationId: user.organizationId, ...(this.seesClinical(user) ? {} : { type: { in: NON_CLINICAL_TYPES } }) };
  }

  private assertType(type: string, user: AuthenticatedUser) {
    if (CLINICAL_TYPES.includes(type) && !this.seesClinical(user)) throw new ForbiddenException("Only clinicians can open this kind of case.");
  }

  private async load(id: string, user: AuthenticatedUser) {
    const row = await this.prisma.careCase.findFirst({ where: { AND: [this.scope(user), { id }] } });
    if (!row) throw new NotFoundException("Case not found.");
    return row;
  }

  private async open(id: string, user: AuthenticatedUser) {
    const row = await this.load(id, user);
    if (row.status === "CLOSED") throw new BadRequestException("This case is closed. Reopen it to make changes.");
    return row;
  }

  /** Active staff who may own this kind of case. */
  private async staff(organizationId: string) {
    const users = await this.prisma.user.findMany({
      where: { organizationId, status: UserStatus.ACTIVE, role: { not: UserRole.PATIENT } },
      select: { id: true, firstName: true, lastName: true, email: true, role: true },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
    return users.map((user) => ({
      id: user.id,
      name: [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email,
      clinical: permissionsForRole(user.role).includes(Permission.ClinicalRead),
    }));
  }

  private async assertOwner(organizationId: string, ownerId: string, type: string) {
    const owner = (await this.staff(organizationId)).find((person) => person.id === ownerId);
    if (!owner) throw new BadRequestException("Choose an active staff member to own the case.");
    if (CLINICAL_TYPES.includes(type) && !owner.clinical) throw new BadRequestException("A clinician must own this kind of case.");
    return owner;
  }

  private async today(organizationId: string) {
    const { timezone } = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timezone: true } });
    return zonedParts(new Date(), timezone).date;
  }

  private date(value: string | undefined): Date | null | undefined {
    if (value === undefined) return undefined;
    if (!value) return null;
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || day(date) !== value) throw new BadRequestException("Choose a valid date.");
    return date;
  }

  /* ---------- Workflows ---------- */

  async options(user: AuthenticatedUser) {
    this.scope(user);
    const clinical = this.seesClinical(user);
    const canManage = user.permissions.includes(Permission.OrganizationManage);
    const workflows = await this.prisma.caseWorkflow.findMany({
      where: { organizationId: user.organizationId, ...(canManage ? {} : { active: true }) },
      orderBy: [{ active: "desc" }, { name: "asc" }],
    });
    return {
      types: CASE_TYPE_KEYS.filter((type) => clinical || !CASE_TYPES[type].clinical).map((key) => ({ key, ...CASE_TYPES[key] })),
      // Workflows hold only step names, so administrators set them up for every kind of case.
      allTypes: canManage ? CASE_TYPE_KEYS.map((key) => ({ key, ...CASE_TYPES[key] })) : [],
      staff: await this.staff(user.organizationId),
      workflows: workflows
        .filter((row) => canManage || clinical || !CLINICAL_TYPES.includes(row.type))
        .map((row) => ({ id: row.id, name: row.name, type: row.type, active: row.active, steps: row.steps as Step[] })),
      canManageWorkflows: canManage,
    };
  }

  async saveWorkflow(id: string | null, input: { name: string; type: CaseType; active: boolean; steps: Step[] }, user: AuthenticatedUser, ipAddress?: string) {
    if (!user.permissions.includes(Permission.OrganizationManage)) throw new ForbiddenException("Only administrators can change case workflows.");
    const name = input.name.trim();
    const steps = input.steps.map((step) => ({ title: step.title.trim(), dueDays: step.dueDays })).filter((step) => step.title);
    if (!name) throw new BadRequestException("Name the workflow.");
    if (!steps.length) throw new BadRequestException("Add at least one step.");
    const data = { name, type: input.type, active: input.active, steps };
    await this.prisma.$transaction(async (tx) => {
      let savedId = id;
      if (id) {
        const changed = await tx.caseWorkflow.updateMany({ where: { id, organizationId: user.organizationId }, data });
        if (changed.count !== 1) throw new NotFoundException("Workflow not found.");
      } else {
        savedId = (await tx.caseWorkflow.create({ data: { ...data, organizationId: user.organizationId, createdById: user.id } })).id;
      }
      await recordAudit(tx, user, "CASE_WORKFLOW_SAVED", "CaseWorkflow", savedId, { details: { steps: steps.length, active: input.active }, ipAddress });
    });
    return this.options(user);
  }

  /* ---------- Cases ---------- */

  async list(user: AuthenticatedUser, query: { status?: string; mine?: boolean; type?: string; patientId?: string; after?: string }) {
    const status = query.status ?? "ACTIVE";
    const rows = await this.prisma.careCase.findMany({
      where: {
        NOT: { id: query.after },
        AND: [
          this.scope(user),
          status === "ALL" ? {} : { status: status === "ACTIVE" ? { in: ["OPEN", "ON_HOLD"] } : status },
          query.mine ? { ownerId: user.id } : {},
          query.type ? { type: query.type } : {},
          query.patientId ? { patientId: query.patientId } : {},
        ],
      },
      include: {
        patient: { select: { id: true, firstName: true, lastName: true } },
        steps: { select: { status: true, dueDate: true, title: true, position: true }, orderBy: { position: "asc" } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(await pageAfter(this.prisma.careCase, user.organizationId, query.after)),
    });
    const [names, today] = await Promise.all([this.names(user.organizationId, rows.map((row) => row.ownerId)), this.today(user.organizationId)]);
    return rows.map(({ steps, ...row }) => {
      const next = steps.find((step) => step.status === "OPEN");
      const dates = [day(row.dueDate), ...steps.filter((step) => step.status === "OPEN").map((step) => day(step.dueDate))];
      return {
        ...this.summary(row, names),
        patient: row.patient,
        stepsDone: steps.filter((step) => step.status !== "OPEN").length,
        stepsTotal: steps.length,
        nextStep: next ? { title: next.title, dueDate: day(next.dueDate) } : null,
        overdue: row.status === "OPEN" && dates.some((date) => date !== null && date < today),
      };
    });
  }

  private summary(row: CareCase, names: Map<string, string>) {
    return {
      id: row.id, number: row.number, type: row.type, typeLabel: CASE_TYPES[row.type as CaseType]?.label ?? row.type, title: row.title,
      priority: row.priority, status: row.status, dueDate: day(row.dueDate), owner: { id: row.ownerId, name: names.get(row.ownerId) ?? "Former staff member" },
      createdAt: row.createdAt, closedAt: row.closedAt,
    };
  }

  private async names(organizationId: string, ids: Array<string | null>) {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    const users = await this.prisma.user.findMany({ where: { organizationId, id: { in: unique } }, select: { id: true, firstName: true, lastName: true, email: true } });
    return new Map(users.map((user) => [user.id, [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email]));
  }

  async get(id: string, user: AuthenticatedUser) {
    const row = await this.load(id, user);
    const [patient, steps, notes, today] = await Promise.all([
      this.prisma.patient.findUniqueOrThrow({ where: { id: row.patientId }, select: { id: true, firstName: true, lastName: true } }),
      this.prisma.caseStep.findMany({ where: { organizationId: user.organizationId, caseId: id }, orderBy: [{ position: "asc" }, { id: "asc" }] }),
      this.prisma.caseNote.findMany({ where: { organizationId: user.organizationId, caseId: id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
      this.today(user.organizationId),
    ]);
    const names = await this.names(user.organizationId, [row.ownerId, row.createdById, ...steps.map((step) => step.completedById), ...notes.map((note) => note.authorId)]);
    return {
      ...this.summary(row, names),
      patient,
      summary: row.summary,
      outcome: row.outcome,
      createdBy: names.get(row.createdById) ?? "Former staff member",
      steps: steps.map((step) => ({
        id: step.id, title: step.title, status: step.status, dueDate: day(step.dueDate), completedAt: step.completedAt,
        completedBy: step.completedById ? names.get(step.completedById) ?? "Former staff member" : null,
        overdue: step.status === "OPEN" && row.status === "OPEN" && step.dueDate !== null && day(step.dueDate)! < today,
      })),
      notes: notes.map((note) => ({ id: note.id, body: note.body, kind: note.kind, author: note.authorId ? names.get(note.authorId) ?? "Former staff member" : "MedSync", createdAt: note.createdAt })),
    };
  }

  async create(input: CaseInput, user: AuthenticatedUser, ipAddress?: string) {
    this.scope(user);
    this.assertType(input.type, user);
    const title = input.title.trim();
    if (!title) throw new BadRequestException("Give the case a title.");
    const patient = await this.prisma.patient.findFirst({ where: { id: input.patientId, organizationId: user.organizationId, mergedIntoId: null }, select: { id: true } });
    if (!patient) throw new NotFoundException("Patient not found.");
    await this.assertOwner(user.organizationId, input.ownerId, input.type);
    const workflow = input.workflowId
      ? await this.prisma.caseWorkflow.findFirst({ where: { id: input.workflowId, organizationId: user.organizationId, active: true, type: input.type } })
      : null;
    if (input.workflowId && !workflow) throw new BadRequestException("That workflow isn't available for this kind of case.");
    const dueDate = this.date(input.dueDate) ?? null;
    const start = new Date(`${await this.today(user.organizationId)}T00:00:00Z`).getTime();

    const created = await this.prisma.$transaction(async (tx) => {
      const { caseSequence } = await tx.organization.update({ where: { id: user.organizationId }, data: { caseSequence: { increment: 1 } }, select: { caseSequence: true } });
      const row = await tx.careCase.create({
        data: {
          organizationId: user.organizationId, patientId: patient.id, number: `C-${String(caseSequence).padStart(6, "0")}`, type: input.type, title,
          summary: input.summary?.trim() || null, priority: input.priority ?? "NORMAL", ownerId: input.ownerId, dueDate, createdById: user.id,
        },
      });
      const steps = (workflow?.steps as Step[] | undefined) ?? [];
      await tx.caseStep.createMany({
        data: steps.map((step, index) => ({ organizationId: user.organizationId, caseId: row.id, position: index + 1, title: step.title, dueDate: new Date(start + step.dueDays * DAY) })),
      });
      await this.change(tx, row.id, user, workflow ? `Case opened with the "${workflow.name}" workflow.` : "Case opened.");
      await recordAudit(tx, user, "CASE_OPENED", "CareCase", row.id, { details: { patientId: patient.id, type: input.type }, ipAddress });
      return row;
    });
    await this.tellOwner(created, user);
    return this.get(created.id, user);
  }

  async update(id: string, input: CaseUpdate, user: AuthenticatedUser, ipAddress?: string) {
    const row = await this.load(id, user);
    const reopening = row.status === "CLOSED" && input.status === "OPEN";
    if (row.status === "CLOSED" && !reopening) throw new BadRequestException("This case is closed. Reopen it to make changes.");
    const changes: string[] = [];
    const data: Prisma.CareCaseUpdateManyMutationInput & { ownerId?: string } = {};
    if (input.title !== undefined && input.title.trim() !== row.title) {
      if (!input.title.trim()) throw new BadRequestException("Give the case a title.");
      data.title = input.title.trim();
      changes.push("Title changed.");
    }
    if (input.summary !== undefined && (input.summary.trim() || null) !== row.summary) {
      data.summary = input.summary.trim() || null;
      changes.push("Summary changed.");
    }
    if (input.priority && input.priority !== row.priority) {
      data.priority = input.priority;
      changes.push(`Priority changed from ${row.priority.toLowerCase()} to ${input.priority.toLowerCase()}.`);
    }
    const dueDate = this.date(input.dueDate);
    if (dueDate !== undefined && day(dueDate) !== day(row.dueDate)) {
      data.dueDate = dueDate;
      changes.push(dueDate ? `Due date set to ${day(dueDate)}.` : "Due date removed.");
    }
    if (input.ownerId && input.ownerId !== row.ownerId) {
      const owner = await this.assertOwner(user.organizationId, input.ownerId, row.type);
      data.ownerId = owner.id;
      changes.push(`Owner changed to ${owner.name}.`);
    }
    if (input.status && input.status !== row.status) {
      data.status = input.status;
      if (input.status === "CLOSED") {
        const outcome = input.outcome?.trim();
        if (!outcome) throw new BadRequestException("Enter the outcome before closing the case.");
        Object.assign(data, { outcome, closedAt: new Date() });
        changes.push(`Case closed. Outcome: ${outcome}`);
      } else {
        // The earlier outcome stays in the notes.
        if (reopening) Object.assign(data, { outcome: null, closedAt: null });
        changes.push(reopening ? "Case reopened." : input.status === "ON_HOLD" ? "Case put on hold." : "Case taken off hold.");
      }
    }
    if (!changes.length) return this.get(id, user);
    await this.prisma.$transaction(async (tx) => {
      // Only if it's still in the status we read, so two people can't close it at once.
      const changed = await tx.careCase.updateMany({ where: { id, organizationId: user.organizationId, status: row.status }, data });
      if (changed.count !== 1) throw new ConflictException("Someone just changed this case. Refresh the page.");
      await this.change(tx, id, user, changes.join(" "));
      await recordAudit(tx, user, "CASE_UPDATED", "CareCase", id, { details: { fields: Object.keys(data) }, ipAddress });
    });
    if (data.ownerId) await this.tellOwner({ ...row, ownerId: data.ownerId }, user);
    return this.get(id, user);
  }

  async addStep(id: string, input: { title: string; dueDate?: string }, user: AuthenticatedUser, ipAddress?: string) {
    await this.open(id, user);
    const title = input.title.trim();
    if (!title) throw new BadRequestException("Enter the step.");
    const dueDate = this.date(input.dueDate) ?? null;
    await this.prisma.$transaction(async (tx) => {
      const last = await tx.caseStep.aggregate({ where: { organizationId: user.organizationId, caseId: id }, _max: { position: true } });
      await tx.caseStep.create({ data: { organizationId: user.organizationId, caseId: id, title, dueDate, position: (last._max.position ?? 0) + 1 } });
      await this.change(tx, id, user, `Step added: ${title}`);
      await recordAudit(tx, user, "CASE_STEP_ADDED", "CareCase", id, { ipAddress });
    });
    return this.get(id, user);
  }

  async setStep(id: string, stepId: string, status: "OPEN" | "DONE" | "SKIPPED", user: AuthenticatedUser, ipAddress?: string) {
    await this.open(id, user);
    const step = await this.prisma.caseStep.findFirst({ where: { id: stepId, caseId: id, organizationId: user.organizationId } });
    if (!step) throw new NotFoundException("Step not found.");
    if (step.status === status) return this.get(id, user);
    await this.prisma.$transaction(async (tx) => {
      await tx.caseStep.update({ where: { id: stepId }, data: status === "OPEN" ? { status, completedAt: null, completedById: null } : { status, completedAt: new Date(), completedById: user.id } });
      await this.change(tx, id, user, `Step ${status === "DONE" ? "done" : status === "SKIPPED" ? "skipped" : "reopened"}: ${step.title}`);
      await recordAudit(tx, user, "CASE_STEP_UPDATED", "CareCase", id, { details: { stepId, status }, ipAddress });
    });
    return this.get(id, user);
  }

  async addNote(id: string, body: string, user: AuthenticatedUser, ipAddress?: string) {
    // Allowed on closed cases too, for things learned afterwards.
    await this.load(id, user);
    if (!body.trim()) throw new BadRequestException("Write a note.");
    await this.prisma.$transaction(async (tx) => {
      await tx.caseNote.create({ data: { organizationId: user.organizationId, caseId: id, authorId: user.id, body: body.trim() } });
      await recordAudit(tx, user, "CASE_NOTE_ADDED", "CareCase", id, { ipAddress });
    });
    return this.get(id, user);
  }

  private change(tx: Tx, caseId: string, user: AuthenticatedUser, body: string) {
    return tx.caseNote.create({ data: { organizationId: user.organizationId, caseId, authorId: user.id, body, kind: "CHANGE" } });
  }

  private async tellOwner(row: Pick<CareCase, "id" | "number" | "ownerId">, user: AuthenticatedUser) {
    if (row.ownerId === user.id) return;
    await this.notifications.notifyUser(user.organizationId, row.ownerId, { type: "CASE_ASSIGNED", title: `Case ${row.number} is now yours`, link: `/dashboard/cases/${row.id}` });
  }

  /* ---------- Automation ---------- */

  /** Tells owners about open cases that are late, once for each late case or step. */
  async remindOverdue(organizationId: string) {
    const today = new Date(`${await this.today(organizationId)}T00:00:00Z`);
    const cases = await this.prisma.careCase.findMany({
      where: { organizationId, status: "OPEN", OR: [{ dueDate: { lt: today } }, { steps: { some: { status: "OPEN", dueDate: { lt: today } } } }] },
      include: { steps: { where: { status: "OPEN", dueDate: { lt: today } }, select: { id: true, dueDate: true } } },
    });
    let sent = 0;
    for (const row of cases) {
      const late = [
        ...(row.dueDate && row.dueDate < today ? [{ id: row.id, date: day(row.dueDate) }] : []),
        ...row.steps.map((step) => ({ id: step.id, date: day(step.dueDate) })),
      ];
      const fresh = await this.prisma.automationMarker.createMany({
        data: late.map((item) => ({ organizationId, key: "CASE_REMINDERS", entityId: item.id, marker: `late:${item.date}` })),
        skipDuplicates: true,
      });
      if (!fresh.count) continue;
      const owner = (await this.staff(organizationId)).find((person) => person.id === row.ownerId);
      const input = { type: "CASE_OVERDUE", title: `Case ${row.number} has late work`, link: `/dashboard/cases/${row.id}` };
      if (owner) await this.notifications.notifyUser(organizationId, owner.id, input);
      // Its owner has left: the people who can see it and reassign it are told instead.
      else await this.notifications.notifyRoles(organizationId, CLINICAL_TYPES.includes(row.type) ? [UserRole.DOCTOR] : [UserRole.ADMIN], { ...input, title: `Case ${row.number} is late and needs a new owner` });
      sent += 1;
    }
    return { items: sent, summary: sent ? `Reminded staff about ${sent} late case${sent === 1 ? "" : "s"}.` : "No newly late cases." };
  }
}
