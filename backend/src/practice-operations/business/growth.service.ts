// API › Practice operations › business · business logic (service) · used by: Admin and staff (practice growth, tasks)
// What it does: Practice growth: where new patients come from (referral sources) and whether patients come back (retention, and a recall list of lapsed patients).
import { BadRequestException, Injectable } from "@nestjs/common";
import { AppointmentStatus, PatientStatus, PaymentStatus, Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { amount, money, ZERO } from "../../revenue-cycle/billing/billing-rules";
import { recordAudit } from "../../platform/common/audit";
import { DATE_PATTERN, zonedDayRange, zonedParts } from "../../platform/common/zoned-time";
import { PrismaService } from "../../platform/prisma/prisma.service";

/** Used until the practice sets its own list. */
export const DEFAULT_REFERRAL_SOURCES = [
  "Doctor referral",
  "Friend or family",
  "Existing patient",
  "Google search",
  "Google Maps / reviews",
  "Social media",
  "Insurance directory",
  "Advertising",
  "Event or community",
  "Walk-in",
  "Other",
];

const NOT_RECORDED = "Not recorded";
const DAY = 86_400_000;

/**
 * Practice growth: where new patients come from (referral sources) and whether
 * patients come back (retention, and a recall list of lapsed patients).
 */
@Injectable()
export class GrowthService {
  constructor(private readonly prisma: PrismaService) {}

  async sources(user: AuthenticatedUser) {
    const organization = await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { referralSources: true } });
    const custom = organization?.referralSources ?? [];
    return { sources: custom.length ? custom : DEFAULT_REFERRAL_SOURCES, custom: custom.length > 0, defaults: DEFAULT_REFERRAL_SOURCES };
  }

  async saveSources(input: string[], user: AuthenticatedUser, ipAddress?: string) {
    if (!Array.isArray(input)) throw new BadRequestException("Send a list of referral sources.");
    const seen = new Set<string>();
    const sources: string[] = [];
    for (const raw of input) {
      const value = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
      if (!value) continue;
      if (value.length > 60) throw new BadRequestException("Keep each referral source under 60 characters.");
      if (value.toLowerCase() === NOT_RECORDED.toLowerCase()) throw new BadRequestException(`"${NOT_RECORDED}" is reserved.`);
      if (seen.has(value.toLowerCase())) continue;
      seen.add(value.toLowerCase());
      sources.push(value);
    }
    if (sources.length > 40) throw new BadRequestException("Use 40 referral sources or fewer.");
    await this.prisma.organization.update({ where: { id: user.organizationId }, data: { referralSources: sources } });
    await recordAudit(this.prisma, user, "REFERRAL_SOURCES_UPDATED", "Organization", user.organizationId, { details: { count: sources.length }, ipAddress });
    return this.sources(user);
  }

  private async period(user: AuthenticatedUser, from: string, to: string) {
    if (!DATE_PATTERN.test(from ?? "") || !DATE_PATTERN.test(to ?? "") || from > to) throw new BadRequestException("Choose a valid period.");
    if (Date.parse(to) - Date.parse(from) > 2 * 366 * DAY) throw new BadRequestException("Choose a period of two years or less.");
    const organization = await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { timezone: true } });
    const timeZone = organization?.timezone ?? "America/New_York";
    return { start: zonedDayRange(from, timeZone).start, end: zonedDayRange(to, timeZone).end, timeZone };
  }

  /** New patients in the period, grouped by how they heard about the practice. */
  async referralReport(user: AuthenticatedUser, from: string, to: string) {
    const { start, end } = await this.period(user, from, to);
    const showRevenue = user.permissions.includes(Permission.ReportsFinancial);
    const patients = await this.prisma.patient.findMany({
      where: { organizationId: user.organizationId, createdAt: { gte: start, lt: end } },
      select: { id: true, referralSource: true, referralDetail: true, appointments: { where: { status: AppointmentStatus.COMPLETED }, select: { id: true }, take: 1 } },
    });
    const ids = patients.map((patient) => patient.id);

    const revenue = new Map<string, Prisma.Decimal>();
    if (showRevenue && ids.length) {
      const [allocations, sales] = await Promise.all([
        this.prisma.paymentAllocation.findMany({
          where: { organizationId: user.organizationId, claim: { patientId: { in: ids } }, payment: { status: { in: [PaymentStatus.POSTED, PaymentStatus.RECONCILED] } } },
          select: { amount: true, claim: { select: { patientId: true } } },
        }),
        this.prisma.sale.findMany({
          where: { organizationId: user.organizationId, patientId: { in: ids }, status: { not: "VOID" } },
          select: { patientId: true, paidAmount: true, tipAmount: true },
        }),
      ]);
      for (const allocation of allocations) {
        revenue.set(allocation.claim.patientId, (revenue.get(allocation.claim.patientId) ?? ZERO).plus(money(allocation.amount)));
      }
      for (const sale of sales) {
        // Tips go to staff, not the practice.
        const kept = Prisma.Decimal.max(ZERO, money(sale.paidAmount).minus(money(sale.tipAmount)));
        revenue.set(sale.patientId!, (revenue.get(sale.patientId!) ?? ZERO).plus(kept));
      }
    }

    const groups = new Map<string, { patients: number; seen: number; revenue: Prisma.Decimal }>();
    const referrers = new Map<string, { name: string; source: string; patients: number }>();
    for (const patient of patients) {
      const source = patient.referralSource?.trim() || NOT_RECORDED;
      const entry = groups.get(source) ?? { patients: 0, seen: 0, revenue: ZERO };
      entry.patients += 1;
      if (patient.appointments.length) entry.seen += 1;
      entry.revenue = entry.revenue.plus(revenue.get(patient.id) ?? ZERO);
      groups.set(source, entry);
      const detail = patient.referralDetail?.trim();
      if (detail) {
        const key = `${source}\u0000${detail.toLowerCase()}`;
        const referrer = referrers.get(key) ?? { name: detail, source, patients: 0 };
        referrer.patients += 1;
        referrers.set(key, referrer);
      }
    }
    const total = patients.length;
    return {
      from,
      to,
      showRevenue,
      totalNewPatients: total,
      recorded: patients.filter((patient) => patient.referralSource?.trim()).length,
      rows: [...groups.entries()]
        .map(([source, entry]) => ({
          source,
          patients: entry.patients,
          share: total ? Math.round((entry.patients / total) * 1000) / 10 : 0,
          seen: entry.seen,
          revenue: showRevenue ? amount(entry.revenue) : null,
          revenuePerPatient: showRevenue && entry.patients ? amount(entry.revenue.dividedBy(entry.patients).toDecimalPlaces(2)) : null,
        }))
        .sort((a, b) => (a.source === NOT_RECORDED ? 1 : 0) - (b.source === NOT_RECORDED ? 1 : 0) || b.patients - a.patients),
      topReferrers: [...referrers.values()].sort((a, b) => b.patients - a.patients || a.name.localeCompare(b.name)).slice(0, 15),
    };
  }

  /**
   * Retention: of the patients whose first completed visit fell in the period, how
   * many came back (and how fast), overall and by the provider who first saw them.
   * Also lists active patients who haven't been seen in a while and have nothing booked.
   */
  async retentionReport(user: AuthenticatedUser, from: string, to: string, lapsedDays = 90) {
    const { start, end, timeZone } = await this.period(user, from, to);
    if (!Number.isInteger(lapsedDays) || lapsedDays < 14 || lapsedDays > 1095) throw new BadRequestException("Choose between 14 and 1,095 days for lapsed patients.");
    const org = user.organizationId;
    const now = new Date();

    const firstVisits = await this.prisma.appointment.groupBy({
      by: ["patientId"],
      where: { organizationId: org, status: AppointmentStatus.COMPLETED },
      _min: { startsAt: true },
      _max: { startsAt: true },
      _count: { _all: true },
    });
    const cohortIds = firstVisits.filter((row) => row._min.startsAt && row._min.startsAt >= start && row._min.startsAt < end).map((row) => row.patientId);

    const [cohortVisits, upcoming, providers] = await Promise.all([
      cohortIds.length
        ? this.prisma.appointment.findMany({
            where: { organizationId: org, patientId: { in: cohortIds }, status: AppointmentStatus.COMPLETED },
            select: { patientId: true, providerId: true, startsAt: true },
            orderBy: { startsAt: "asc" },
          })
        : [],
      this.prisma.appointment.findMany({
        where: { organizationId: org, startsAt: { gte: now }, status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED, AppointmentStatus.CHECKED_IN] } },
        select: { patientId: true },
        distinct: ["patientId"],
      }),
      this.prisma.provider.findMany({ where: { organizationId: org }, select: { id: true, fullName: true } }),
    ]);
    const booked = new Set(upcoming.map((row) => row.patientId));
    const providerName = new Map(providers.map((provider) => [provider.id, provider.fullName]));

    const byPatient = new Map<string, Array<{ providerId: string; startsAt: Date }>>();
    for (const visit of cohortVisits) {
      const list = byPatient.get(visit.patientId) ?? [];
      list.push(visit);
      byPatient.set(visit.patientId, list);
    }

    type Bucket = { newPatients: number; returned: number; returned30: number; returned90: number; rebookedOnly: number; visits: number; gapDays: number[] };
    const blank = (): Bucket => ({ newPatients: 0, returned: 0, returned30: 0, returned90: 0, rebookedOnly: 0, visits: 0, gapDays: [] });
    const overall = blank();
    const perProvider = new Map<string, Bucket>();
    for (const [patientId, visits] of byPatient) {
      const [first, second] = visits;
      const bucket = perProvider.get(first.providerId) ?? blank();
      for (const target of [overall, bucket]) {
        target.newPatients += 1;
        target.visits += visits.length;
        if (second) {
          const gap = Math.round((second.startsAt.getTime() - first.startsAt.getTime()) / DAY);
          target.returned += 1;
          target.gapDays.push(gap);
          if (gap <= 30) target.returned30 += 1;
          if (gap <= 90) target.returned90 += 1;
        } else if (booked.has(patientId)) {
          target.rebookedOnly += 1;
        }
      }
      perProvider.set(first.providerId, bucket);
    }
    const rate = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);
    const median = (values: number[]) => {
      if (!values.length) return null;
      const sorted = [...values].sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
    };
    const summarize = (bucket: Bucket) => ({
      newPatients: bucket.newPatients,
      returned: bucket.returned,
      returnRate: rate(bucket.returned, bucket.newPatients),
      returnedWithin30: rate(bucket.returned30, bucket.newPatients),
      returnedWithin90: rate(bucket.returned90, bucket.newPatients),
      /** Not back yet but have a visit booked. */
      bookedToReturn: bucket.rebookedOnly,
      averageVisits: bucket.newPatients ? Math.round((bucket.visits / bucket.newPatients) * 10) / 10 : 0,
      medianDaysToReturn: median(bucket.gapDays),
    });

    // Recall list: active, last seen more than lapsedDays ago (within 3 years), nothing booked.
    const cutoff = new Date(now.getTime() - lapsedDays * DAY);
    const floor = new Date(now.getTime() - 3 * 365 * DAY);
    const lapsedRows = firstVisits
      .filter((row) => row._max.startsAt && row._max.startsAt < cutoff && row._max.startsAt >= floor && !booked.has(row.patientId))
      .sort((a, b) => b._max.startsAt!.getTime() - a._max.startsAt!.getTime());
    const lapsedPatients = lapsedRows.length
      ? await this.prisma.patient.findMany({
          where: { organizationId: org, id: { in: lapsedRows.slice(0, 1000).map((row) => row.patientId) }, status: PatientStatus.ACTIVE },
          select: { id: true, firstName: true, lastName: true, phone: true, email: true },
        })
      : [];
    const patientById = new Map(lapsedPatients.map((patient) => [patient.id, patient]));
    const lapsed = lapsedRows
      .filter((row) => patientById.has(row.patientId))
      .slice(0, 200)
      .map((row) => {
        const patient = patientById.get(row.patientId)!;
        return {
          patientId: patient.id,
          name: `${patient.firstName} ${patient.lastName}`,
          phone: patient.phone,
          email: patient.email,
          lastVisit: zonedParts(row._max.startsAt!, timeZone).date,
          daysSince: Math.floor((now.getTime() - row._max.startsAt!.getTime()) / DAY),
          totalVisits: row._count._all,
        };
      });

    return {
      from,
      to,
      lapsedDays,
      overall: summarize(overall),
      providers: [...perProvider.entries()]
        .map(([providerId, bucket]) => ({ providerId, name: providerName.get(providerId) ?? "Former provider", ...summarize(bucket) }))
        .sort((a, b) => b.newPatients - a.newPatients),
      lapsed,
      lapsedTotal: lapsedRows.filter((row) => patientById.has(row.patientId)).length,
    };
  }
}
