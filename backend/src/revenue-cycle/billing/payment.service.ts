// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Payments are recorded as RECEIVED, allocated to claims, then POSTED.
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PaymentStatus, Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { recordAudit } from "../../platform/common/audit";
import { customMethods, redeemGiftCard, restoreGiftCard } from "../sales/gift-cards";
import { pageAfter } from "../../platform/common/paging";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { amount, money, SUBMITTED_CLAIM_STATUSES, sum, ZERO } from "./billing-rules";
import { claimFinancials } from "./claim-scrubber";
import { ClaimService } from "./claim.service";
import { AllocationDto, CreatePaymentDto, ListPaymentsDto } from "./dto/billing.dto";

type Tx = Prisma.TransactionClient;

const paymentInclude = {
  payer: { select: { id: true, name: true } },
  patient: { select: { id: true, firstName: true, lastName: true } },
  postedBy: { select: { firstName: true, lastName: true } },
  allocations: {
    orderBy: { createdAt: "asc" },
    include: { claim: { select: { id: true, claimNumber: true, status: true, patient: { select: { firstName: true, lastName: true } } } } },
  },
} satisfies Prisma.PaymentInclude;

type PaymentDetail = Prisma.PaymentGetPayload<{ include: typeof paymentInclude }>;

/**
 * Payments are recorded as RECEIVED, allocated to claims, then POSTED. Posting applies
 * them to claim balances and is the only way a claim becomes PAID or PARTIALLY_PAID.
 * Posted payments change only by reversal, which keeps the history.
 */
@Injectable()
export class PaymentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly claims: ClaimService,
  ) {}

  async list(query: ListPaymentsDto, user: AuthenticatedUser) {
    const payments = await this.prisma.payment.findMany({
      where: {
        NOT: { id: query.after },
        organizationId: user.organizationId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.source ? { source: query.source } : {}),
      },
      include: { allocations: { select: { amount: true } } },
      orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      ...(await pageAfter(this.prisma.payment, user.organizationId, query.after, query.limit)),
    });
    return payments.map(({ allocations, amount: total, ...payment }) => {
      const applied = sum(allocations.map((allocation) => allocation.amount));
      return {
        ...payment,
        amount: amount(money(total)),
        applied: amount(applied),
        unapplied: amount(money(total).minus(applied).minus(payment.refundedUnapplied)),
        claimCount: allocations.length,
      };
    });
  }

  async get(id: string, user: AuthenticatedUser) {
    return this.present(await this.load(id, user), user);
  }

  async create(dto: CreatePaymentDto, user: AuthenticatedUser, ipAddress?: string) {
    const paymentDate = this.pastOrToday(dto.paymentDate);
    let payerName: string;
    if (dto.source === "PAYER") {
      if (!dto.payerId) throw new BadRequestException("Choose the payer that sent this payment.");
      const payer = await this.prisma.payer.findFirst({ where: { id: dto.payerId, organizationId: user.organizationId }, select: { name: true } });
      if (!payer) throw new NotFoundException("Payer not found.");
      payerName = payer.name;
    } else {
      if (!dto.patientId) throw new BadRequestException("Choose the patient who paid.");
      const patient = await this.prisma.patient.findFirst({ where: { id: dto.patientId, organizationId: user.organizationId }, select: { firstName: true, lastName: true } });
      if (!patient) throw new NotFoundException("Patient not found.");
      payerName = `${patient.firstName} ${patient.lastName}`;
    }

    const builtIn = ["EFT", "CHECK", "VIRTUAL_CARD", "CARD", "CASH", "OTHER"];
    if (!builtIn.includes(dto.method)) {
      const organization = await this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { customPaymentMethods: true } });
      const patientOnly = ["GIFT_CARD", ...customMethods(organization.customPaymentMethods)];
      if (dto.source !== "PATIENT" || !patientOnly.includes(dto.method)) throw new BadRequestException(`"${dto.method}" isn't a payment method you accept.`);
    }
    if (dto.method === "GIFT_CARD" && !dto.giftCardCode) throw new BadRequestException("Enter the gift card code.");

    try {
      const payment = await this.prisma.$transaction(async (tx) => {
        const created = await tx.payment.create({
          data: {
            organizationId: user.organizationId,
            source: dto.source,
            payerId: dto.source === "PAYER" ? dto.payerId : null,
            patientId: dto.source === "PATIENT" ? dto.patientId : null,
            payerName,
            reference: dto.reference.trim(),
            paymentDate,
            method: dto.method,
            amount: new Prisma.Decimal(dto.amount),
            notes: dto.notes?.trim() || null,
          },
        });
        if (dto.method === "GIFT_CARD") {
          await redeemGiftCard(tx, { organizationId: user.organizationId, code: dto.giftCardCode ?? "", amount: new Prisma.Decimal(dto.amount), userId: user.id, paymentId: created.id, note: `Payment ${created.reference}` });
        }
        if (dto.allocations?.length) await this.writeAllocations(tx, user, created, dto.allocations);
        await recordAudit(tx, user, "PAYMENT_RECORDED", "Payment", created.id, { details: { source: dto.source, method: dto.method }, ipAddress });
        return created;
      });
      return this.get(payment.id, user);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException(`A payment with reference "${dto.reference.trim()}" is already recorded.`);
      }
      throw error;
    }
  }

  async setAllocations(id: string, allocations: AllocationDto[], user: AuthenticatedUser, ipAddress?: string) {
    const payment = await this.load(id, user);
    if (payment.status !== PaymentStatus.RECEIVED) throw new BadRequestException("Posted payments can't be re-allocated. Reverse the payment instead.");
    await this.prisma.$transaction(async (tx) => {
      await tx.paymentAllocation.deleteMany({ where: { paymentId: payment.id, organizationId: user.organizationId } });
      await this.writeAllocations(tx, user, payment, allocations);
      await recordAudit(tx, user, "PAYMENT_ALLOCATED", "Payment", payment.id, { details: { claims: allocations.length }, ipAddress });
    });
    return this.get(payment.id, user);
  }

  async post(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const payment = await this.load(id, user);
    if (payment.status !== PaymentStatus.RECEIVED) throw new BadRequestException("This payment is already posted or reversed.");
    if (!payment.allocations.length) throw new BadRequestException("Allocate the payment to at least one claim before posting.");

    await this.serializable(async (tx) => {
      // Re-check balances inside the transaction: other payments may have posted since allocation.
      await this.checkAllocations(tx, user, payment, payment.allocations.map((allocation) => ({
        claimId: allocation.claimId,
        amount: Number(allocation.amount),
        adjustment: Number(allocation.adjustment),
        patientResponsibility: Number(allocation.patientResponsibility),
      })));
      const updated = await tx.payment.updateMany({
        where: { id: payment.id, status: PaymentStatus.RECEIVED },
        data: { status: PaymentStatus.POSTED, postedAt: new Date(), postedById: user.id },
      });
      if (updated.count !== 1) throw new ConflictException("This payment was just posted.");
      await this.claims.applyPaymentStatus(tx, user, payment.allocations.map((allocation) => allocation.claimId), payment.reference);
      await recordAudit(tx, user, "PAYMENT_POSTED", "Payment", payment.id, { details: { claims: payment.allocations.length }, ipAddress });
    });
    return this.get(payment.id, user);
  }

  async reverse(id: string, reason: string, user: AuthenticatedUser, ipAddress?: string) {
    const payment = await this.load(id, user);
    if (payment.status !== PaymentStatus.POSTED && payment.status !== PaymentStatus.RECONCILED) {
      throw new BadRequestException("Only posted payments can be reversed.");
    }
    await this.serializable(async (tx) => {
      // Reversing it too would add the returned money to the patient's balance twice.
      const returned = await tx.onlinePayment.count({ where: { organizationId: user.organizationId, paymentId: payment.id, returnedAmount: { gt: 0 } } });
      if (returned) throw new BadRequestException("Some of this payment was already returned to the card, which updated the balances. Refund the rest to the card instead of reversing it.");
      const updated = await tx.payment.updateMany({
        where: { id: payment.id, status: { in: [PaymentStatus.POSTED, PaymentStatus.RECONCILED] } },
        data: { status: PaymentStatus.REVERSED, reversedAt: new Date(), reversalReason: reason.trim() },
      });
      if (updated.count !== 1) throw new ConflictException("This payment was just changed.");
      await this.claims.applyPaymentStatus(tx, user, payment.allocations.map((allocation) => allocation.claimId), `${payment.reference} (reversed)`);
      if (payment.method === "GIFT_CARD") {
        // Put the money back on the card it came from.
        const spent = await tx.giftCardTransaction.findMany({ where: { organizationId: user.organizationId, paymentId: payment.id, kind: "REDEEM" } });
        for (const row of spent) {
          await restoreGiftCard(tx, { organizationId: user.organizationId, giftCardId: row.giftCardId, amount: new Prisma.Decimal(row.amount).negated(), userId: user.id, paymentId: payment.id, note: "Payment reversed" });
        }
      }
      await recordAudit(tx, user, "PAYMENT_REVERSED", "Payment", payment.id, { ipAddress });
    });
    return this.get(payment.id, user);
  }

  /** Claims a payment can be applied to: submitted claims for this payer, or this patient's balances. */
  async claimOptions(id: string, user: AuthenticatedUser) {
    const payment = await this.load(id, user);
    const claims = await this.prisma.claim.findMany({
      where: {
        organizationId: user.organizationId,
        status: { in: SUBMITTED_CLAIM_STATUSES },
        ...(payment.source === "PAYER" ? { payerId: payment.payerId } : { patientId: payment.patientId ?? "" }),
      },
      select: {
        id: true, claimNumber: true, status: true, serviceDate: true, billedAmount: true, transferredToSecondary: true,
        patient: { select: { firstName: true, lastName: true } },
        allocations: { select: { amount: true, adjustment: true, patientResponsibility: true, paymentId: true, payment: { select: { source: true, status: true } } } },
        refunds: { select: { amount: true, status: true } },
      },
      orderBy: { serviceDate: "asc" },
    });
    return claims
      .map((claim) => {
        // Exclude this payment's own draft allocations from the balance shown.
        const others = claim.allocations.filter((allocation) => allocation.paymentId !== payment.id);
        const financials = claimFinancials(claim.billedAmount, others, claim.refunds, claim.transferredToSecondary);
        return {
          id: claim.id,
          claimNumber: claim.claimNumber,
          status: claim.status,
          serviceDate: claim.serviceDate,
          patient: claim.patient,
          billedAmount: amount(financials.billed),
          insuranceBalance: amount(financials.insuranceBalance),
          patientBalance: amount(financials.patientBalance),
        };
      })
      .filter((claim) => (payment.source === "PAYER" ? money(claim.insuranceBalance).gt(ZERO) : money(claim.patientBalance).gt(ZERO)));
  }

  /* ---------- Reconciliation ---------- */

  /**
   * What still needs matching: payments not posted, posted money not applied to any
   * claim, and posted payments not yet matched to a bank deposit, grouped by day and
   * method so they can be compared with deposits.
   */
  async reconciliationQueue(user: AuthenticatedUser) {
    const payments = await this.prisma.payment.findMany({
      // Write-offs are adjustments, not money, so there's no deposit to match.
      where: { organizationId: user.organizationId, status: { in: [PaymentStatus.RECEIVED, PaymentStatus.POSTED] }, method: { not: "WRITE_OFF" } },
      include: { allocations: { select: { amount: true } } },
      orderBy: { paymentDate: "asc" },
    });
    const rows = payments.map((payment) => {
      const applied = sum(payment.allocations.map((allocation) => allocation.amount));
      return {
        id: payment.id,
        reference: payment.reference,
        source: payment.source,
        payerName: payment.payerName,
        paymentDate: payment.paymentDate,
        method: payment.method,
        status: payment.status,
        amount: money(payment.amount),
        unapplied: money(payment.amount).minus(applied).minus(payment.refundedUnapplied),
      };
    });
    const present = (row: (typeof rows)[number]) => ({ ...row, amount: amount(row.amount), unapplied: amount(row.unapplied) });

    const deposits = new Map<string, { date: string; method: string; count: number; total: Prisma.Decimal; paymentIds: string[] }>();
    for (const row of rows.filter((candidate) => candidate.status === PaymentStatus.POSTED)) {
      const date = row.paymentDate.toISOString().slice(0, 10);
      const key = `${date}|${row.method}`;
      const group = deposits.get(key) ?? { date, method: row.method, count: 0, total: ZERO, paymentIds: [] };
      group.count += 1;
      group.total = group.total.plus(row.amount);
      group.paymentIds.push(row.id);
      deposits.set(key, group);
    }

    return {
      unposted: rows.filter((row) => row.status === PaymentStatus.RECEIVED).map(present),
      unapplied: rows.filter((row) => row.status === PaymentStatus.POSTED && row.unapplied.gt(ZERO)).map(present),
      unreconciled: rows.filter((row) => row.status === PaymentStatus.POSTED).map(present),
      expectedDeposits: [...deposits.values()].map((group) => ({ ...group, total: amount(group.total) })),
    };
  }

  /** Staff matched this posted payment to a bank deposit. */
  async reconcile(id: string, depositReference: string, user: AuthenticatedUser, ipAddress?: string) {
    const payment = await this.load(id, user);
    if (payment.status !== PaymentStatus.POSTED) throw new BadRequestException("Only posted payments can be reconciled.");
    const updated = await this.prisma.payment.updateMany({
      where: { id: payment.id, status: PaymentStatus.POSTED },
      data: { status: PaymentStatus.RECONCILED, reconciledAt: new Date(), depositReference: depositReference.trim() },
    });
    if (updated.count !== 1) throw new ConflictException("This payment was just changed.");
    await recordAudit(this.prisma, user, "PAYMENT_RECONCILED", "Payment", payment.id, { ipAddress });
    return this.get(payment.id, user);
  }

  /* ---------- Allocation rules ---------- */

  private async writeAllocations(tx: Tx, user: AuthenticatedUser, payment: { id: string; source: string; payerId: string | null; patientId: string | null; amount: Prisma.Decimal }, allocations: AllocationDto[]) {
    await this.checkAllocations(tx, user, payment, allocations);
    await tx.paymentAllocation.createMany({
      data: allocations.map((allocation) => ({
        organizationId: user.organizationId,
        paymentId: payment.id,
        claimId: allocation.claimId,
        amount: new Prisma.Decimal(allocation.amount),
        adjustment: new Prisma.Decimal(allocation.adjustment ?? 0),
        adjustmentGroup: allocation.adjustmentGroup ?? null,
        adjustmentReason: allocation.adjustmentReason?.trim().toUpperCase() || null,
        patientResponsibility: new Prisma.Decimal(allocation.patientResponsibility ?? 0),
      })),
    });
  }

  private async checkAllocations(
    tx: Tx,
    user: AuthenticatedUser,
    payment: { id: string; source: string; payerId: string | null; patientId: string | null; amount: Prisma.Decimal },
    allocations: Array<Pick<AllocationDto, "claimId" | "amount" | "adjustment" | "patientResponsibility">>,
  ) {
    const ids = allocations.map((allocation) => allocation.claimId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException("Each claim can appear once per payment.");
    const applied = sum(allocations.map((allocation) => new Prisma.Decimal(allocation.amount)));
    if (applied.gt(payment.amount)) {
      throw new BadRequestException(`Allocations total ${amount(applied)}, more than the payment of ${amount(money(payment.amount))}.`);
    }

    const claims = await tx.claim.findMany({
      where: { id: { in: ids }, organizationId: user.organizationId },
      select: {
        id: true, claimNumber: true, status: true, payerId: true, patientId: true, billedAmount: true, transferredToSecondary: true,
        allocations: { select: { paymentId: true, amount: true, adjustment: true, patientResponsibility: true, payment: { select: { source: true, status: true } } } },
        refunds: { select: { amount: true, status: true } },
      },
    });
    const byId = new Map(claims.map((claim) => [claim.id, claim]));

    for (const allocation of allocations) {
      const claim = byId.get(allocation.claimId);
      if (!claim) throw new NotFoundException("A claim in the allocation wasn't found.");
      const label = `Claim ${claim.claimNumber}`;
      const paid = new Prisma.Decimal(allocation.amount);
      const adjustment = new Prisma.Decimal(allocation.adjustment ?? 0);
      const patientResponsibility = new Prisma.Decimal(allocation.patientResponsibility ?? 0);
      if (paid.isZero() && adjustment.isZero() && patientResponsibility.isZero()) {
        throw new BadRequestException(`${label}: enter a paid amount, an adjustment or patient responsibility.`);
      }
      if (!SUBMITTED_CLAIM_STATUSES.includes(claim.status)) {
        throw new BadRequestException(`${label} hasn't been submitted, so no payment can be applied to it.`);
      }

      // Balances from everything already posted, excluding this payment.
      const posted = claim.allocations.filter((existing) => existing.paymentId !== payment.id);
      const current = claimFinancials(claim.billedAmount, posted, claim.refunds, claim.transferredToSecondary);

      if (payment.source === "PAYER") {
        if (claim.payerId !== payment.payerId) throw new BadRequestException(`${label} is billed to a different payer.`);
        const remaining = current.insuranceBalance.minus(paid).minus(adjustment).minus(patientResponsibility);
        if (remaining.lt(ZERO)) {
          throw new BadRequestException(`${label}: paid, adjustment and patient responsibility exceed the ${amount(current.insuranceBalance)} the payer owes.`);
        }
      } else {
        if (claim.patientId !== payment.patientId) throw new BadRequestException(`${label} belongs to another patient.`);
        if (!adjustment.isZero() || !patientResponsibility.isZero()) {
          throw new BadRequestException("Patient payments record an amount paid only.");
        }
        if (paid.gt(current.patientBalance)) {
          throw new BadRequestException(`${label}: the patient owes ${amount(current.patientBalance)} on this claim.`);
        }
      }
    }
  }

  /* ---------- Helpers ---------- */

  private async load(id: string, user: AuthenticatedUser): Promise<PaymentDetail> {
    const payment = await this.prisma.payment.findFirst({ where: { id, organizationId: user.organizationId }, include: paymentInclude });
    if (!payment) throw new NotFoundException("Payment not found.");
    return payment;
  }

  private async serializable<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
        throw new ConflictException("Another payment was posted to the same claim at the same moment. Try again.");
      }
      throw error;
    }
  }

  private pastOrToday(date: string): Date {
    const value = new Date(`${date}T12:00:00Z`);
    if (Number.isNaN(value.getTime())) throw new BadRequestException("The payment date isn't valid.");
    if (value.getTime() > Date.now() + 86_400_000) throw new BadRequestException("The payment date can't be in the future.");
    return value;
  }

  private present(payment: PaymentDetail, user: AuthenticatedUser) {
    const applied = sum(payment.allocations.map((allocation) => allocation.amount));
    const canPost = user.permissions.includes(Permission.PaymentsPost);
    return {
      id: payment.id,
      reference: payment.reference,
      source: payment.source,
      payerName: payment.payerName,
      payer: payment.payer,
      patient: payment.patient,
      paymentDate: payment.paymentDate,
      method: payment.method,
      status: payment.status,
      amount: amount(money(payment.amount)),
      applied: amount(applied),
      unapplied: amount(money(payment.amount).minus(applied).minus(payment.refundedUnapplied)),
      notes: payment.notes,
      postedAt: payment.postedAt,
      postedBy: payment.postedBy ? [payment.postedBy.firstName, payment.postedBy.lastName].filter(Boolean).join(" ") : null,
      reversedAt: payment.reversedAt,
      reversalReason: payment.reversalReason,
      reconciledAt: payment.reconciledAt,
      depositReference: payment.depositReference,
      createdAt: payment.createdAt,
      allocations: payment.allocations.map((allocation) => ({
        id: allocation.id,
        claimId: allocation.claimId,
        claimNumber: allocation.claim.claimNumber,
        claimStatus: allocation.claim.status,
        patient: allocation.claim.patient,
        amount: amount(money(allocation.amount)),
        adjustment: amount(money(allocation.adjustment)),
        adjustmentGroup: allocation.adjustmentGroup,
        adjustmentReason: allocation.adjustmentReason,
        patientResponsibility: amount(money(allocation.patientResponsibility)),
      })),
      can: {
        allocate: canPost && payment.status === PaymentStatus.RECEIVED,
        post: canPost && payment.status === PaymentStatus.RECEIVED && payment.allocations.length > 0,
        reverse: canPost && (payment.status === PaymentStatus.POSTED || payment.status === PaymentStatus.RECONCILED),
        reconcile: canPost && payment.status === PaymentStatus.POSTED,
      },
    };
  }
}
