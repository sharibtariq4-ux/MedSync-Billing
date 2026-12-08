// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Revenue cycle figures for a period, computed from claims, posted payments, denials and refunds.
import { BadRequestException, Injectable } from "@nestjs/common";
import { ClaimStatus, PaymentStatus, Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { amount, money, sum, ZERO } from "./billing-rules";
import { ReceivablesService } from "./receivables.service";

const MAX_DAYS = 731;
const COUNTED_PAYMENTS: PaymentStatus[] = [PaymentStatus.POSTED, PaymentStatus.RECONCILED];

/** Ratio as a percentage string with one decimal, or null when the base is zero. */
function percent(part: Prisma.Decimal, whole: Prisma.Decimal): string | null {
  return whole.isZero() ? null : part.dividedBy(whole).times(100).toFixed(1);
}

/**
 * Revenue cycle figures for a period, computed from claims, posted payments, denials
 * and refunds. Each figure's definition is returned with it so reports never imply
 * more precision or meaning than the data supports.
 */
@Injectable()
export class ReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly receivables: ReceivablesService,
  ) {}

  async revenue(fromDate: string, toDate: string, user: AuthenticatedUser) {
    const from = new Date(`${fromDate}T00:00:00Z`);
    const to = new Date(`${toDate}T23:59:59.999Z`);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) throw new BadRequestException("Choose a valid period.");
    if ((to.getTime() - from.getTime()) / 86_400_000 > MAX_DAYS) throw new BadRequestException("Reports cover at most two years.");
    const org = user.organizationId;

    const [claims, allocations, refunds, submissions, denials, ar] = await Promise.all([
      // Charges by date of service (excludes closed claims, which were voided or abandoned).
      this.prisma.claim.findMany({
        where: { organizationId: org, serviceDate: { gte: from, lte: to }, status: { not: ClaimStatus.CLOSED } },
        select: { id: true, billedAmount: true, payerSequence: true, serviceDate: true, payerName: true, status: true, provider: { select: { fullName: true } } },
      }),
      // Money by payment date.
      this.prisma.paymentAllocation.findMany({
        where: { organizationId: org, payment: { status: { in: COUNTED_PAYMENTS }, paymentDate: { gte: from, lte: to } } },
        select: {
          amount: true, adjustment: true, adjustmentGroup: true, patientResponsibility: true,
          payment: { select: { source: true, paymentDate: true, payerName: true } },
        },
      }),
      this.prisma.refund.findMany({ where: { organizationId: org, status: "ISSUED", issuedAt: { gte: from, lte: to } }, select: { amount: true } }),
      this.prisma.claimStatusEvent.findMany({
        where: { organizationId: org, toStatus: ClaimStatus.SUBMITTED, createdAt: { gte: from, lte: to } },
        select: { claimId: true },
      }),
      this.prisma.denial.findMany({
        where: { organizationId: org, createdAt: { gte: from, lte: to } },
        select: { claimId: true, reasonCode: true, groupCode: true, payerReason: true, deniedAmount: true, resolvedAt: true, appealStatus: true },
      }),
      this.receivables.aging(user),
    ]);

    // Secondary/tertiary claims re-bill the same visit, so charges count primary claims only.
    const charges = sum(claims.filter((claim) => claim.payerSequence === "PRIMARY").map((claim) => claim.billedAmount));
    const payer = allocations.filter((row) => row.payment.source === "PAYER");
    const patient = allocations.filter((row) => row.payment.source === "PATIENT");
    const payerPayments = sum(payer.map((row) => row.amount));
    const patientPayments = sum(patient.map((row) => row.amount));
    const contractual = sum(payer.filter((row) => row.adjustmentGroup === "CO").map((row) => row.adjustment));
    const otherAdjustments = sum(payer.filter((row) => row.adjustmentGroup !== "CO").map((row) => row.adjustment));
    const refunded = sum(refunds.map((refund) => refund.amount));
    const collected = payerPayments.plus(patientPayments).minus(refunded);

    const submittedClaims = new Set(submissions.map((row) => row.claimId));
    const deniedClaims = new Set(denials.map((row) => row.claimId));
    const deniedAmount = sum(denials.map((row) => money(row.deniedAmount)));

    // Average daily charges over the 90 days before the end of the period, for days in A/R.
    const ninetyStart = new Date(to.getTime() - 90 * 86_400_000);
    const recentCharges = await this.prisma.claim.aggregate({
      where: { organizationId: org, serviceDate: { gte: ninetyStart, lte: to }, status: { not: ClaimStatus.CLOSED }, payerSequence: "PRIMARY" },
      _sum: { billedAmount: true },
    });
    const dailyCharges = money(recentCharges._sum.billedAmount).dividedBy(90);
    const arTotal = money(ar.insurance.total).plus(money(ar.patient.total));

    // Breakdowns.
    const byPayer = new Map<string, { claims: number; billed: Prisma.Decimal; paid: Prisma.Decimal; denied: number }>();
    for (const claim of claims) {
      const row = byPayer.get(claim.payerName) ?? { claims: 0, billed: ZERO, paid: ZERO, denied: 0 };
      row.claims += 1;
      row.billed = row.billed.plus(claim.billedAmount);
      if (deniedClaims.has(claim.id)) row.denied += 1;
      byPayer.set(claim.payerName, row);
    }
    for (const row of payer) {
      const entry = byPayer.get(row.payment.payerName) ?? { claims: 0, billed: ZERO, paid: ZERO, denied: 0 };
      entry.paid = entry.paid.plus(row.amount);
      byPayer.set(row.payment.payerName, entry);
    }

    const byProvider = new Map<string, { claims: number; billed: Prisma.Decimal }>();
    for (const claim of claims.filter((candidate) => candidate.payerSequence === "PRIMARY")) {
      const row = byProvider.get(claim.provider.fullName) ?? { claims: 0, billed: ZERO };
      row.claims += 1;
      row.billed = row.billed.plus(claim.billedAmount);
      byProvider.set(claim.provider.fullName, row);
    }

    const reasons = new Map<string, { label: string; count: number; amount: Prisma.Decimal }>();
    for (const denial of denials) {
      const key = denial.reasonCode ? `${denial.groupCode ? `${denial.groupCode}-` : ""}${denial.reasonCode}` : "No code";
      const row = reasons.get(key) ?? { label: denial.payerReason, count: 0, amount: ZERO };
      row.count += 1;
      row.amount = row.amount.plus(money(denial.deniedAmount));
      reasons.set(key, row);
    }

    const months = new Map<string, { charges: Prisma.Decimal; collected: Prisma.Decimal }>();
    const month = (date: Date) => date.toISOString().slice(0, 7);
    for (let cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1)); cursor <= to; cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))) {
      months.set(month(cursor), { charges: ZERO, collected: ZERO });
    }
    for (const claim of claims) {
      const row = months.get(month(claim.serviceDate));
      if (row) row.charges = row.charges.plus(claim.billedAmount);
    }
    for (const row of allocations) {
      const entry = months.get(month(row.payment.paymentDate));
      if (entry) entry.collected = entry.collected.plus(row.amount);
    }

    return {
      period: { from: fromDate, to: toDate },
      totals: {
        claims: claims.length,
        charges: amount(charges),
        payerPayments: amount(payerPayments),
        patientPayments: amount(patientPayments),
        refunds: amount(refunded),
        collected: amount(collected),
        contractualAdjustments: amount(contractual),
        otherAdjustments: amount(otherAdjustments),
        claimsSubmitted: submittedClaims.size,
        claimsDenied: deniedClaims.size,
        deniedAmount: amount(deniedAmount),
        openDenials: denials.filter((denial) => !denial.resolvedAt).length,
      },
      rates: {
        denialRate: submittedClaims.size ? ((deniedClaims.size / submittedClaims.size) * 100).toFixed(1) : null,
        netCollectionRate: percent(collected, charges.minus(contractual)),
        daysInAr: dailyCharges.isZero() ? null : arTotal.dividedBy(dailyCharges).toFixed(0),
      },
      receivables: { insurance: ar.insurance.total, patient: ar.patient.total, buckets: ar.insurance.buckets },
      byPayer: [...byPayer.entries()]
        .map(([payerName, row]) => ({ payerName, claims: row.claims, billed: amount(row.billed), paid: amount(row.paid), denied: row.denied }))
        .sort((a, b) => Number(b.billed) - Number(a.billed)),
      byProvider: [...byProvider.entries()]
        .map(([provider, row]) => ({ provider, claims: row.claims, billed: amount(row.billed) }))
        .sort((a, b) => Number(b.billed) - Number(a.billed)),
      denialReasons: [...reasons.entries()]
        .map(([code, row]) => ({ code, label: row.label, count: row.count, amount: amount(row.amount) }))
        .sort((a, b) => b.count - a.count),
      monthly: [...months.entries()].map(([key, row]) => ({ month: key, charges: amount(row.charges), collected: amount(row.collected) })),
      definitions: {
        charges: "Billed amount of claims with a date of service in the period (closed claims excluded).",
        collected: "Payer and patient payments posted with a payment date in the period, less refunds issued in the period.",
        denialRate: "Claims with a denial recorded in the period, divided by claims submitted in the period.",
        netCollectionRate: "Collected divided by (charges minus contractual CO adjustments). Charges and payments are matched by period, not by claim, so short periods can read high or low.",
        daysInAr: "Current A/R (insurance plus patient) divided by average daily charges over the 90 days ending with the period.",
      },
    };
  }
}
