// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Payer performance and practice operations, computed from what MedSync has recorded.
import { BadRequestException, Injectable } from "@nestjs/common";
import { AppointmentStatus, ClaimStatus, PaymentStatus, Prisma, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { zonedParts, zonedTimeToUtc, addDays as addLocalDays } from "../../platform/common/zoned-time";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { amount, money, ZERO } from "./billing-rules";
import { claimFinancials } from "./claim-scrubber";

const MAX_DAYS = 731;
const DAY = 86_400_000;
const S = ClaimStatus;
/** The first of these recorded after submission is the payer's first answer. */
const OUTCOMES: ClaimStatus[] = [S.ACKNOWLEDGED, S.IN_ADJUDICATION, S.REJECTED, S.DENIED, S.PAID, S.PARTIALLY_PAID];
const COUNTED_PAYMENTS: PaymentStatus[] = [PaymentStatus.POSTED, PaymentStatus.RECONCILED];
const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

const rate = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : null);

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round(((sorted[middle - 1] + sorted[middle]) / 2) * 10) / 10;
}

function average(values: number[]): number | null {
  return values.length ? Math.round((values.reduce((total, value) => total + value, 0) / values.length) * 10) / 10 : null;
}

function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

/**
 * Payer performance and practice operations, computed from what MedSync has
 * recorded. Every figure ships with its definition; rates are percentages with
 * one decimal, null when there is nothing to divide by.
 */
@Injectable()
export class PerformanceReportService {
  constructor(private readonly prisma: PrismaService) {}

  private period(fromDate: string, toDate: string, timeZone: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate) || fromDate > toDate) throw new BadRequestException("Choose a valid period.");
    const from = zonedTimeToUtc(fromDate, "00:00", timeZone);
    const to = zonedTimeToUtc(addLocalDays(toDate, 1), "00:00", timeZone);
    if ((to.getTime() - from.getTime()) / DAY > MAX_DAYS) throw new BadRequestException("Reports cover at most two years.");
    return { from, to };
  }

  private async timeZone(user: AuthenticatedUser) {
    return (await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { timezone: true } }))?.timezone ?? "America/New_York";
  }

  /* ---------- Payer scorecard ---------- */

  async payerScorecard(fromDate: string, toDate: string, user: AuthenticatedUser) {
    const timeZone = await this.timeZone(user);
    const { from, to } = this.period(fromDate, toDate, timeZone);
    const claims = await this.prisma.claim.findMany({
      where: { organizationId: user.organizationId, submittedAt: { gte: from, lt: to } },
      select: {
        payerName: true,
        submittedAt: true,
        billedAmount: true, transferredToSecondary: true,
        statusEvents: { orderBy: { createdAt: "asc" }, select: { toStatus: true, createdAt: true } },
        allocations: { select: { amount: true, adjustment: true, patientResponsibility: true, payment: { select: { source: true, status: true, paymentDate: true } } } },
        refunds: { select: { amount: true, status: true } },
        _count: { select: { denials: true } },
      },
    });

    type Row = {
      submitted: number; responded: number; firstPass: number; denied: number; rejected: number; awaiting: number;
      paid: number; daysToPay: number[]; billed: Prisma.Decimal; payerPaid: Prisma.Decimal; outstanding: Prisma.Decimal;
    };
    const blank = (): Row => ({ submitted: 0, responded: 0, firstPass: 0, denied: 0, rejected: 0, awaiting: 0, paid: 0, daysToPay: [], billed: ZERO, payerPaid: ZERO, outstanding: ZERO });
    const payers = new Map<string, Row>();
    const total = blank();

    for (const claim of claims) {
      const row = payers.get(claim.payerName) ?? blank();
      const firstSubmission = claim.statusEvents.find((event) => event.toStatus === S.SUBMITTED);
      const outcome = firstSubmission ? claim.statusEvents.find((event) => event.createdAt >= firstSubmission.createdAt && OUTCOMES.includes(event.toStatus)) : undefined;
      const payerPayments = claim.allocations.filter((allocation) => allocation.payment.source !== "PATIENT" && COUNTED_PAYMENTS.includes(allocation.payment.status));
      const firstPaid = payerPayments.map((allocation) => allocation.payment.paymentDate).sort((a, b) => a.getTime() - b.getTime())[0];
      const financials = claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary);

      for (const target of [row, total]) {
        target.submitted += 1;
        if (outcome) {
          target.responded += 1;
          if (outcome.toStatus === S.REJECTED) target.rejected += 1;
          else if (outcome.toStatus !== S.DENIED) target.firstPass += 1;
        } else {
          target.awaiting += 1;
        }
        if (claim._count.denials > 0) target.denied += 1;
        if (firstPaid) {
          target.paid += 1;
          target.daysToPay.push(Math.max(0, Math.round((firstPaid.getTime() - claim.submittedAt!.getTime()) / DAY)));
        }
        target.billed = target.billed.plus(money(claim.billedAmount));
        target.payerPaid = target.payerPaid.plus(financials.payerPaid);
        target.outstanding = target.outstanding.plus(financials.insuranceBalance);
      }
      payers.set(claim.payerName, row);
    }

    const present = (row: Row) => ({
      claimsSubmitted: row.submitted,
      withPayerResponse: row.responded,
      awaitingResponse: row.awaiting,
      firstPassAccepted: row.firstPass,
      firstPassRate: rate(row.firstPass, row.responded),
      rejected: row.rejected,
      claimsDenied: row.denied,
      denialRate: rate(row.denied, row.submitted),
      claimsPaid: row.paid,
      averageDaysToPay: average(row.daysToPay),
      medianDaysToPay: median(row.daysToPay),
      billed: amount(row.billed),
      payerPaid: amount(row.payerPaid),
      outstanding: amount(row.outstanding),
    });

    return {
      period: { from: fromDate, to: toDate },
      totals: present(total),
      payers: [...payers.entries()].map(([payerName, row]) => ({ payerName, ...present(row) })).sort((a, b) => b.claimsSubmitted - a.claimsSubmitted),
      definitions: {
        claimsSubmitted: "Claims first submitted in the period.",
        firstPassRate: "Of submitted claims with a payer response recorded, the share whose first response was not a rejection or denial. Claims still awaiting a response are left out, not counted as accepted.",
        denialRate: "Submitted claims with at least one denial recorded, divided by claims submitted.",
        daysToPay: "Days from submission to the payment date of the first posted payer payment, for claims paid so far.",
        outstanding: "What the payer still owes on these claims today.",
      },
    };
  }

  /* ---------- Operations ---------- */

  async operations(fromDate: string, toDate: string, user: AuthenticatedUser) {
    const timeZone = await this.timeZone(user);
    const { from, to } = this.period(fromDate, toDate, timeZone);
    const now = new Date();
    const appointments = await this.prisma.appointment.findMany({
      where: {
        organizationId: user.organizationId,
        startsAt: { gte: from, lt: to },
        // Clinicians see their own schedule's figures.
        ...(user.role === UserRole.DOCTOR ? { provider: { userId: user.id } } : {}),
      },
      select: { startsAt: true, status: true, bookedVia: true, checkedInAt: true, startedAt: true, cancelledAt: true, provider: { select: { fullName: true } } },
    });

    type Row = { booked: number; cancelled: number; lateCancelled: number; due: number; noShows: number; seen: number; waits: number[] };
    const blank = (): Row => ({ booked: 0, cancelled: 0, lateCancelled: 0, due: 0, noShows: 0, seen: 0, waits: [] });
    const total = blank();
    const byClinician = new Map<string, Row>();
    const byWeekday = new Map<string, Row>(WEEKDAYS.map((day) => [day, blank()]));
    const arrival: number[] = [];
    const channels = new Map<string, number>();

    for (const appointment of appointments) {
      const weekday = zonedParts(appointment.startsAt, timeZone).weekday;
      const clinician = byClinician.get(appointment.provider.fullName) ?? blank();
      const cancelled = appointment.status === AppointmentStatus.CANCELLED;
      const late = cancelled && appointment.cancelledAt !== null && appointment.startsAt.getTime() - appointment.cancelledAt.getTime() < DAY;
      // Visits whose time has passed and weren't cancelled: the base for no-show rates.
      const due = !cancelled && appointment.startsAt < now;
      const seen = appointment.checkedInAt !== null;
      const wait = appointment.checkedInAt && appointment.startedAt ? Math.max(0, Math.round((appointment.startedAt.getTime() - appointment.checkedInAt.getTime()) / 60_000)) : null;

      for (const row of [total, clinician, byWeekday.get(weekday)!]) {
        row.booked += 1;
        if (cancelled) row.cancelled += 1;
        if (late) row.lateCancelled += 1;
        if (due) row.due += 1;
        if (appointment.status === AppointmentStatus.NO_SHOW) row.noShows += 1;
        if (seen) row.seen += 1;
        if (wait !== null) row.waits.push(wait);
      }
      byClinician.set(appointment.provider.fullName, clinician);
      if (appointment.checkedInAt) arrival.push(Math.round((appointment.checkedInAt.getTime() - appointment.startsAt.getTime()) / 60_000));
      channels.set(appointment.bookedVia, (channels.get(appointment.bookedVia) ?? 0) + 1);
    }

    const present = (row: Row) => ({
      booked: row.booked,
      cancelled: row.cancelled,
      cancellationRate: rate(row.cancelled, row.booked),
      lateCancellations: row.lateCancelled,
      noShows: row.noShows,
      noShowRate: rate(row.noShows, row.due),
      checkedIn: row.seen,
      averageWaitMinutes: average(row.waits),
      medianWaitMinutes: median(row.waits),
      longWait90thPercentileMinutes: percentile(row.waits, 90),
      waitsMeasured: row.waits.length,
    });

    return {
      period: { from: fromDate, to: toDate },
      scope: user.role === UserRole.DOCTOR ? "MY_SCHEDULE" : "ORGANIZATION",
      totals: present(total),
      byWeekday: WEEKDAYS.map((day) => ({ weekday: day, ...present(byWeekday.get(day)!) })),
      byClinician: [...byClinician.entries()].map(([clinician, row]) => ({ clinician, ...present(row) })).sort((a, b) => b.booked - a.booked),
      arrival: { medianMinutesFromStart: median(arrival), measured: arrival.length },
      bookingChannels: [...channels.entries()].map(([channel, count]) => ({ channel, count })).sort((a, b) => b.count - a.count),
      definitions: {
        noShowRate: "Visits marked no-show, divided by visits whose time has passed and that weren't cancelled.",
        cancellationRate: "Cancelled visits divided by all visits booked for the period. Late cancellations are those made less than 24 hours before the start.",
        wait: "Minutes from check-in to the visit being started, for visits with both recorded.",
        arrival: "Minutes from the booked start time to check-in; negative means the patient checked in early.",
      },
    };
  }
}
