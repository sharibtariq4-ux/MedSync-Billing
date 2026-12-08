// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Accounts receivable: unpaid insurance and patient balances grouped by age.
import { Injectable } from "@nestjs/common";
import { ClaimStatus } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { amount, ZERO } from "./billing-rules";
import { claimFinancials } from "./claim-scrubber";

/** Claims with the payer, still owing; age counts from submission (or service when unknown). */
const OPEN_AR: ClaimStatus[] = [ClaimStatus.SUBMITTED, ClaimStatus.ACKNOWLEDGED, ClaimStatus.IN_ADJUDICATION, ClaimStatus.PARTIALLY_PAID, ClaimStatus.DENIED];

export const AGING_BUCKETS = [
  { key: "0-30", min: 0, max: 30 },
  { key: "31-60", min: 31, max: 60 },
  { key: "61-90", min: 61, max: 90 },
  { key: "91-120", min: 91, max: 120 },
  { key: "120+", min: 121, max: Infinity },
] as const;
type BucketKey = (typeof AGING_BUCKETS)[number]["key"];

@Injectable()
export class ReceivablesService {
  constructor(private readonly prisma: PrismaService) {}

  async aging(user: AuthenticatedUser) {
    const now = Date.now();
    const claims = await this.prisma.claim.findMany({
      where: {
        organizationId: user.organizationId,
        OR: [{ status: { in: OPEN_AR } }, { status: ClaimStatus.PAID }],
      },
      select: {
        id: true, claimNumber: true, status: true, serviceDate: true, submittedAt: true, payerName: true, payerId: true, assignedToId: true, billedAmount: true, transferredToSecondary: true,
        patient: { select: { id: true, firstName: true, lastName: true } },
        allocations: { select: { amount: true, adjustment: true, patientResponsibility: true, payment: { select: { source: true, status: true } } } },
        refunds: { select: { amount: true, status: true } },
      },
    });

    const bucketOf = (days: number): BucketKey => AGING_BUCKETS.find((bucket) => days >= bucket.min && days <= bucket.max)!.key;
    const emptyBuckets = () => Object.fromEntries(AGING_BUCKETS.map((bucket) => [bucket.key, ZERO])) as Record<BucketKey, typeof ZERO>;

    const totals = emptyBuckets();
    const byPayer = new Map<string, { payerName: string; buckets: Record<BucketKey, typeof ZERO>; total: typeof ZERO; claims: number }>();
    const insuranceRows = [];
    const patientRows = [];
    let patientTotal = ZERO;

    for (const claim of claims) {
      const financials = claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary);
      const from = (claim.submittedAt ?? claim.serviceDate).getTime();
      const days = Math.max(0, Math.floor((now - from) / 86_400_000));

      if (OPEN_AR.includes(claim.status) && financials.insuranceBalance.gt(ZERO)) {
        const bucket = bucketOf(days);
        totals[bucket] = totals[bucket].plus(financials.insuranceBalance);
        const key = claim.payerId ?? claim.payerName;
        const payer = byPayer.get(key) ?? { payerName: claim.payerName, buckets: emptyBuckets(), total: ZERO, claims: 0 };
        payer.buckets[bucket] = payer.buckets[bucket].plus(financials.insuranceBalance);
        payer.total = payer.total.plus(financials.insuranceBalance);
        payer.claims += 1;
        byPayer.set(key, payer);
        insuranceRows.push({
          id: claim.id,
          claimNumber: claim.claimNumber,
          status: claim.status,
          serviceDate: claim.serviceDate,
          submittedAt: claim.submittedAt,
          payerName: claim.payerName,
          patient: claim.patient,
          billed: amount(financials.billed),
          paid: amount(financials.payerPaid),
          balance: amount(financials.insuranceBalance),
          ageDays: days,
          assignedToId: claim.assignedToId,
          bucket,
        });
      }
      if (financials.patientBalance.gt(ZERO)) {
        patientTotal = patientTotal.plus(financials.patientBalance);
        patientRows.push({
          id: claim.id,
          claimNumber: claim.claimNumber,
          serviceDate: claim.serviceDate,
          patient: claim.patient,
          patientResponsibility: amount(financials.patientResponsibility),
          patientPaid: amount(financials.patientPaid),
          balance: amount(financials.patientBalance),
        });
      }
    }

    const insuranceTotal = Object.values(totals).reduce((total, value) => total.plus(value), ZERO);
    return {
      asOf: new Date(now).toISOString(),
      insurance: {
        total: amount(insuranceTotal),
        buckets: AGING_BUCKETS.map((bucket) => ({ key: bucket.key, amount: amount(totals[bucket.key]) })),
        byPayer: [...byPayer.values()]
          .sort((a, b) => b.total.comparedTo(a.total))
          .map((payer) => ({
            payerName: payer.payerName,
            claims: payer.claims,
            total: amount(payer.total),
            buckets: AGING_BUCKETS.map((bucket) => ({ key: bucket.key, amount: amount(payer.buckets[bucket.key]) })),
          })),
        claims: insuranceRows.sort((a, b) => b.ageDays - a.ageDays),
      },
      patient: { total: amount(patientTotal), claims: patientRows },
    };
  }
}
