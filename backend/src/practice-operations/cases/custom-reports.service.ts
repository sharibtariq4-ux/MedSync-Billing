// API › Practice operations › cases · business logic (service) · used by: Doctor, Receptionist, Biller and Admin
// What it does: Custom reports for administrators and billing.
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission, permissionsForRole } from "../../access/auth/permissions";
import { recordAudit } from "../../platform/common/audit";
import { addDays, zonedDayRange, zonedParts } from "../../platform/common/zoned-time";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { CASE_TYPES, NON_CLINICAL_TYPES, type CaseType } from "./cases.service";

type Kind = "text" | "date" | "money";
type Value = string | null;
type Row = Record<string, Value>;
type Range = { gte: Date; lt: Date };
type Dataset = {
  label: string;
  dateLabel: string;
  permission: Permission;
  columns: Record<string, { label: string; kind: Kind }>;
  load: (prisma: PrismaService, organizationId: string, range: Range, day: (date: Date | null) => Value) => Promise<Row[]>;
};

export const PERIODS = ["LAST_7_DAYS", "LAST_30_DAYS", "THIS_MONTH", "LAST_MONTH", "THIS_YEAR", "CUSTOM"] as const;
export const OPERATORS = ["is", "is_not", "contains", "at_least", "at_most"] as const;
export type ReportConfig = {
  columns: string[];
  filters: Array<{ column: string; operator: (typeof OPERATORS)[number]; value: string }>;
  groupBy?: string;
  period: (typeof PERIODS)[number];
  from?: string;
  to?: string;
};

const text = (label: string) => ({ label, kind: "text" as const });
const date = (label: string) => ({ label, kind: "date" as const });
const money = (label: string) => ({ label, kind: "money" as const });
const name = (person: { firstName: string; lastName: string }) => `${person.firstName} ${person.lastName}`;
const utcDay = (value: Date) => value.toISOString().slice(0, 10);
const words = (value: string) => value.replace(/_/g, " ").toLowerCase().replace(/^./, (letter) => letter.toUpperCase());
const patientName = { patient: { select: { firstName: true, lastName: true } } } as const;

/**
 * What can be reported on. Only these columns can ever be read: no clinical details,
 * and clinical cases are always left out.
 */
const DATASETS: Record<string, Dataset> = {
  appointments: {
    label: "Appointments", dateLabel: "visit date", permission: Permission.AppointmentsRead,
    columns: { date: date("Date"), patient: text("Patient"), provider: text("Provider"), visitType: text("Visit type"), status: text("Status"), bookedVia: text("Booked by") },
    load: async (prisma, organizationId, range, day) => (await prisma.appointment.findMany({
      where: { organizationId, startsAt: range }, orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      select: { startsAt: true, visitType: true, status: true, bookedVia: true, provider: { select: { fullName: true } }, ...patientName },
    })).map((row) => ({ date: day(row.startsAt), patient: name(row.patient), provider: row.provider.fullName, visitType: words(row.visitType), status: words(row.status), bookedVia: words(row.bookedVia) })),
  },
  claims: {
    label: "Claims", dateLabel: "service date", permission: Permission.ClaimsRead,
    columns: { date: date("Service date"), number: text("Claim"), patient: text("Patient"), provider: text("Provider"), payer: text("Payer"), status: text("Status"), billed: money("Billed"), submitted: date("Submitted") },
    load: async (prisma, organizationId, range, day) => (await prisma.claim.findMany({
      where: { organizationId, serviceDate: range }, orderBy: [{ serviceDate: "asc" }, { id: "asc" }],
      select: { serviceDate: true, claimNumber: true, payerName: true, status: true, billedAmount: true, submittedAt: true, provider: { select: { fullName: true } }, ...patientName },
    })).map((row) => ({ date: utcDay(row.serviceDate), number: row.claimNumber, patient: name(row.patient), provider: row.provider.fullName, payer: row.payerName, status: words(row.status), billed: row.billedAmount.toFixed(2), submitted: day(row.submittedAt) })),
  },
  payments: {
    label: "Payments", dateLabel: "payment date", permission: Permission.PaymentsRead,
    columns: { date: date("Payment date"), reference: text("Reference"), from: text("From"), source: text("Source"), method: text("Method"), status: text("Status"), amount: money("Amount") },
    load: async (prisma, organizationId, range) => (await prisma.payment.findMany({
      where: { organizationId, paymentDate: range }, orderBy: [{ paymentDate: "asc" }, { id: "asc" }],
      select: { paymentDate: true, reference: true, payerName: true, source: true, method: true, status: true, amount: true },
    })).map((row) => ({ date: utcDay(row.paymentDate), reference: row.reference, from: row.payerName, source: words(row.source), method: words(row.method), status: words(row.status), amount: row.amount.toFixed(2) })),
  },
  sales: {
    label: "Desk sales, dues and fees", dateLabel: "sale date", permission: Permission.InvoicesRead,
    columns: { date: date("Sale date"), number: text("Receipt"), customer: text("Customer"), kind: text("Kind"), status: text("Status"), total: money("Total"), paid: money("Paid") },
    load: async (prisma, organizationId, range, day) => (await prisma.sale.findMany({
      where: { organizationId, soldAt: range }, orderBy: [{ soldAt: "asc" }, { id: "asc" }],
      select: { soldAt: true, number: true, customerName: true, kind: true, status: true, total: true, paidAmount: true },
    })).map((row) => ({ date: day(row.soldAt), number: row.number, customer: row.customerName, kind: words(row.kind), status: words(row.status), total: row.total.toFixed(2), paid: row.paidAmount.toFixed(2) })),
  },
  patients: {
    label: "New patients", dateLabel: "date added", permission: Permission.PatientsRead,
    columns: { date: date("Added"), name: text("Name"), status: text("Status"), city: text("City"), state: text("State"), source: text("Heard about us"), portal: text("Portal account") },
    load: async (prisma, organizationId, range, day) => (await prisma.patient.findMany({
      where: { organizationId, createdAt: range, mergedIntoId: null }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { createdAt: true, firstName: true, lastName: true, status: true, city: true, region: true, referralSource: true, userId: true },
    })).map((row) => ({ date: day(row.createdAt), name: name(row), status: words(row.status), city: row.city, state: row.region, source: row.referralSource, portal: row.userId ? "Yes" : "No" })),
  },
  cases: {
    label: "Cases (not clinical)", dateLabel: "date opened", permission: Permission.PatientsRead,
    columns: { date: date("Opened"), number: text("Case"), patient: text("Patient"), type: text("Type"), priority: text("Priority"), status: text("Status"), due: date("Due"), closed: date("Closed") },
    load: async (prisma, organizationId, range, day) => (await prisma.careCase.findMany({
      where: { organizationId, createdAt: range, type: { in: NON_CLINICAL_TYPES } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { createdAt: true, number: true, type: true, priority: true, status: true, dueDate: true, closedAt: true, ...patientName },
    })).map((row) => ({ date: day(row.createdAt), number: row.number, patient: name(row.patient), type: CASE_TYPES[row.type as CaseType]?.label ?? row.type, priority: words(row.priority), status: words(row.status), due: row.dueDate ? utcDay(row.dueDate) : null, closed: day(row.closedAt) })),
  },
};
export const DATASET_KEYS = Object.keys(DATASETS);
/** These hold a calendar date at noon or midnight UTC, not a moment in time. */
const CALENDAR_DATES = new Set(["claims", "payments"]);
const MAX_DAYS = 732;

/** Custom reports for administrators and billing. Results are read live and never stored. */
@Injectable()
export class CustomReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  private assertAccess(user: AuthenticatedUser) {
    if (!user.permissions.includes(Permission.ReportsFinancial)) throw new ForbiddenException("Custom reports are for administrators and billing staff.");
  }

  private dataset(key: string, user: AuthenticatedUser): Dataset {
    this.assertAccess(user);
    const dataset = Object.prototype.hasOwnProperty.call(DATASETS, key) ? DATASETS[key] : undefined;
    if (!dataset || !user.permissions.includes(dataset.permission)) throw new ForbiddenException("You can't report on that.");
    return dataset;
  }

  private check(dataset: Dataset, config: ReportConfig) {
    const has = (column: string) => Object.prototype.hasOwnProperty.call(dataset.columns, column);
    if (!config.columns.length || config.columns.some((column) => !has(column))) throw new BadRequestException("Choose at least one column for this report.");
    if (config.groupBy && !has(config.groupBy)) throw new BadRequestException("Choose a column to group by.");
    for (const filter of config.filters) {
      if (!has(filter.column)) throw new BadRequestException("Choose a column for each filter.");
      const { kind, label } = dataset.columns[filter.column];
      const compares = filter.operator === "at_least" || filter.operator === "at_most";
      if (kind === "text" && compares) throw new BadRequestException(`${label}: choose is, is not or contains.`);
      if (kind !== "text" && filter.operator === "contains") throw new BadRequestException(`${label}: "contains" is only for text.`);
      if (kind === "money" && !/^-?\d{1,10}(\.\d{1,2})?$/.test(filter.value.trim())) throw new BadRequestException(`${label}: enter an amount, like 25.00.`);
      if (kind === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(filter.value.trim())) throw new BadRequestException(`${label}: choose a date.`);
    }
  }

  private period(config: ReportConfig, today: string): { from: string; to: string } {
    const month = today.slice(0, 7);
    switch (config.period) {
      case "LAST_7_DAYS":
        return { from: addDays(today, -6), to: today };
      case "LAST_30_DAYS":
        return { from: addDays(today, -29), to: today };
      case "THIS_MONTH":
        return { from: `${month}-01`, to: today };
      case "LAST_MONTH": {
        const to = addDays(`${month}-01`, -1);
        return { from: `${to.slice(0, 7)}-01`, to };
      }
      case "THIS_YEAR":
        return { from: `${today.slice(0, 4)}-01-01`, to: today };
      case "CUSTOM": {
        const valid = (value?: string): value is string => {
          if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
          const parsed = new Date(`${value}T00:00:00Z`);
          return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
        };
        if (!valid(config.from) || !valid(config.to) || config.from > config.to) throw new BadRequestException("Choose valid from and to dates.");
        if (addDays(config.from, MAX_DAYS) < config.to) throw new BadRequestException("Choose two years or less.");
        return { from: config.from, to: config.to };
      }
    }
  }

  async options(user: AuthenticatedUser) {
    this.assertAccess(user);
    const saved = await this.prisma.savedReport.findMany({ where: { organizationId: user.organizationId, ownerId: user.id }, orderBy: { name: "asc" } });
    return {
      datasets: Object.entries(DATASETS)
        .filter(([, dataset]) => user.permissions.includes(dataset.permission))
        .map(([key, dataset]) => ({ key, label: dataset.label, dateLabel: dataset.dateLabel, columns: Object.entries(dataset.columns).map(([column, info]) => ({ key: column, ...info })) })),
      saved: saved.map((row) => ({ id: row.id, name: row.name, dataset: row.dataset, config: row.config as unknown as ReportConfig, reminder: row.reminder })),
    };
  }

  async run(datasetKey: string, config: ReportConfig, user: AuthenticatedUser, ipAddress?: string) {
    const dataset = this.dataset(datasetKey, user);
    this.check(dataset, config);
    const { timezone } = await this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { timezone: true } });
    const { from, to } = this.period(config, zonedParts(new Date(), timezone).date);
    const calendar = CALENDAR_DATES.has(datasetKey);
    const range = calendar
      ? { gte: new Date(`${from}T00:00:00Z`), lt: new Date(`${addDays(to, 1)}T00:00:00Z`) }
      : { gte: zonedDayRange(from, timezone).start, lt: zonedDayRange(to, timezone).end };
    // Moments (visits, sales, submissions) are shown as the practice's day.
    const loaded = await dataset.load(this.prisma, user.organizationId, range, (value) => (value ? zonedParts(value, timezone).date : null));
    const rows = loaded.filter((row) => config.filters.every((filter) => matches(row[filter.column], dataset.columns[filter.column].kind, filter)));
    const moneyColumns = Object.keys(dataset.columns).filter((column) => dataset.columns[column].kind === "money");
    const totals = (list: Row[]) => Object.fromEntries(moneyColumns.map((column) => [column, list.reduce((sum, row) => sum.plus(row[column] ?? 0), new Prisma.Decimal(0)).toFixed(2)]));

    let groups: Array<{ value: string; count: number; totals: Record<string, string> }> | null = null;
    if (config.groupBy) {
      const column = config.groupBy;
      const byValue = new Map<string, Row[]>();
      for (const row of rows) {
        const raw = row[column];
        // Dates are grouped by month.
        const value = raw ? (dataset.columns[column].kind === "date" ? raw.slice(0, 7) : raw) : "(blank)";
        byValue.set(value, [...(byValue.get(value) ?? []), row]);
      }
      groups = [...byValue].map(([value, list]) => ({ value, count: list.length, totals: totals(list) }));
      groups.sort((a, b) => (dataset.columns[column].kind === "date" ? a.value.localeCompare(b.value) : b.count - a.count || a.value.localeCompare(b.value)));
    }
    await recordAudit(this.prisma, user, "CUSTOM_REPORT_RUN", "Report", datasetKey, { details: { columns: config.columns, rows: rows.length, from, to }, ipAddress });
    return {
      from, to, count: rows.length, totals: totals(rows), groups,
      rows: groups ? [] : rows.map((row) => Object.fromEntries(config.columns.map((column) => [column, row[column]]))),
    };
  }

  /* ---------- Saved reports ---------- */

  async save(id: string | null, input: { name: string; dataset: string; config: ReportConfig; reminder: string }, user: AuthenticatedUser, ipAddress?: string) {
    this.check(this.dataset(input.dataset, user), input.config);
    if (input.config.period === "CUSTOM") {
      this.period(input.config, "2000-01-01");
      if (input.reminder !== "NONE") throw new BadRequestException("Reminders need a period that moves forward, such as last month.");
    }
    const reportName = input.name.trim();
    if (!reportName) throw new BadRequestException("Name the report.");
    const data = { name: reportName, dataset: input.dataset, config: input.config as unknown as Prisma.InputJsonValue, reminder: input.reminder };
    await this.prisma.$transaction(async (tx) => {
      let savedId = id;
      if (id) {
        const changed = await tx.savedReport.updateMany({ where: { id, organizationId: user.organizationId, ownerId: user.id }, data });
        if (changed.count !== 1) throw new NotFoundException("Report not found.");
      } else {
        savedId = (await tx.savedReport.create({ data: { ...data, organizationId: user.organizationId, ownerId: user.id } })).id;
      }
      await recordAudit(tx, user, "CUSTOM_REPORT_SAVED", "SavedReport", savedId, { details: { dataset: input.dataset, reminder: input.reminder }, ipAddress });
    });
    return this.options(user);
  }

  async remove(id: string, user: AuthenticatedUser, ipAddress?: string) {
    this.assertAccess(user);
    const removed = await this.prisma.savedReport.deleteMany({ where: { id, organizationId: user.organizationId, ownerId: user.id } });
    if (removed.count !== 1) throw new NotFoundException("Report not found.");
    await recordAudit(this.prisma, user, "CUSTOM_REPORT_DELETED", "SavedReport", id, { ipAddress });
    return this.options(user);
  }

  /** On Mondays (weekly) and the 1st (monthly), reminds owners to run their reports. */
  async remind(organizationId: string, now: Date) {
    const { timezone } = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timezone: true } });
    const today = zonedParts(now, timezone).date;
    const due = [
      ...(new Date(`${today}T00:00:00Z`).getUTCDay() === 1 ? ["WEEKLY"] : []),
      ...(today.endsWith("-01") ? ["MONTHLY"] : []),
    ];
    if (!due.length) return { items: 0, summary: "No report reminders today." };
    let sent = 0;
    for (const report of await this.prisma.savedReport.findMany({ where: { organizationId, reminder: { in: due } } })) {
      const owner = await this.prisma.user.findFirst({ where: { id: report.ownerId, organizationId, status: UserStatus.ACTIVE, role: { not: UserRole.PATIENT } }, select: { role: true } });
      // Someone whose role changed may no longer open reports.
      if (!owner || !permissionsForRole(owner.role).includes(Permission.ReportsFinancial)) continue;
      const fresh = await this.prisma.automationMarker.createMany({ data: [{ organizationId, key: "REPORT_REMINDERS", entityId: report.id, marker: today }], skipDuplicates: true });
      if (!fresh.count) continue;
      await this.notifications.notifyUser(organizationId, report.ownerId, { type: "REPORT_READY", title: `Time to run your report: ${report.name}`, link: `/dashboard/custom-reports?report=${report.id}` });
      sent += 1;
    }
    return { items: sent, summary: `Sent ${sent} report reminder${sent === 1 ? "" : "s"}.` };
  }
}

function matches(value: Value, kind: Kind, filter: ReportConfig["filters"][number]): boolean {
  const wanted = filter.value.trim();
  if (kind === "money") {
    if (value === null) return filter.operator === "is_not";
    const order = new Prisma.Decimal(value).comparedTo(wanted);
    return { is: order === 0, is_not: order !== 0, at_least: order >= 0, at_most: order <= 0, contains: false }[filter.operator];
  }
  const actual = (value ?? "").toLowerCase();
  const target = wanted.toLowerCase();
  switch (filter.operator) {
    case "is":
      return actual === target;
    case "is_not":
      return actual !== target;
    case "contains":
      return actual.includes(target);
    case "at_least":
      return value !== null && actual >= target;
    case "at_most":
      return value !== null && actual <= target;
  }
}
