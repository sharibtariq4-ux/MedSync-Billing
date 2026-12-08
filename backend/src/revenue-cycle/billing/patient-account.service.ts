// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: The patient side of the account: write-offs and adjustments, collections, and payment plans.
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { ClaimStatus, PaymentStatus, Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { amount, money, sum, ZERO } from "./billing-rules";
import { claimFinancials } from "./claim-scrubber";

export const WRITE_OFF_REASONS = {
  SMALL_BALANCE: "Small balance",
  COURTESY: "Courtesy / professional discount",
  PROMPT_PAY: "Prompt-pay discount",
  HARDSHIP: "Financial hardship",
  BAD_DEBT: "Bad debt (sent to collections)",
  OTHER: "Other",
} as const;
export type WriteOffReason = keyof typeof WRITE_OFF_REASONS;

export const PLAN_FREQUENCIES = ["WEEKLY", "BIWEEKLY", "MONTHLY"] as const;
export type PlanFrequency = (typeof PLAN_FREQUENCIES)[number];

const COUNTED: PaymentStatus[] = [PaymentStatus.POSTED, PaymentStatus.RECONCILED];

function addPeriod(date: Date, frequency: string, count: number) {
  const next = new Date(date);
  if (frequency === "MONTHLY") next.setUTCMonth(next.getUTCMonth() + count);
  else next.setUTCDate(next.getUTCDate() + count * (frequency === "WEEKLY" ? 7 : 14));
  return next;
}

/**
 * The patient side of the account: write-offs and adjustments, collections, and
 * payment plans. Write-offs post as patient adjustments (a zero-amount payment with
 * an adjustment), so every balance, statement and report picks them up.
 */
@Injectable()
export class PatientAccountService {
  constructor(private readonly prisma: PrismaService) {}

  /** Claims where the patient owes something, oldest first. */
  private async openBalances(organizationId: string, patientId: string) {
    const claims = await this.prisma.claim.findMany({
      where: { organizationId, patientId, status: { not: ClaimStatus.CLOSED } },
      select: {
        id: true, claimNumber: true, serviceDate: true, billedAmount: true, transferredToSecondary: true,
        allocations: { select: { amount: true, adjustment: true, patientResponsibility: true, payment: { select: { source: true, status: true } } } },
        refunds: { select: { amount: true, status: true } },
      },
      orderBy: { serviceDate: "asc" },
    });
    return claims
      .map((claim) => ({ claim, balance: claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary).patientBalance }))
      .filter((row) => row.balance.gt(ZERO));
  }

  async account(patientId: string, user: AuthenticatedUser) {
    const patient = await this.prisma.patient.findFirst({
      where: { id: patientId, organizationId: user.organizationId },
      select: { id: true, firstName: true, lastName: true, collectionsStatus: true, collectionsAt: true, collectionsAgency: true },
    });
    if (!patient) throw new NotFoundException("Patient not found.");
    const [open, writeOffs, plans] = await Promise.all([
      this.openBalances(user.organizationId, patientId),
      this.prisma.payment.findMany({
        where: { organizationId: user.organizationId, patientId, method: "WRITE_OFF" },
        include: { allocations: { select: { adjustment: true, adjustmentReason: true, claim: { select: { id: true, claimNumber: true } } } } },
        orderBy: { paymentDate: "desc" },
      }),
      this.plans(user, { patientId }),
    ]);
    return {
      patient,
      patientBalance: amount(sum(open.map((row) => row.balance))),
      openClaims: open.map((row) => ({ id: row.claim.id, claimNumber: row.claim.claimNumber, serviceDate: row.claim.serviceDate, balance: amount(row.balance) })),
      writeOffs: writeOffs.map((payment) => ({
        id: payment.id,
        date: payment.paymentDate,
        status: payment.status,
        reference: payment.reference,
        notes: payment.notes,
        amount: amount(sum(payment.allocations.map((allocation) => allocation.adjustment))),
        reason: payment.allocations[0]?.adjustmentReason ?? null,
        claims: payment.allocations.map((allocation) => allocation.claim),
      })),
      plans,
      reasons: Object.entries(WRITE_OFF_REASONS).map(([code, label]) => ({ code, label })),
    };
  }

  /* ---------- Write-offs ---------- */

  async writeOff(
    patientId: string,
    input: { amount: number; reason: WriteOffReason; claimId?: string; note?: string; sendToCollections?: boolean; agency?: string },
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    if (!(input.reason in WRITE_OFF_REASONS)) throw new BadRequestException("Choose a reason.");
    const total = new Prisma.Decimal(input.amount);
    if (total.lte(ZERO)) throw new BadRequestException("Enter an amount to write off.");
    const patient = await this.prisma.patient.findFirst({ where: { id: patientId, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Patient not found.");

    let open = await this.openBalances(user.organizationId, patientId);
    if (input.claimId) open = open.filter((row) => row.claim.id === input.claimId);
    const owed = sum(open.map((row) => row.balance));
    if (!open.length) throw new BadRequestException(input.claimId ? "The patient owes nothing on that claim." : "The patient has no balance to write off.");
    if (total.gt(owed)) throw new BadRequestException(`The patient owes ${amount(owed)}; you can't write off more than that.`);

    // Oldest balances first.
    let left = total;
    const allocations: Array<{ claimId: string; adjustment: Prisma.Decimal }> = [];
    for (const row of open) {
      if (left.lte(ZERO)) break;
      const part = Prisma.Decimal.min(left, row.balance);
      allocations.push({ claimId: row.claim.id, adjustment: part });
      left = left.minus(part);
    }

    const payment = await this.prisma.$transaction(async (tx) => {
      const created = await tx.payment.create({
        data: {
          organizationId: user.organizationId,
          source: "PATIENT",
          patientId,
          payerName: WRITE_OFF_REASONS[input.reason],
          reference: `WO-${Date.now().toString(36).toUpperCase()}`,
          paymentDate: new Date(),
          method: "WRITE_OFF",
          amount: ZERO,
          status: PaymentStatus.POSTED,
          postedAt: new Date(),
          postedById: user.id,
          notes: input.note?.trim().slice(0, 500) || null,
          allocations: {
            createMany: {
              // organizationId comes from the payment (it's part of the composite key).
              data: allocations.map((allocation) => ({
                claimId: allocation.claimId,
                amount: ZERO,
                adjustment: allocation.adjustment,
                adjustmentReason: input.reason,
              })),
            },
          },
        },
      });
      if (input.sendToCollections || input.reason === "BAD_DEBT") {
        await tx.patient.update({
          where: { id: patientId },
          data: { collectionsStatus: "IN_COLLECTIONS", collectionsAt: new Date(), collectionsAgency: input.agency?.trim().slice(0, 120) || null },
        });
      }
      await recordAudit(tx, user, "PATIENT_WRITE_OFF", "Payment", created.id, { details: { amount: amount(total), reason: input.reason, claims: allocations.length }, ipAddress });
      return created;
    });
    return { id: payment.id, amount: amount(total), claims: allocations.length };
  }

  async setCollections(patientId: string, input: { inCollections: boolean; agency?: string }, user: AuthenticatedUser, ipAddress?: string) {
    const patient = await this.prisma.patient.findFirst({ where: { id: patientId, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Patient not found.");
    await this.prisma.$transaction(async (tx) => {
      await tx.patient.update({
        where: { id: patientId },
        data: input.inCollections
          ? { collectionsStatus: "IN_COLLECTIONS", collectionsAt: new Date(), collectionsAgency: input.agency?.trim().slice(0, 120) || null }
          : { collectionsStatus: null, collectionsAt: null, collectionsAgency: null },
      });
      await recordAudit(tx, user, input.inCollections ? "PATIENT_SENT_TO_COLLECTIONS" : "PATIENT_COLLECTIONS_CLEARED", "Patient", patientId, { ipAddress });
    });
    return this.account(patientId, user);
  }

  /* ---------- Payment plans ---------- */

  async plans(user: Pick<AuthenticatedUser, "organizationId">, filter: { patientId?: string; status?: string } = {}) {
    const plans = await this.prisma.paymentPlan.findMany({
      where: { organizationId: user.organizationId, ...(filter.patientId ? { patientId: filter.patientId } : {}), ...(filter.status ? { status: filter.status } : {}) },
      include: { patient: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    });
    if (!plans.length) return [];
    const patientIds = [...new Set(plans.map((plan) => plan.patientId))];
    const payments = await this.prisma.paymentAllocation.findMany({
      where: {
        organizationId: user.organizationId,
        payment: { source: "PATIENT", patientId: { in: patientIds }, status: { in: COUNTED }, method: { not: "WRITE_OFF" } },
      },
      select: { amount: true, payment: { select: { patientId: true, paymentDate: true } } },
    });
    const now = new Date();
    return plans.map((plan) => {
      const total = money(plan.totalAmount);
      const installment = money(plan.installmentAmount);
      const paid = Prisma.Decimal.min(
        total,
        sum(payments.filter((row) => row.payment.patientId === plan.patientId && row.payment.paymentDate >= plan.startDate).map((row) => row.amount)),
      );
      const count = Math.ceil(total.dividedBy(installment).toNumber());
      const schedule = Array.from({ length: count }, (_, index) => {
        const due = addPeriod(plan.startDate, plan.frequency, index);
        const dueAmount = index === count - 1 ? total.minus(installment.times(count - 1)) : installment;
        return { due, amount: dueAmount };
      });
      const dueSoFar = sum(schedule.filter((row) => row.due <= now).map((row) => row.amount));
      const behind = dueSoFar.minus(paid);
      const next = schedule.find((row, index) => sum(schedule.slice(0, index + 1).map((r) => r.amount)).gt(paid));
      const complete = paid.gte(total);
      const status = plan.status === "ACTIVE" && complete ? "COMPLETED" : plan.status;
      return {
        id: plan.id,
        patient: plan.patient,
        totalAmount: amount(total),
        installmentAmount: amount(installment),
        frequency: plan.frequency,
        startDate: plan.startDate,
        status,
        notes: plan.notes,
        paid: amount(paid),
        remaining: amount(total.minus(paid)),
        behind: amount(behind.gt(ZERO) ? behind : ZERO),
        overdue: status === "ACTIVE" && behind.gt(ZERO),
        autopayCardId: plan.autopayCardId,
        autopayConsentAt: plan.autopayConsentAt,
        nextDue: status === "ACTIVE" && next ? { date: next.due, amount: amount(next.amount) } : null,
        schedule: schedule.map((row) => ({ due: row.due, amount: amount(row.amount) })),
        createdAt: plan.createdAt,
      };
    });
  }

  async createPlan(
    input: { patientId: string; totalAmount?: number; installmentAmount: number; frequency: PlanFrequency; startDate: string; notes?: string },
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    const patient = await this.prisma.patient.findFirst({ where: { id: input.patientId, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Patient not found.");
    const active = await this.prisma.paymentPlan.findFirst({ where: { organizationId: user.organizationId, patientId: input.patientId, status: "ACTIVE" }, select: { id: true } });
    if (active) throw new BadRequestException("This patient already has an active payment plan. Cancel it first.");
    const owed = sum((await this.openBalances(user.organizationId, input.patientId)).map((row) => row.balance));
    const total = input.totalAmount !== undefined ? new Prisma.Decimal(input.totalAmount) : owed;
    if (total.lte(ZERO)) throw new BadRequestException("The patient has no balance for a plan.");
    if (total.gt(owed)) throw new BadRequestException(`The patient owes ${amount(owed)}; the plan can't be for more.`);
    const installment = new Prisma.Decimal(input.installmentAmount);
    if (installment.lte(ZERO) || installment.gt(total)) throw new BadRequestException("The instalment must be more than zero and no more than the total.");
    if (total.dividedBy(installment).gt(120)) throw new BadRequestException("That would take more than 120 instalments. Raise the instalment.");
    const start = new Date(`${input.startDate}T12:00:00Z`);
    if (Number.isNaN(start.getTime())) throw new BadRequestException("The start date isn't valid.");

    const plan = await this.prisma.$transaction(async (tx) => {
      const created = await tx.paymentPlan.create({
        data: {
          organizationId: user.organizationId,
          patientId: input.patientId,
          totalAmount: total,
          installmentAmount: installment,
          frequency: input.frequency,
          startDate: start,
          notes: input.notes?.trim().slice(0, 1000) || null,
          createdById: user.id,
        },
      });
      await recordAudit(tx, user, "PAYMENT_PLAN_CREATED", "PaymentPlan", created.id, { details: { total: amount(total), installment: amount(installment) }, ipAddress });
      return created;
    });
    return (await this.plans(user, { patientId: input.patientId })).find((row) => row.id === plan.id);
  }

  async setPlanStatus(id: string, status: "CANCELLED" | "DEFAULTED" | "ACTIVE", user: AuthenticatedUser, ipAddress?: string) {
    const plan = await this.prisma.paymentPlan.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!plan) throw new NotFoundException("Payment plan not found.");
    await this.prisma.$transaction(async (tx) => {
      // Restarting a plan later needs the patient's permission for autopay again.
      await tx.paymentPlan.update({ where: { id }, data: { status, autopayCardId: null, autopayConsentAt: null } });
      await recordAudit(tx, user, "PAYMENT_PLAN_STATUS", "PaymentPlan", id, { details: { status }, ipAddress });
    });
    return (await this.plans(user, { patientId: plan.patientId })).find((row) => row.id === id);
  }
}
