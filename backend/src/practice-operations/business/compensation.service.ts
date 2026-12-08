// API › Practice operations › business · business logic (service) · used by: Admin and staff (practice growth, tasks)
// What it does: Commissions: each staff member's pay plan, and what it earns in a period.
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { EncounterStatus, PaymentStatus, Prisma, UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { amount, money, ZERO } from "../../revenue-cycle/billing/billing-rules";
import { recordAudit } from "../../platform/common/audit";
import { addDays, DATE_PATTERN, zonedDayRange } from "../../platform/common/zoned-time";
import { currencyOf, limitIn, moneyText } from "../../platform/common/currency";
import { PrismaService } from "../../platform/prisma/prisma.service";

export type PlanInput = {
  servicePercent?: number;
  serviceBasis?: string;
  perVisitAmount?: number;
  productPercent?: number;
  packagePercent?: number;
};

const personName = (person: { firstName: string | null; lastName: string | null; email: string }) =>
  [person.firstName, person.lastName].filter(Boolean).join(" ") || person.email;

const cents = (value: Prisma.Decimal) => value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

/**
 * Commissions: each staff member's pay plan, and what it earns in a period.
 *  - Services (clinicians): a percentage of what was collected on (or billed to) their
 *    claims, plus a flat amount for each signed visit.
 *  - Sales (anyone at the desk): a percentage of products and packages they rang up,
 *    before tax and after discounts.
 *  - Tips given to them at the desk, passed through in full.
 */
@Injectable()
export class CompensationService {
  constructor(private readonly prisma: PrismaService) {}

  async plans(user: AuthenticatedUser) {
    const staff = await this.prisma.user.findMany({
      where: { organizationId: user.organizationId, role: { not: UserRole.PATIENT }, OR: [{ status: UserStatus.ACTIVE }, { compensationPlan: { isNot: null } }] },
      select: { id: true, firstName: true, lastName: true, email: true, role: true, status: true, providerProfile: { select: { id: true } }, compensationPlan: true },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
    return {
      staff: staff.map((row) => ({
        userId: row.id,
        name: personName(row),
        role: row.role,
        active: row.status === UserStatus.ACTIVE,
        isProvider: Boolean(row.providerProfile),
        plan: row.compensationPlan ? this.presentPlan(row.compensationPlan) : null,
      })),
    };
  }

  private presentPlan(plan: { servicePercent: Prisma.Decimal; serviceBasis: string; perVisitAmount: Prisma.Decimal; productPercent: Prisma.Decimal; packagePercent: Prisma.Decimal; updatedAt: Date }) {
    return {
      servicePercent: Number(plan.servicePercent),
      serviceBasis: plan.serviceBasis as "COLLECTED" | "BILLED",
      perVisitAmount: amount(money(plan.perVisitAmount)),
      productPercent: Number(plan.productPercent),
      packagePercent: Number(plan.packagePercent),
      updatedAt: plan.updatedAt,
    };
  }

  async savePlan(userId: string, input: PlanInput, user: AuthenticatedUser, ipAddress?: string) {
    const staff = await this.prisma.user.findFirst({ where: { id: userId, organizationId: user.organizationId, role: { not: UserRole.PATIENT } }, select: { id: true } });
    if (!staff) throw new NotFoundException("Staff member not found.");
    const percent = (value: number | undefined, label: string) => {
      const number = value ?? 0;
      if (!Number.isFinite(number) || number < 0 || number > 100) throw new BadRequestException(`${label} must be between 0 and 100 percent.`);
      return new Prisma.Decimal(number).toDecimalPlaces(2);
    };
    const basis = input.serviceBasis ?? "COLLECTED";
    if (basis !== "COLLECTED" && basis !== "BILLED") throw new BadRequestException("Pay services on what was collected or what was billed.");
    const perVisit = input.perVisitAmount ?? 0;
    const currency = await currencyOf(this.prisma, user.organizationId);
    if (!Number.isFinite(perVisit) || perVisit < 0 || perVisit > limitIn(currency, 10_000)) {
      throw new BadRequestException(`The amount per visit can be up to ${moneyText(limitIn(currency, 10_000), currency)}.`);
    }
    const data = {
      servicePercent: percent(input.servicePercent, "Service commission"),
      serviceBasis: basis,
      perVisitAmount: new Prisma.Decimal(perVisit).toDecimalPlaces(2),
      productPercent: percent(input.productPercent, "Product commission"),
      packagePercent: percent(input.packagePercent, "Package commission"),
      updatedById: user.id,
    };
    const plan = await this.prisma.compensationPlan.upsert({
      where: { userId: staff.id },
      create: { ...data, organizationId: user.organizationId, userId: staff.id },
      update: data,
    });
    await recordAudit(this.prisma, user, "COMPENSATION_PLAN_SAVED", "User", staff.id, { ipAddress });
    return this.presentPlan(plan);
  }

  async removePlan(userId: string, user: AuthenticatedUser, ipAddress?: string) {
    const removed = await this.prisma.compensationPlan.deleteMany({ where: { userId, organizationId: user.organizationId } });
    if (!removed.count) throw new NotFoundException("This staff member has no pay plan.");
    await recordAudit(this.prisma, user, "COMPENSATION_PLAN_REMOVED", "User", userId, { ipAddress });
    return { removed: true };
  }

  private async period(user: AuthenticatedUser, from: string, to: string) {
    if (!DATE_PATTERN.test(from ?? "") || !DATE_PATTERN.test(to ?? "") || from > to) throw new BadRequestException("Choose a valid period.");
    if (Date.parse(to) - Date.parse(from) > 366 * 86_400_000) throw new BadRequestException("Choose a period of a year or less.");
    const organization = await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { timezone: true } });
    const timeZone = organization?.timezone ?? "America/New_York";
    return {
      start: zonedDayRange(from, timeZone).start,
      end: zonedDayRange(to, timeZone).end,
      // Claim service dates and payment dates are calendar dates stored at UTC midnight.
      dateStart: new Date(`${from}T00:00:00Z`),
      dateEnd: new Date(`${addDays(to, 1)}T00:00:00Z`),
    };
  }

  /** Payout report for everyone (onlyUserId unset) or one staff member. */
  async report(user: AuthenticatedUser, from: string, to: string, onlyUserId?: string) {
    const { start, end, dateStart, dateEnd } = await this.period(user, from, to);
    const org = user.organizationId;
    const staffWhere: Prisma.UserWhereInput = { organizationId: org, role: { not: UserRole.PATIENT }, ...(onlyUserId ? { id: onlyUserId } : {}) };

    const [staff, tipRows, saleLines] = await Promise.all([
      this.prisma.user.findMany({
        where: staffWhere,
        select: { id: true, firstName: true, lastName: true, email: true, role: true, providerProfile: { select: { id: true } }, compensationPlan: true },
      }),
      this.prisma.sale.groupBy({
        by: ["tipUserId"],
        where: { organizationId: org, status: { not: "VOID" }, soldAt: { gte: start, lt: end }, tipUserId: onlyUserId ? onlyUserId : { not: null } },
        _sum: { tipAmount: true },
      }),
      this.prisma.saleLine.findMany({
        where: {
          organizationId: org,
          kind: { in: ["PRODUCT", "PACKAGE", "MEMBERSHIP"] },
          sale: { status: { not: "VOID" }, kind: "SALE", soldAt: { gte: start, lt: end }, ...(onlyUserId ? { createdById: onlyUserId } : {}) },
        },
        select: { kind: true, total: true, tax: true, sale: { select: { createdById: true } } },
      }),
    ]);

    const tips = new Map(tipRows.map((row) => [row.tipUserId as string, money(row._sum.tipAmount)]));
    const products = new Map<string, Prisma.Decimal>();
    const packages = new Map<string, Prisma.Decimal>();
    for (const line of saleLines) {
      const target = line.kind === "PRODUCT" ? products : packages;
      const seller = line.sale.createdById;
      target.set(seller, (target.get(seller) ?? ZERO).plus(money(line.total).minus(money(line.tax))));
    }

    // Service figures only for clinicians with a plan or who are being asked about.
    const providerIds = staff.filter((row) => row.providerProfile && (row.compensationPlan || onlyUserId)).map((row) => row.providerProfile!.id);
    const [visitRows, billedRows, allocations] = providerIds.length
      ? await Promise.all([
          this.prisma.encounter.groupBy({
            by: ["providerId"],
            where: { organizationId: org, providerId: { in: providerIds }, status: { in: [EncounterStatus.SIGNED, EncounterStatus.AMENDED] }, serviceAt: { gte: start, lt: end } },
            _count: { _all: true },
          }),
          this.prisma.claim.groupBy({
            by: ["providerId"],
            where: { organizationId: org, providerId: { in: providerIds }, payerSequence: "PRIMARY", status: { not: "CLOSED" }, serviceDate: { gte: dateStart, lt: dateEnd } },
            _sum: { billedAmount: true },
          }),
          this.prisma.paymentAllocation.findMany({
            where: {
              organizationId: org,
              claim: { providerId: { in: providerIds } },
              payment: { status: { in: [PaymentStatus.POSTED, PaymentStatus.RECONCILED] }, paymentDate: { gte: dateStart, lt: dateEnd } },
            },
            select: { amount: true, claim: { select: { providerId: true } } },
          }),
        ])
      : [[], [], []];
    const visits = new Map(visitRows.map((row) => [row.providerId, row._count._all]));
    const billed = new Map(billedRows.map((row) => [row.providerId, money(row._sum.billedAmount)]));
    const collected = new Map<string, Prisma.Decimal>();
    for (const allocation of allocations) {
      const key = allocation.claim.providerId;
      collected.set(key, (collected.get(key) ?? ZERO).plus(money(allocation.amount)));
    }

    const rows = staff
      .filter((row) => row.compensationPlan || tips.has(row.id) || onlyUserId)
      .map((row) => {
        const plan = row.compensationPlan;
        const providerId = row.providerProfile?.id;
        const visitCount = providerId ? visits.get(providerId) ?? 0 : 0;
        const billedAmount = providerId ? billed.get(providerId) ?? ZERO : ZERO;
        const collectedAmount = providerId ? collected.get(providerId) ?? ZERO : ZERO;
        const basis = plan?.serviceBasis === "BILLED" ? billedAmount : collectedAmount;
        const serviceCommission = plan ? cents(basis.times(plan.servicePercent).dividedBy(100)) : ZERO;
        const visitPay = plan ? cents(money(plan.perVisitAmount).times(visitCount)) : ZERO;
        const productSales = products.get(row.id) ?? ZERO;
        const packageSales = packages.get(row.id) ?? ZERO;
        const productCommission = plan ? cents(productSales.times(plan.productPercent).dividedBy(100)) : ZERO;
        const packageCommission = plan ? cents(packageSales.times(plan.packagePercent).dividedBy(100)) : ZERO;
        const tipAmount = tips.get(row.id) ?? ZERO;
        const total = serviceCommission.plus(visitPay).plus(productCommission).plus(packageCommission).plus(tipAmount);
        return {
          userId: row.id,
          name: personName(row),
          role: row.role,
          plan: plan ? this.presentPlan(plan) : null,
          visits: visitCount,
          billed: amount(billedAmount),
          collected: amount(collectedAmount),
          serviceCommission: amount(serviceCommission),
          visitPay: amount(visitPay),
          productSales: amount(productSales),
          productCommission: amount(productCommission),
          packageSales: amount(packageSales),
          packageCommission: amount(packageCommission),
          tips: amount(tipAmount),
          total: amount(total),
        };
      })
      .sort((a, b) => Number(b.total) - Number(a.total) || a.name.localeCompare(b.name));

    const totalOf = (key: "serviceCommission" | "visitPay" | "productCommission" | "packageCommission" | "tips" | "total") =>
      amount(rows.reduce((total, row) => total.plus(row[key]), ZERO));
    return {
      from,
      to,
      rows,
      totals: {
        serviceCommission: totalOf("serviceCommission"),
        visitPay: totalOf("visitPay"),
        productCommission: totalOf("productCommission"),
        packageCommission: totalOf("packageCommission"),
        tips: totalOf("tips"),
        total: totalOf("total"),
      },
    };
  }

  /** A staff member's own earnings for the period. */
  async mine(user: AuthenticatedUser, from: string, to: string) {
    const result = await this.report(user, from, to, user.id);
    const row = result.rows[0];
    return { from, to, hasPlan: Boolean(row?.plan), row: row ?? null };
  }
}
