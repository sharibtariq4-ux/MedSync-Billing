import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../auth/auth.types";
import { amount, money, SUBMITTED_CLAIM_STATUSES, sum, ZERO } from "../billing/billing-rules";
import { claimFinancials } from "../billing/claim-scrubber";
import { NotificationService } from "../notifications/notification.service";
import { PrismaService } from "../prisma/prisma.service";
import { StripeService } from "./stripe.service";

type Tx = Prisma.TransactionClient;
const MIN_PAYMENT = new Prisma.Decimal(1);

type StripeEvent = {
  id: string;
  type: string;
  data: {
    object: {
      id: string;
      object: string;
      payment_status?: string;
      amount_total?: number | null;
      currency?: string | null;
      payment_intent?: string | null;
      metadata?: Record<string, string> | null;
    };
  };
};

/**
 * Patients pay their balance (what they owe after insurance) online with a card.
 * MedSync creates a Stripe Checkout session for the amount; when Stripe confirms the
 * payment (webhook), the payment is recorded and applied to the patient's oldest
 * balances first. Anything left over stays unapplied for billing staff to handle.
 */
@Injectable()
export class OnlinePaymentService {
  private readonly logger = new Logger(OnlinePaymentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeService,
    private readonly config: ConfigService,
    private readonly notifications: NotificationService,
  ) {}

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

  async startCheckout(user: AuthenticatedUser, requested?: number) {
    if (user.role !== UserRole.PATIENT) throw new ForbiddenException("Online payments are made by patients in the portal.");
    const patient = await this.prisma.patient.findFirst({
      where: { userId: user.id, organizationId: user.organizationId },
      select: { id: true, email: true, organization: { select: { name: true } } },
    });
    if (!patient) throw new NotFoundException("Your portal account isn't linked to a patient record yet. Contact the practice.");
    const owed = await this.payable(this.prisma, user.organizationId, patient.id);
    if (owed.lt(MIN_PAYMENT)) throw new BadRequestException("You don't have a balance to pay online.");
    const payNow = requested === undefined ? owed : new Prisma.Decimal(requested).toDecimalPlaces(2);
    if (payNow.lt(MIN_PAYMENT)) throw new BadRequestException("The smallest online payment is $1.00.");
    if (payNow.gt(owed)) throw new BadRequestException(`You owe ${amount(owed)}; you can't pay more than that online.`);

    const origin = (this.config.get<string>("FRONTEND_ORIGIN") ?? "http://localhost:3000").replace(/\/$/, "");
    const cents = Number(payNow.times(100).toFixed(0));
    const session = await this.stripe.createCheckout({
      amountCents: cents,
      description: `Payment to ${patient.organization.name}`,
      customerEmail: patient.email,
      successUrl: `${origin}/dashboard/patient/billing?payment=success`,
      cancelUrl: `${origin}/dashboard/patient/billing?payment=cancelled`,
      // Identifiers only: no names, diagnoses or visit details go to Stripe.
      metadata: { organizationId: user.organizationId, patientId: patient.id, purpose: "PATIENT_BALANCE" },
      idempotencyKey: `checkout-${patient.id}-${cents}-${Math.floor(Date.now() / 60_000)}`,
    });
    await this.prisma.auditEvent.create({
      data: { organizationId: user.organizationId, actorUserId: user.id, action: "ONLINE_PAYMENT_STARTED", entityType: "Patient", entityId: patient.id, details: { amount: amount(payNow), session: session.id } },
    });
    return { url: session.url, amount: amount(payNow) };
  }

  /** Handles a verified Stripe event. Returns what happened, for the webhook response and tests. */
  async handleEvent(event: StripeEvent): Promise<{ recorded: boolean; reason: string; paymentId?: string }> {
    if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded") {
      return { recorded: false, reason: `Ignored ${event.type}.` };
    }
    const session = event.data.object;
    if (session.payment_status !== "paid") return { recorded: false, reason: "Not paid yet." };
    const meta = session.metadata ?? {};
    if (meta.purpose !== "PATIENT_BALANCE" || !meta.organizationId || !meta.patientId) return { recorded: false, reason: "Not a MedSync balance payment." };
    if ((session.currency ?? "usd").toLowerCase() !== "usd" || !session.amount_total) return { recorded: false, reason: "Unexpected currency or amount." };

    const organizationId = meta.organizationId;
    const patient = await this.prisma.patient.findFirst({
      where: { id: meta.patientId, organizationId },
      select: { id: true, firstName: true, lastName: true, userId: true },
    });
    if (!patient) return { recorded: false, reason: "Patient not found." };
    const paid = new Prisma.Decimal(session.amount_total).dividedBy(100);
    const reference = `STRIPE-${session.payment_intent ?? session.id}`;

    try {
      const paymentId = await this.prisma.$transaction(
        async (tx) => {
          const existing = await tx.payment.findFirst({ where: { organizationId, reference }, select: { id: true } });
          if (existing) return null;
          // Apply to the oldest balances first; the rest stays unapplied for staff.
          let left = paid;
          const allocations: Array<{ claimId: string; amount: Prisma.Decimal }> = [];
          for (const claim of await this.openBalances(tx, organizationId, patient.id)) {
            if (left.lte(ZERO)) break;
            const share = Prisma.Decimal.min(left, claim.balance);
            allocations.push({ claimId: claim.id, amount: share });
            left = left.minus(share);
          }
          const now = new Date();
          const payment = await tx.payment.create({
            data: {
              organizationId,
              reference,
              source: "PATIENT",
              patientId: patient.id,
              payerName: `${patient.firstName} ${patient.lastName}`,
              paymentDate: now,
              method: "CARD",
              amount: paid,
              status: "POSTED",
              postedAt: now,
              notes: `Paid online by card (Stripe Checkout ${session.id}).${left.gt(ZERO) ? ` ${amount(left)} wasn't applied to a balance.` : ""}`,
              allocations: { create: allocations.map((allocation) => ({ claimId: allocation.claimId, amount: allocation.amount })) },
            },
            select: { id: true },
          });
          await tx.auditEvent.create({
            data: {
              organizationId,
              actorUserId: patient.userId,
              action: "ONLINE_PAYMENT_RECORDED",
              entityType: "Payment",
              entityId: payment.id,
              details: { amount: amount(paid), claims: allocations.length, unapplied: amount(left), event: event.id },
            },
          });
          return { id: payment.id, unapplied: left };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      if (!paymentId) return { recorded: false, reason: "Already recorded." };

      await this.notifications.notifyRoles(organizationId, [UserRole.ADMIN, UserRole.BILLING_SPECIALIST], {
        type: "ONLINE_PAYMENT",
        title: `Online payment of $${amount(paid)} from ${patient.firstName} ${patient.lastName}`,
        body: paymentId.unapplied.gt(ZERO) ? `$${amount(paymentId.unapplied)} wasn't applied to a balance; review it in Reconciliation.` : "Applied to the patient's balance.",
        link: `/dashboard/billing/payments/${paymentId.id}`,
      });
      if (patient.userId) {
        await this.notifications.notifyUser(organizationId, patient.userId, {
          type: "ONLINE_PAYMENT",
          title: `Thank you: we received your payment of $${amount(paid)}`,
          body: "It's applied to your balance. A receipt is in Billing.",
          link: "/dashboard/patient/billing",
        });
      }
      return { recorded: true, reason: "Recorded.", paymentId: paymentId.id };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) {
        return { recorded: false, reason: "Already recorded." };
      }
      this.logger.error(`Recording online payment failed: ${String(error)}`);
      throw error;
    }
  }

  /** For the patient billing page. */
  async availability(organizationId: string, patientId: string) {
    if (!this.stripe.isConfigured()) {
      return { available: false, reason: "Online payment isn't available yet. Pay at the front desk or call the practice." };
    }
    const owed = await this.payable(this.prisma, organizationId, patientId);
    return owed.lt(MIN_PAYMENT)
      ? { available: false, reason: "You don't have a balance to pay online right now." }
      : { available: true, reason: `Pay $${amount(money(owed))} or part of it securely by card. You'll be taken to our payment processor's page.` };
  }
}
