// API › Revenue cycle › payments-online · business logic (service) · used by: Patient (pay online) and Biller
// What it does: Patients pay online by card: what they owe after insurance, or a desk sale, dues or fee.
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { OnlinePayment, OnlineReturn, Prisma, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { amount, money, SUBMITTED_CLAIM_STATUSES, sum, ZERO } from "../billing/billing-rules";
import { claimFinancials } from "../billing/claim-scrubber";
import { recordAudit } from "../../platform/common/audit";
import { PracticeCredentials } from "../../platform/integrations/practice-credentials.service";
import { NotificationService } from "../../platform/notifications/notification.service";
import { currencyOf, moneyText } from "../../platform/common/currency";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { StripeRefusedError, StripeService, type PaymentIntent } from "./stripe.service";

type Tx = Prisma.TransactionClient;
type ReturnKind = "REFUND" | "CHARGEBACK";
type Handled = { recorded: boolean; reason: string; paymentId?: string };

/** Card companies refuse very small payments. */
const minPayment = (currency: string) => new Prisma.Decimal(currency === "PKR" ? 300 : 1);
const PAGE_MINUTES = 31;

type StripeObject = {
  id: string;
  object: string;
  mode?: string;
  setup_intent?: string | null;
  amount_received?: number | null;
  payment_status?: string;
  amount_total?: number | null;
  amount?: number | null;
  status?: string | null;
  currency?: string | null;
  payment_intent?: string | null;
  metadata?: Record<string, string> | null;
};
export type StripeEvent = { id: string; type: string; data: { object: StripeObject } };

const fromCents = (cents: number) => new Prisma.Decimal(cents).dividedBy(100);
const toCents = (value: Prisma.Decimal) => Number(value.times(100).toFixed(0));

/**
 * Patients pay online by card: what they owe after insurance, or a desk sale, dues or
 * fee. MedSync opens a Stripe Checkout page; Stripe's webhook then records the payment.
 * Refunds and chargebacks (made in MedSync or in Stripe) take the money off again:
 * first money that wasn't applied to anything, then visits with a credit, then other
 * visits (which puts the amount back on the patient's balance), then the desk sale.
 *
 * Webhooks can arrive late, twice or out of order. Every change is keyed by Stripe's own
 * id, and anything that can't be saved is an error so Stripe sends it again.
 */
@Injectable()
export class OnlinePaymentService {
  private readonly logger = new Logger(OnlinePaymentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeService,
    private readonly config: ConfigService,
    private readonly notifications: NotificationService,
    private readonly credentials: PracticeCredentials,
  ) {}

  /* ---------- What's owed ---------- */

  /**
   * What can be paid online: the smaller of the balances owed and the patient's net
   * balance. A credit on one visit offsets what's owed on another, so a patient whose
   * credits cover their balances isn't asked to pay (staff apply or refund the credit).
   */
  private async payable(client: Tx | PrismaService, organizationId: string, patientId: string) {
    const all = await this.claimBalances(client, organizationId, patientId);
    const owed = sum(all.filter((claim) => claim.balance.gt(ZERO)).map((claim) => claim.balance));
    const net = sum(all.map((claim) => claim.balance));
    return Prisma.Decimal.max(ZERO, Prisma.Decimal.min(owed, net));
  }

  /** Claims where the patient owes something, oldest visit first. */
  private async openBalances(client: Tx | PrismaService, organizationId: string, patientId: string) {
    return (await this.claimBalances(client, organizationId, patientId)).filter((claim) => claim.balance.gt(ZERO));
  }

  /** The patient's balance on each billed claim (negative is a credit), oldest visit first. */
  private async claimBalances(client: Tx | PrismaService, organizationId: string, patientId: string) {
    const claims = await client.claim.findMany({
      where: { organizationId, patientId, status: { in: SUBMITTED_CLAIM_STATUSES } },
      select: {
        id: true, claimNumber: true, serviceDate: true, billedAmount: true, transferredToSecondary: true,
        allocations: { select: { amount: true, adjustment: true, patientResponsibility: true, payment: { select: { source: true, status: true } } } },
        refunds: { select: { amount: true, status: true } },
      },
      orderBy: { serviceDate: "asc" },
    });
    return claims.map((claim) => ({ id: claim.id, claimNumber: claim.claimNumber, balance: claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary).patientBalance }));
  }

  /* ---------- Starting a payment ---------- */

  async startCheckout(user: AuthenticatedUser, requested?: number, saleId?: string) {
    if (user.role !== UserRole.PATIENT) throw new ForbiddenException("Online payments are made by patients in the portal.");
    const patient = await this.prisma.patient.findFirst({
      where: { userId: user.id, organizationId: user.organizationId },
      select: { id: true, email: true, organization: { select: { name: true } } },
    });
    if (!patient) throw new NotFoundException("Your portal account isn't linked to a patient record yet. Contact the practice.");
    const account = await this.credentials.stripe(user.organizationId);
    if (!account) throw new ServiceUnavailableException("Online payment isn't available. Pay at the front desk or call the practice.");

    const currency = await currencyOf(this.prisma, user.organizationId);
    const purpose = saleId ? "SALE" : "PATIENT_BALANCE";
    let owed: Prisma.Decimal;
    if (saleId) {
      const sale = await this.prisma.sale.findFirst({ where: { id: saleId, organizationId: user.organizationId, patientId: patient.id }, select: { status: true, total: true, paidAmount: true } });
      if (!sale) throw new NotFoundException("That purchase wasn't found.");
      owed = sale.status === "OPEN" ? money(sale.total).minus(sale.paidAmount) : ZERO;
    } else {
      owed = await this.payable(this.prisma, user.organizationId, patient.id);
    }
    if (owed.lt(minPayment(currency))) throw new BadRequestException("There isn't enough owed to pay online.");
    const payNow = requested === undefined ? owed : new Prisma.Decimal(requested).toDecimalPlaces(2);
    if (payNow.lt(minPayment(currency))) throw new BadRequestException(`The smallest online payment is ${moneyText(minPayment(currency), currency)}.`);
    if (payNow.gt(owed)) throw new BadRequestException(`You owe ${moneyText(owed, currency)}; you can't pay more than that online.`);

    // Only one payment page per balance can be open, so it can't be paid twice.
    const reusable = await this.closeOpenPages(user.organizationId, patient.id, purpose, saleId ?? null, payNow);
    if (reusable) return { url: reusable, amount: amount(payNow) };

    const record = await this.reserve(async (tx) => {
      const autopay = await tx.onlinePayment.count({ where: { organizationId: user.organizationId, patientId: patient.id, source: "AUTOPAY", status: "OPEN" } });
      if (autopay) return null;
      return tx.onlinePayment.create({
        data: { organizationId: user.organizationId, patientId: patient.id, purpose, saleId: saleId ?? null, amount: payNow, account: account.account },
      });
    });
    if (!record) throw new ConflictException("An automatic payment is still being processed. Try again later, or call the practice.");
    const origin = (this.config.get<string>("FRONTEND_ORIGIN") ?? "http://localhost:3000").replace(/\/$/, "");
    const page = saleId ? "wallet" : "billing";
    let session: { id: string; url: string };
    try {
      session = await this.stripe.createCheckout(account.keys, {
        amountCents: toCents(payNow),
        currency: record.currency,
        description: `Payment to ${patient.organization.name}`,
        customerEmail: patient.email,
        successUrl: `${origin}/dashboard/patient/${page}?payment=success`,
        cancelUrl: `${origin}/dashboard/patient/${page}?payment=cancelled`,
        // Identifiers only: no names, diagnoses or visit details go to Stripe.
        metadata: { organizationId: user.organizationId, patientId: patient.id, purpose, onlinePaymentId: record.id },
        idempotencyKey: `checkout-${record.id}`,
      });
    } catch (error) {
      // Refused means no page exists. Otherwise one might, so the record stays open and, if it's paid, is matched by its id.
      if (error instanceof StripeRefusedError) await this.prisma.onlinePayment.update({ where: { id: record.id }, data: { status: "EXPIRED" } });
      throw error;
    }
    await this.prisma.onlinePayment.update({ where: { id: record.id }, data: { sessionId: session.id, checkoutUrl: session.url } });
    await recordAudit(this.prisma, user, "ONLINE_PAYMENT_STARTED", "OnlinePayment", record.id, { details: { amount: amount(payNow), purpose } });
    return { url: session.url, amount: amount(payNow) };
  }

  /**
   * Closes the patient's other open pages for the same balance. Returns the address of a
   * recent page for the same amount (a double click) instead of closing it.
   */
  private async closeOpenPages(organizationId: string, patientId: string, purpose: string, saleId: string | null, payNow: Prisma.Decimal): Promise<string | null> {
    const open = await this.prisma.onlinePayment.findMany({
      where: { organizationId, patientId, purpose, saleId, status: "OPEN", source: "CHECKOUT" },
      orderBy: { createdAt: "desc" },
    });
    let reusable: OnlinePayment | null = null;
    for (const page of open) {
      const ageMinutes = (Date.now() - page.createdAt.getTime()) / 60_000;
      if (!page.sessionId) {
        // Stripe never confirmed this page; it can't be open any more once it would have expired.
        if (ageMinutes > PAGE_MINUTES + 5) await this.markExpired(page.id);
        continue;
      }
      const account = await this.credentials.stripe(organizationId);
      if (!account || account.account !== page.account) {
        if (ageMinutes > PAGE_MINUTES + 5) await this.markExpired(page.id);
        else throw new ConflictException("A payment page is already open. Finish it, or try again in 30 minutes.");
        continue;
      }
      let session = await this.stripe.getCheckout(account.keys, page.sessionId);
      if (session.status === "open" && !reusable && ageMinutes < 20 && money(page.amount).equals(payNow) && page.checkoutUrl) {
        reusable = page;
        continue;
      }
      if (session.status === "open") {
        try {
          session = await this.stripe.expireCheckout(account.keys, page.sessionId);
        } catch (error) {
          if (!(error instanceof StripeRefusedError)) throw error;
          // It was paid or expired a moment ago.
          session = await this.stripe.getCheckout(account.keys, page.sessionId);
        }
      }
      if (session.status === "complete") {
        throw new ConflictException("Your last payment is still being recorded. Wait a minute, then refresh the page.");
      }
      if (session.status !== "expired") throw new ConflictException("A payment page is still open. Finish it, or try again in a few minutes.");
      await this.markExpired(page.id);
    }
    return reusable?.checkoutUrl ?? null;
  }

  private markExpired(id: string) {
    return this.prisma.onlinePayment.updateMany({ where: { id, status: "OPEN" }, data: { status: "EXPIRED" } });
  }

  /** For the patient billing and account pages. */
  async availability(organizationId: string, patientId: string) {
    if (!(await this.isAvailable(organizationId))) {
      return { available: false, payable: "0.00", reason: "Online payment isn't available yet. Pay at the front desk or call the practice." };
    }
    const [owed, currency] = [await this.payable(this.prisma, organizationId, patientId), await currencyOf(this.prisma, organizationId)];
    return owed.lt(minPayment(currency))
      ? { available: false, payable: "0.00", reason: owed.gt(ZERO) ? `Online payments start at ${moneyText(minPayment(currency), currency)}. Pay at the front desk or call the practice.` : "You don't have a balance to pay online right now." }
      : { available: true, payable: amount(owed), reason: `Pay ${moneyText(owed, currency)} or part of it securely by card. You'll be taken to our payment processor's page.` };
  }

  async isAvailable(organizationId: string): Promise<boolean> {
    try {
      return Boolean(await this.credentials.stripe(organizationId));
    } catch {
      // Unreadable keys: the rest of the page still loads, without the pay button.
      return false;
    }
  }

  /* ---------- Webhook ---------- */

  /** Handles a verified event from one Stripe account. Throws when Stripe should send it again. */
  async handleEvent(event: StripeEvent, account: string): Promise<Handled> {
    const object = event.data.object;
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        return this.recordPayment(event, account);
      case "payment_intent.succeeded":
        // Checkout payments are recorded from their session; only autopay uses this event.
        if (object.metadata?.source !== "AUTOPAY") return { recorded: false, reason: "Recorded from its payment page." };
        return this.recordAutopay({ id: object.id, amount_received: object.amount_received ?? undefined, currency: object.currency ?? "", metadata: object.metadata }, account, event.id);
      case "checkout.session.expired":
        await this.prisma.onlinePayment.updateMany({ where: { account, sessionId: object.id, status: "OPEN" }, data: { status: "EXPIRED" } });
        return { recorded: false, reason: "Payment page expired." };
      case "refund.created":
      case "refund.updated":
        if (object.status === "failed" || object.status === "canceled") return this.undoReturn(account, "REFUND", object);
        return this.recordReturn(account, "REFUND", object);
      case "refund.failed":
        return this.undoReturn(account, "REFUND", object);
      case "charge.dispute.created":
      case "charge.dispute.updated":
      case "charge.dispute.closed":
        return this.recordDisputeStatus(event, account);
      case "charge.dispute.funds_withdrawn":
        return this.recordReturn(account, "CHARGEBACK", object);
      case "charge.dispute.funds_reinstated":
        return this.undoReturn(account, "CHARGEBACK", object);
      default:
        return { recorded: false, reason: `Ignored ${event.type}.` };
    }
  }

  /** Saves a successful autopay charge, from Stripe's direct answer or its webhook (whichever is first). */
  recordAutopay(intent: Pick<PaymentIntent, "id" | "amount_received" | "currency" | "metadata">, account: string, eventId = "direct"): Promise<Handled> {
    return this.recordPayment({
      id: eventId,
      type: "checkout.session.completed",
      data: {
        object: {
          id: `autopay_${intent.metadata.onlinePaymentId}`, object: "payment_intent", payment_status: "paid",
          amount_total: intent.amount_received, currency: intent.currency, payment_intent: intent.id, metadata: intent.metadata,
        },
      },
    }, account);
  }

  /** What the patient owes for visits right now, after any credits. */
  balanceOwed(organizationId: string, patientId: string) {
    return this.payable(this.prisma, organizationId, patientId);
  }

  /** Records a payment before Stripe is asked, so two can't start at the same moment. */
  reserve<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.withRetry(() => this.serializable(work));
  }

  private async recordPayment(event: StripeEvent, account: string): Promise<Handled> {
    const session = event.data.object;
    if (session.payment_status !== "paid") return { recorded: false, reason: "Not paid yet." };
    const meta = session.metadata ?? {};
    const purpose = meta.purpose;
    if ((purpose !== "PATIENT_BALANCE" && purpose !== "SALE") || !meta.organizationId || !meta.patientId) {
      return { recorded: false, reason: "Not a MedSync payment." };
    }
    // One practice's Stripe account must never be able to record payments for another practice.
    if (account !== "server" && account !== meta.organizationId) {
      this.logger.error(`Stripe account ${account} sent a payment for organization ${meta.organizationId}; refused.`);
      return { recorded: false, reason: "This payment belongs to another practice." };
    }
    // A payment in the wrong currency must never be saved as if it were the right one.
    const started = await this.prisma.onlinePayment.findFirst({
      where: { account, organizationId: meta.organizationId, OR: [{ sessionId: session.id }, ...(meta.onlinePaymentId ? [{ id: meta.onlinePaymentId }] : [])] },
      select: { currency: true },
    });
    const practice = await this.prisma.organization.findUnique({ where: { id: meta.organizationId }, select: { currency: true } });
    const currency = started?.currency ?? practice?.currency ?? "USD";
    if ((session.currency ?? "usd").toUpperCase() !== currency || !session.amount_total) {
      this.logger.error(`Paid Stripe session ${session.id} has an unexpected currency or amount; record or refund it by hand.`);
      throw new ServiceUnavailableException("Unexpected currency or amount.");
    }

    const organizationId = meta.organizationId;
    const patient = await this.prisma.patient.findFirst({
      where: { id: meta.patientId, organizationId },
      select: { id: true, firstName: true, lastName: true, userId: true, mergedIntoId: true },
    });
    if (!patient) {
      // Money was taken but can't be matched. Fail, so Stripe keeps retrying and shows the problem.
      this.logger.error(`Paid Stripe session ${session.id} has no matching patient; record or refund it by hand.`);
      throw new ServiceUnavailableException("The patient for this payment wasn't found.");
    }
    // The charts were merged while the patient was paying.
    const patientId = patient.mergedIntoId ?? patient.id;
    const paid = fromCents(session.amount_total);
    const reference = `STRIPE-${session.payment_intent ?? session.id}`;

    const result = await this.withRetry(() => this.serializable(async (tx) => {
      const known = await tx.onlinePayment.findFirst({
        where: { account, organizationId, OR: [{ sessionId: session.id }, ...(meta.onlinePaymentId ? [{ id: meta.onlinePaymentId }] : [])] },
      });
      if (known?.status === "PAID") return null;
      const existing = await tx.payment.findFirst({ where: { organizationId, reference }, select: { id: true } });
      if (existing) return null;

      let left = paid;
      let saleAmount = ZERO;
      if (purpose === "SALE" && known?.saleId) {
        const sale = await tx.sale.findFirst({ where: { id: known.saleId, organizationId } });
        const owed = sale?.status === "OPEN" ? money(sale.total).minus(sale.paidAmount) : ZERO;
        saleAmount = Prisma.Decimal.max(ZERO, Prisma.Decimal.min(owed, left));
        if (sale && saleAmount.gt(ZERO)) {
          const nowPaid = money(sale.paidAmount).plus(saleAmount);
          await tx.saleTender.create({
            data: { organizationId, saleId: sale.id, method: "CARD", amount: saleAmount, reference, createdById: patient.userId ?? sale.createdById },
          });
          await tx.sale.update({ where: { id: sale.id }, data: { paidAmount: nowPaid, status: nowPaid.gte(sale.total) ? "PAID" : "OPEN" } });
          left = left.minus(saleAmount);
        }
      }

      // Visits: oldest balance first. Whatever is left stays unapplied for staff.
      const allocations: Array<{ claimId: string; amount: Prisma.Decimal }> = [];
      if (purpose === "PATIENT_BALANCE") {
        for (const claim of await this.openBalances(tx, organizationId, patientId)) {
          if (left.lte(ZERO)) break;
          const share = Prisma.Decimal.min(left, claim.balance);
          allocations.push({ claimId: claim.id, amount: share });
          left = left.minus(share);
        }
      }
      const now = new Date();
      let paymentId: string | null = null;
      const toPayment = paid.minus(saleAmount);
      if (toPayment.gt(ZERO)) {
        const payment = await tx.payment.create({
          data: {
            organizationId,
            reference,
            source: "PATIENT",
            patientId,
            payerName: `${patient.firstName} ${patient.lastName}`,
            paymentDate: now,
            method: "CARD",
            amount: toPayment,
            status: "POSTED",
            postedAt: now,
            notes: `${meta.source === "AUTOPAY" ? "Paid automatically with the patient's saved card" : `Paid online by card (Stripe Checkout ${session.id})`}.${left.gt(ZERO) ? ` ${amount(left)} wasn't applied to a balance.` : ""}`,
            allocations: { create: allocations.map((allocation) => ({ claimId: allocation.claimId, amount: allocation.amount })) },
          },
          select: { id: true },
        });
        paymentId = payment.id;
      }
      const data = { status: "PAID", paidAt: now, paymentId, saleAmount, amount: paid, sessionId: session.id, paymentIntentId: session.payment_intent ?? null, patientId };
      const saved = known
        ? await tx.onlinePayment.update({ where: { id: known.id }, data })
        : await tx.onlinePayment.create({ data: { ...data, organizationId, purpose, account } });
      await tx.auditEvent.create({
        data: {
          organizationId,
          actorUserId: patient.userId,
          action: "ONLINE_PAYMENT_RECORDED",
          entityType: paymentId ? "Payment" : "Sale",
          entityId: paymentId ?? known?.saleId ?? saved.id,
          details: { amount: amount(paid), claims: allocations.length, sale: amount(saleAmount), unapplied: amount(left), event: event.id },
        },
      });

      // Refunds or chargebacks that arrived before this payment.
      if (saved.paymentIntentId) {
        const waiting = await tx.onlineReturn.findMany({ where: { account, paymentIntentId: saved.paymentIntentId, status: "WAITING" } });
        for (const row of waiting) await this.applyReturn(tx, saved.id, row);
      }
      return { paymentId, saleId: known?.saleId ?? null, unapplied: left };
    }));
    if (!result) return { recorded: false, reason: "Already recorded." };

    await this.notifications.notifyRoles(organizationId, [UserRole.ADMIN, UserRole.BILLING_SPECIALIST], {
      type: "ONLINE_PAYMENT",
      title: `Online payment of ${moneyText(paid, currency)} from ${patient.firstName} ${patient.lastName}`,
      body: result.unapplied.gt(ZERO) ? `${moneyText(result.unapplied, currency)} wasn't applied to a balance; apply or refund it.` : "Applied to the patient's balance.",
      link: result.paymentId ? `/dashboard/billing/payments/${result.paymentId}` : `/dashboard/sales/${result.saleId}`,
    });
    if (patient.userId) {
      await this.notifications.notifyUser(organizationId, patient.userId, {
        type: "ONLINE_PAYMENT",
        title: `Thank you: we received your payment of ${moneyText(paid, currency)}`,
        body: purpose === "SALE" ? "You can see it in My Account." : "A receipt is in Statements & Payments.",
        link: purpose === "SALE" ? "/dashboard/patient/wallet" : "/dashboard/patient/billing",
      });
    }
    return { recorded: true, reason: "Recorded.", ...(result.paymentId ? { paymentId: result.paymentId } : {}) };
  }

  /* ---------- Refunds and chargebacks ---------- */

  /** Money went back to the patient. Saved once per Stripe id. */
  private async recordReturn(account: string, kind: ReturnKind, object: Pick<StripeObject, "id" | "amount" | "payment_intent">): Promise<Handled> {
    if (!object.amount || !object.payment_intent) return { recorded: false, reason: "Not linked to a card payment." };
    const paymentIntentId = object.payment_intent;
    const value = fromCents(object.amount);
    const result = await this.withRetry(() => this.serializable(async (tx) => {
      const seen = await tx.onlineReturn.findUnique({ where: { account_externalId: { account, externalId: object.id } } });
      if (seen) return { reason: "Already recorded.", payment: null };
      const payment = await tx.onlinePayment.findFirst({ where: { account, paymentIntentId, status: "PAID" } });
      const row = await tx.onlineReturn.create({
        data: { account, externalId: object.id, kind, paymentIntentId, amount: value, status: "WAITING" },
      });
      // Either the payment's own event hasn't arrived yet, or this isn't a MedSync payment.
      if (!payment) return { reason: "Waiting for its payment.", payment: null };
      await this.applyReturn(tx, payment.id, row);
      return { reason: "Recorded.", payment };
    }));
    if (!result.payment) return { recorded: false, reason: result.reason };
    await this.notifyReturn(result.payment, kind === "REFUND"
      ? `${moneyText(value, result.payment.currency)} was refunded to a card`
      : `A bank took back ${moneyText(value, result.payment.currency)} (chargeback)`);
    return { recorded: true, reason: result.reason };
  }

  private async applyReturn(tx: Tx, onlinePaymentId: string, row: OnlineReturn) {
    const source = await tx.onlinePayment.findUniqueOrThrow({ where: { id: onlinePaymentId } });
    let left = money(row.amount);
    let unappliedAmount = ZERO;
    let saleAmount = ZERO;

    const payment = source.paymentId
      ? await tx.payment.findFirst({ where: { id: source.paymentId, organizationId: source.organizationId }, include: { allocations: true } })
      : null;
    if (payment && payment.status !== "REVERSED") {
      // 1. Money that was never applied to a visit.
      const applied = sum(payment.allocations.map((allocation) => allocation.amount));
      const free = Prisma.Decimal.max(ZERO, money(payment.amount).minus(applied).minus(payment.refundedUnapplied));
      unappliedAmount = Prisma.Decimal.min(free, left);
      if (unappliedAmount.gt(ZERO)) {
        await tx.payment.update({ where: { id: payment.id }, data: { refundedUnapplied: money(payment.refundedUnapplied).plus(unappliedAmount) } });
        left = left.minus(unappliedAmount);
      }

      // 2. Visits where the patient has a credit, then the other visits, newest first.
      const returned = await tx.refund.findMany({ where: { organizationId: source.organizationId, paymentId: payment.id, status: "ISSUED" } });
      const balances = new Map((await this.claimBalances(tx, source.organizationId, source.patientId)).map((claim) => [claim.id, claim.balance]));
      const parts = payment.allocations.map((allocation) => ({
        claimId: allocation.claimId,
        room: money(allocation.amount).minus(sum(returned.filter((refund) => refund.claimId === allocation.claimId).map((refund) => refund.amount))),
        credit: Prisma.Decimal.max(ZERO, (balances.get(allocation.claimId) ?? ZERO).negated()),
        take: ZERO,
      })).reverse();
      for (const limit of ["credit", "room"] as const) {
        for (const part of parts) {
          const most = Prisma.Decimal.min(left, limit === "credit" ? Prisma.Decimal.min(part.credit, part.room) : part.room.minus(part.take));
          if (most.lte(ZERO)) continue;
          part.take = part.take.plus(most);
          left = left.minus(most);
        }
      }
      for (const part of parts.filter((candidate) => candidate.take.gt(ZERO))) {
        await tx.refund.create({
          data: {
            organizationId: source.organizationId,
            patientId: source.patientId,
            claimId: part.claimId,
            paymentId: payment.id,
            amount: part.take,
            reason: row.kind === "REFUND" ? "Refunded to the card" : "Chargeback by the card's bank",
            method: "CARD",
            reference: row.externalId,
            issuedAt: new Date(),
          },
        });
      }
    } else if (payment) {
      // The payment was already reversed, so the balances are right; only the sale part can be left.
      left = Prisma.Decimal.max(ZERO, left.minus(payment.amount));
    }

    // 3. The desk sale.
    if (left.gt(ZERO) && source.saleId) {
      const taken = sum((await tx.onlineReturn.findMany({ where: { onlinePaymentId: source.id, status: "RECORDED" }, select: { saleAmount: true } })).map((other) => other.saleAmount));
      saleAmount = Prisma.Decimal.min(left, Prisma.Decimal.max(ZERO, money(source.saleAmount).minus(taken)));
      if (saleAmount.gt(ZERO)) {
        await this.changeSalePaid(tx, source, saleAmount.negated(), row.externalId);
        left = left.minus(saleAmount);
      }
    }
    if (left.gt(ZERO)) this.logger.error(`${amount(left)} of ${row.externalId} couldn't be matched to payment ${source.id}; check it by hand.`);

    await tx.onlineReturn.update({ where: { id: row.id }, data: { status: "RECORDED", onlinePaymentId: source.id, unappliedAmount, saleAmount } });
    await tx.onlinePayment.update({ where: { id: source.id }, data: { returnedAmount: money(source.returnedAmount).plus(row.amount) } });
    await tx.auditEvent.create({
      data: {
        organizationId: source.organizationId,
        action: row.kind === "REFUND" ? "ONLINE_REFUND_RECORDED" : "ONLINE_CHARGEBACK_RECORDED",
        entityType: "OnlinePayment",
        entityId: source.id,
        details: { amount: amount(money(row.amount)), reference: row.externalId, unmatched: amount(left) },
      },
    });
  }

  private async changeSalePaid(tx: Tx, source: OnlinePayment, change: Prisma.Decimal, reference: string) {
    const sale = await tx.sale.findFirst({ where: { id: source.saleId ?? "", organizationId: source.organizationId } });
    if (!sale) return;
    const paidAmount = money(sale.paidAmount).plus(change);
    await tx.saleTender.create({ data: { organizationId: source.organizationId, saleId: sale.id, method: "CARD", amount: change, reference, createdById: sale.createdById } });
    await tx.sale.update({
      where: { id: sale.id },
      data: { paidAmount, ...(sale.status === "VOID" ? {} : { status: paidAmount.gte(sale.total) ? "PAID" : "OPEN" }) },
    });
  }

  /** A refund failed, or the practice won a dispute: the money is back. */
  private async undoReturn(account: string, kind: ReturnKind, object: Pick<StripeObject, "id" | "amount" | "payment_intent">): Promise<Handled> {
    const payment = await this.withRetry(() => this.serializable(async (tx) => {
      const row = await tx.onlineReturn.findUnique({ where: { account_externalId: { account, externalId: object.id } } });
      if (!row) {
        // Arrived before the refund itself: remember it, so the refund isn't recorded later.
        await tx.onlineReturn.create({
          data: { account, externalId: object.id, kind, paymentIntentId: object.payment_intent ?? null, amount: fromCents(object.amount ?? 0), status: "UNDONE" },
        });
        return null;
      }
      if (row.status === "UNDONE") return null;
      await tx.onlineReturn.update({ where: { id: row.id }, data: { status: "UNDONE" } });
      if (row.status !== "RECORDED" || !row.onlinePaymentId) return null;

      const source = await tx.onlinePayment.findUniqueOrThrow({ where: { id: row.onlinePaymentId } });
      if (source.paymentId && money(row.unappliedAmount).gt(ZERO)) {
        await tx.payment.update({ where: { id: source.paymentId }, data: { refundedUnapplied: { decrement: row.unappliedAmount } } });
      }
      await tx.refund.updateMany({
        where: { organizationId: source.organizationId, paymentId: source.paymentId ?? "", reference: row.externalId, status: "ISSUED" },
        data: { status: "VOID", voidReason: kind === "REFUND" ? "The card refund failed" : "The chargeback was returned" },
      });
      if (money(row.saleAmount).gt(ZERO)) await this.changeSalePaid(tx, source, money(row.saleAmount), `${row.externalId} (returned)`);
      await tx.onlinePayment.update({ where: { id: source.id }, data: { returnedAmount: { decrement: row.amount } } });
      await tx.auditEvent.create({
        data: { organizationId: source.organizationId, action: kind === "REFUND" ? "ONLINE_REFUND_FAILED" : "ONLINE_CHARGEBACK_RETURNED", entityType: "OnlinePayment", entityId: source.id, details: { reference: row.externalId } },
      });
      return source;
    }));
    if (!payment) return { recorded: false, reason: "Nothing to undo." };
    await this.notifyReturn(payment, kind === "REFUND" ? "A card refund failed, so the money is still yours to return" : "A chargeback was decided in your favor");
    return { recorded: true, reason: "Undone." };
  }

  private async recordDisputeStatus(event: StripeEvent, account: string): Promise<Handled> {
    const dispute = event.data.object;
    if (!dispute.payment_intent || !dispute.status) return { recorded: false, reason: "Not linked to a card payment." };
    const payment = await this.prisma.onlinePayment.findFirst({ where: { account, paymentIntentId: dispute.payment_intent } });
    if (!payment) return { recorded: false, reason: "Not a MedSync payment." };
    // A late "created" or "updated" event must not replace the final result.
    if (["won", "lost"].includes(payment.disputeStatus ?? "") && event.type !== "charge.dispute.closed") return { recorded: false, reason: "Already decided." };
    if (payment.disputeStatus === dispute.status) return { recorded: false, reason: "No change." };
    await this.prisma.onlinePayment.update({ where: { id: payment.id }, data: { disputeStatus: dispute.status } });
    if (event.type === "charge.dispute.created") {
      await this.notifyReturn(payment, "A patient disputed a card payment. Answer it in Stripe before its deadline");
    }
    return { recorded: true, reason: "Dispute updated." };
  }

  private notifyReturn(payment: OnlinePayment, title: string) {
    return this.notifications.notifyRoles(payment.organizationId, [UserRole.ADMIN, UserRole.BILLING_SPECIALIST], {
      type: "ONLINE_PAYMENT",
      title,
      body: "Balances are updated automatically. If someone also recorded this by hand, void that entry.",
      link: payment.paymentId ? `/dashboard/billing/payments/${payment.paymentId}` : `/dashboard/sales/${payment.saleId}`,
    });
  }

  /* ---------- Staff ---------- */

  /** The card payment behind a payment or sale, with what can still be refunded. */
  async details(user: AuthenticatedUser, where: { paymentId?: string; saleId?: string }) {
    if (![Permission.PaymentsRead, Permission.InvoicesRead, Permission.SalesWrite].some((permission) => user.permissions.includes(permission))) {
      throw new ForbiddenException("You do not have access to payments.");
    }
    if (!where.paymentId && !where.saleId) throw new BadRequestException("Choose a payment or a sale.");
    const rows = await this.prisma.onlinePayment.findMany({
      where: { organizationId: user.organizationId, status: "PAID", ...(where.paymentId ? { paymentId: where.paymentId } : { saleId: where.saleId }) },
      orderBy: { createdAt: "asc" },
    });
    return rows.map((row) => this.present(row, user));
  }

  private present(row: OnlinePayment, user: AuthenticatedUser) {
    const refundable = Prisma.Decimal.max(ZERO, money(row.amount).minus(row.returnedAmount));
    return {
      id: row.id,
      amount: amount(money(row.amount)),
      returned: amount(money(row.returnedAmount)),
      refundable: amount(refundable),
      disputeStatus: row.disputeStatus,
      paidAt: row.paidAt,
      canRefund: user.permissions.includes(Permission.RefundsIssue) && refundable.gt(ZERO) && Boolean(row.paymentIntentId) && (!row.disputeStatus || ["won", "warning_closed"].includes(row.disputeStatus)),
    };
  }

  /** Sends money back to the patient's card through Stripe, then records it. */
  async refund(id: string, requested: number, user: AuthenticatedUser, ipAddress?: string) {
    if (!user.permissions.includes(Permission.RefundsIssue)) throw new ForbiddenException("Only billing staff can refund card payments.");
    const payment = await this.prisma.onlinePayment.findFirst({ where: { id, organizationId: user.organizationId, status: "PAID" } });
    if (!payment?.paymentIntentId) throw new NotFoundException("Card payment not found.");
    const view = this.present(payment, user);
    if (!view.canRefund) throw new BadRequestException("This payment can't be refunded (nothing is left, or it's disputed).");
    const value = new Prisma.Decimal(requested).toDecimalPlaces(2);
    if (value.lte(ZERO)) throw new BadRequestException("Enter an amount to refund.");
    if (value.gt(view.refundable)) throw new BadRequestException(`At most ${moneyText(view.refundable, payment.currency)} can be refunded.`);
    const account = await this.credentials.stripe(user.organizationId);
    if (!account || account.account !== payment.account) {
      throw new BadRequestException("This payment was taken with different Stripe keys. Refund it in that Stripe account; it's recorded here automatically if its webhook is still set up.");
    }
    await recordAudit(this.prisma, user, "ONLINE_REFUND_REQUESTED", "OnlinePayment", payment.id, { details: { amount: amount(value) }, ipAddress });
    // The same amount with the same refund history is the same refund, so a double click refunds
    // once. A failed refund is part of the history, so it can be tried again.
    const history = await this.prisma.onlineReturn.count({ where: { account: payment.account, paymentIntentId: payment.paymentIntentId } });
    const refund = await this.stripe.refund(account.keys, payment.paymentIntentId, toCents(value), `refund-${payment.id}-${history}-${toCents(value)}`);
    if (refund.status === "failed" || refund.status === "canceled") throw new BadRequestException("Stripe couldn't refund this card. Nothing was returned.");
    // Stripe's webhook reports it too; whichever comes first is saved.
    await this.recordReturn(payment.account, "REFUND", { id: refund.id, amount: refund.amount, payment_intent: refund.payment_intent ?? payment.paymentIntentId });
    return this.present(await this.prisma.onlinePayment.findUniqueOrThrow({ where: { id: payment.id } }), user);
  }

  /* ---------- Helpers ---------- */

  private serializable<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    // Prisma waits only 2 seconds for a connection by default, which isn't enough on a busy server.
    return this.prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 20_000 });
  }

  /**
   * Runs the work again when it conflicts with another change (P2034), when the database
   * was too busy and nothing was saved (P2028), or when the same event was saved at the
   * same moment (P2002): the second try sees what was saved.
   */
  private async withRetry<T>(work: () => Promise<T>, attempts = 5): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await work();
      } catch (error) {
        const again = error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2028", "P2002"].includes(error.code);
        if (!again || attempt >= attempts) {
          this.logger.error(`Saving an online payment change failed: ${String(error)}`);
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, attempt * 50 + Math.random() * 50));
      }
    }
  }
}
