// API › Practice operations › business · business logic (service) · used by: Admin and staff (practice growth, tasks)
// What it does: Staff tasks: a to-do one team member gives another (or themselves), optionally about a patient.
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { recordAudit } from "../../platform/common/audit";
import { DATE_PATTERN, zonedParts } from "../../platform/common/zoned-time";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";

export const TASK_PRIORITIES = ["LOW", "NORMAL", "HIGH"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export type TaskInput = {
  title?: string;
  details?: string | null;
  assigneeId?: string;
  patientId?: string | null;
  dueDate?: string | null;
  priority?: string;
};

const taskInclude = {
  assignee: { select: { id: true, firstName: true, lastName: true, email: true } },
  createdBy: { select: { id: true, firstName: true, lastName: true, email: true } },
  patient: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.StaffTaskInclude;

type TaskRow = Prisma.StaffTaskGetPayload<{ include: typeof taskInclude }>;

const personName = (person: { firstName: string | null; lastName: string | null; email?: string }) =>
  [person.firstName, person.lastName].filter(Boolean).join(" ") || person.email || "Staff member";

/**
 * Staff tasks: a to-do one team member gives another (or themselves), optionally
 * about a patient. Assignees see open tasks in My Work; administrators see all.
 */
@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  private assertStaff(user: AuthenticatedUser) {
    if (user.role === UserRole.PATIENT) throw new ForbiddenException("Tasks are for staff.");
  }

  private isManager(user: AuthenticatedUser) {
    return user.permissions.includes(Permission.UsersManage);
  }

  private async today(user: AuthenticatedUser) {
    const organization = await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { timezone: true } });
    return zonedParts(new Date(), organization?.timezone ?? "America/New_York").date;
  }

  private present(task: TaskRow, user: AuthenticatedUser, today: string) {
    const due = task.dueDate ? task.dueDate.toISOString().slice(0, 10) : null;
    const mine = task.createdById === user.id || this.isManager(user);
    return {
      id: task.id,
      title: task.title,
      details: task.details,
      priority: task.priority as TaskPriority,
      status: task.status as "OPEN" | "DONE",
      dueDate: due,
      overdue: task.status === "OPEN" && due !== null && due < today,
      assignee: { id: task.assignee.id, name: personName(task.assignee) },
      createdBy: { id: task.createdBy.id, name: personName(task.createdBy) },
      patient: task.patient ? { id: task.patient.id, name: `${task.patient.firstName} ${task.patient.lastName}` } : null,
      completedAt: task.completedAt,
      createdAt: task.createdAt,
      can: {
        edit: mine,
        complete: mine || task.assigneeId === user.id,
        delete: mine,
      },
    };
  }

  /** Active staff who can be given tasks. */
  async assignees(user: AuthenticatedUser) {
    this.assertStaff(user);
    const users = await this.prisma.user.findMany({
      where: { organizationId: user.organizationId, status: UserStatus.ACTIVE, role: { not: UserRole.PATIENT } },
      select: { id: true, firstName: true, lastName: true, email: true, role: true },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
    return users.map((row) => ({ id: row.id, name: personName(row), role: row.role }));
  }

  async list(user: AuthenticatedUser, scope = "mine", status = "OPEN") {
    this.assertStaff(user);
    if (!["mine", "created", "all"].includes(scope)) throw new BadRequestException("Unknown task list.");
    if (!["OPEN", "DONE", "ALL"].includes(status)) throw new BadRequestException("Unknown task status.");
    if (scope === "all" && !this.isManager(user)) throw new ForbiddenException("Only administrators can see every task.");
    const where: Prisma.StaffTaskWhereInput = {
      organizationId: user.organizationId,
      ...(scope === "mine" ? { assigneeId: user.id } : scope === "created" ? { createdById: user.id } : {}),
      ...(status === "ALL" ? {} : { status }),
    };
    const [tasks, today, counts] = await Promise.all([
      this.prisma.staffTask.findMany({
        where,
        include: taskInclude,
        orderBy: status === "DONE" ? [{ completedAt: "desc" }] : [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
        // Every open task; finished ones stay out of the way after the latest 1,000.
        take: status === "OPEN" ? undefined : 1000,
      }),
      this.today(user),
      this.prisma.staffTask.groupBy({
        by: ["assigneeId"],
        where: { organizationId: user.organizationId, status: "OPEN", assigneeId: user.id },
        _count: { _all: true },
      }),
    ]);
    const order = { HIGH: 0, NORMAL: 1, LOW: 2 } as Record<string, number>;
    const rows = tasks.map((task) => this.present(task, user, today));
    if (status !== "DONE") {
      rows.sort((a, b) => Number(b.overdue) - Number(a.overdue) || order[a.priority] - order[b.priority] || (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
    }
    return { tasks: rows, openAssignedToMe: counts[0]?._count._all ?? 0, canSeeAll: this.isManager(user) };
  }

  async forPatient(patientId: string, user: AuthenticatedUser) {
    this.assertStaff(user);
    const patient = await this.prisma.patient.findFirst({ where: { id: patientId, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Patient record was not found.");
    const [tasks, today] = await Promise.all([
      this.prisma.staffTask.findMany({
        where: { organizationId: user.organizationId, patientId },
        include: taskInclude,
        orderBy: [{ status: "desc" }, { createdAt: "desc" }],
        take: 50,
      }),
      this.today(user),
    ]);
    return { tasks: tasks.map((task) => this.present(task, user, today)) };
  }

  private async clean(input: TaskInput, user: AuthenticatedUser, partial: boolean) {
    const data: Prisma.StaffTaskUncheckedUpdateInput = {};
    if (!partial || input.title !== undefined) {
      const title = input.title?.trim();
      if (!title || title.length > 200) throw new BadRequestException("Give the task a title (up to 200 characters).");
      data.title = title;
    }
    if (input.details !== undefined) {
      const details = input.details?.trim() ?? "";
      if (details.length > 4000) throw new BadRequestException("Keep the details under 4,000 characters.");
      data.details = details || null;
    }
    if (!partial || input.assigneeId !== undefined) {
      const assignee = input.assigneeId
        ? await this.prisma.user.findFirst({
            where: { id: input.assigneeId, organizationId: user.organizationId, status: UserStatus.ACTIVE, role: { not: UserRole.PATIENT } },
            select: { id: true },
          })
        : null;
      if (!assignee) throw new BadRequestException("Choose an active staff member to do the task.");
      data.assigneeId = assignee.id;
    }
    if (input.patientId !== undefined) {
      if (input.patientId) {
        const patient = await this.prisma.patient.findFirst({ where: { id: input.patientId, organizationId: user.organizationId }, select: { id: true } });
        if (!patient) throw new BadRequestException("That patient was not found.");
        data.patientId = patient.id;
      } else {
        data.patientId = null;
      }
    }
    if (input.dueDate !== undefined) {
      if (input.dueDate && !DATE_PATTERN.test(input.dueDate)) throw new BadRequestException("Choose a valid due date.");
      data.dueDate = input.dueDate ? new Date(`${input.dueDate}T00:00:00Z`) : null;
    }
    if (input.priority !== undefined) {
      if (!TASK_PRIORITIES.includes(input.priority as TaskPriority)) throw new BadRequestException("Priority must be low, normal or high.");
      data.priority = input.priority;
    }
    return data;
  }

  private async load(id: string, user: AuthenticatedUser) {
    const task = await this.prisma.staffTask.findFirst({ where: { id, organizationId: user.organizationId }, include: taskInclude });
    if (!task) throw new NotFoundException("Task not found.");
    return task;
  }

  private async notifyAssignee(task: TaskRow, user: AuthenticatedUser) {
    if (task.assigneeId === user.id) return;
    await this.notifications.notifyUser(user.organizationId, task.assigneeId, {
      type: "TASK_ASSIGNED",
      title: "New task for you",
      body: `${personName(task.createdBy)}: ${task.title}${task.dueDate ? ` · due ${task.dueDate.toISOString().slice(0, 10)}` : ""}`,
      link: "/dashboard/tasks",
    });
  }

  async create(input: TaskInput, user: AuthenticatedUser, ipAddress?: string) {
    this.assertStaff(user);
    const open = await this.prisma.staffTask.count({ where: { organizationId: user.organizationId, createdById: user.id, status: "OPEN" } });
    if (open >= 1000) throw new BadRequestException("You have 1,000 open tasks. Close some before adding more.");
    const data = await this.clean(input, user, false);
    const created = await this.prisma.staffTask.create({
      data: { ...(data as Prisma.StaffTaskUncheckedCreateInput), organizationId: user.organizationId, createdById: user.id },
      include: taskInclude,
    });
    await recordAudit(this.prisma, user, "TASK_CREATED", "StaffTask", created.id, { details: { assigneeId: created.assigneeId, patientLinked: Boolean(created.patientId) }, ipAddress });
    await this.notifyAssignee(created, user);
    return this.present(created, user, await this.today(user));
  }

  async update(id: string, input: TaskInput, user: AuthenticatedUser, ipAddress?: string) {
    this.assertStaff(user);
    const task = await this.load(id, user);
    if (task.createdById !== user.id && !this.isManager(user)) throw new ForbiddenException("Only the person who set this task can change it.");
    const data = await this.clean(input, user, true);
    const updated = await this.prisma.staffTask.update({ where: { id: task.id }, data, include: taskInclude });
    await recordAudit(this.prisma, user, "TASK_UPDATED", "StaffTask", task.id, { details: { fields: Object.keys(data) }, ipAddress });
    if (updated.assigneeId !== task.assigneeId) await this.notifyAssignee(updated, user);
    return this.present(updated, user, await this.today(user));
  }

  async setStatus(id: string, status: string, user: AuthenticatedUser, ipAddress?: string) {
    this.assertStaff(user);
    if (status !== "OPEN" && status !== "DONE") throw new BadRequestException("Status must be OPEN or DONE.");
    const task = await this.load(id, user);
    if (task.assigneeId !== user.id && task.createdById !== user.id && !this.isManager(user)) {
      throw new ForbiddenException("Only the assignee or the person who set this task can change it.");
    }
    if (task.status === status) return this.present(task, user, await this.today(user));
    const updated = await this.prisma.staffTask.update({
      where: { id: task.id },
      data: status === "DONE" ? { status, completedAt: new Date(), completedById: user.id } : { status, completedAt: null, completedById: null },
      include: taskInclude,
    });
    await recordAudit(this.prisma, user, status === "DONE" ? "TASK_COMPLETED" : "TASK_REOPENED", "StaffTask", task.id, { ipAddress });
    if (status === "DONE" && task.createdById !== user.id) {
      const actor = await this.prisma.user.findUnique({ where: { id: user.id }, select: { firstName: true, lastName: true, email: true } });
      await this.notifications.notifyUser(user.organizationId, task.createdById, {
        type: "TASK_COMPLETED",
        title: "Task done",
        body: `${actor ? personName(actor) : "A colleague"} finished: ${task.title}`,
        link: "/dashboard/tasks",
      });
    }
    return this.present(updated, user, await this.today(user));
  }

  async remove(id: string, user: AuthenticatedUser, ipAddress?: string) {
    this.assertStaff(user);
    const task = await this.load(id, user);
    if (task.createdById !== user.id && !this.isManager(user)) throw new ForbiddenException("Only the person who set this task can delete it.");
    await this.prisma.staffTask.delete({ where: { id: task.id } });
    await recordAudit(this.prisma, user, "TASK_DELETED", "StaffTask", task.id, { ipAddress });
    return { deleted: true };
  }

  /** Open tasks assigned to the user, for My Work. */
  async openForWork(user: AuthenticatedUser) {
    if (user.role === UserRole.PATIENT) return [];
    const [tasks, today] = await Promise.all([
      this.prisma.staffTask.findMany({ where: { organizationId: user.organizationId, assigneeId: user.id, status: "OPEN" }, include: taskInclude }),
      this.today(user),
    ]);
    return tasks.map((task) => this.present(task, user, today));
  }
}
