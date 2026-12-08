// API › Revenue cycle › payments-online · business logic (service) · used by: Patient (pay online) and Biller
// What it does: Cards patients save for autopay.
import { ForbiddenException, HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { OnlinePayment, Prisma, SavedCard, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { amount, money } from "../billing/billing-rules";
import { recordAudit } from "../../platform/common/audit";
import { PracticeCredentials } from "../../platform/integrations/practice-credentials.service";
import { NotificationService } from "../../platform/notifications/notification.service";
import { currencyOf, moneyText } from "../../platform/common/currency";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { OnlinePaymentService } from "./online-payment.service";
import { StripeRefusedError, StripeService, type PaymentIntent } from "./stripe.service";

const HOUR = 3_600_000;
/** Longer than a Checkout page can stay open. */
const OPEN_PAGE_MS = 40 * 60_000;

export type AutopayCharge = {
  organizationId: string;
  patientId: string;
  card: SavedCard;
  amount: Prisma.Decimal;
  saleId: string | null;
  /** What it's for plus the try number. Each key is charged at most once. */
  key: string;
};
export type ChargeResult = "PAID" | "FAILED" | "PENDING" | "SKIPPED";

/**
 * Cards patients save for autopay. Stripe collects and holds the card; MedSync keeps
 * only its references. A charge whose outcome isn't known stays open, and nothing else
 * is charged for that patient until settle() has asked Stripe what happened.
 */
@Injectable()
export class SavedCardService {
  private readonly logger = new Logger(SavedCardService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeService,
    private readonly credentials: PracticeCredentials,
    private readonly payments: OnlinePaymentService,
    private readonly notifications: NotificationService,
    private readonly config: ConfigService,
  ) {}

  async ownPatient(user: AuthenticatedUser) {
    if (user.role !== UserRole.PATIENT) throw new ForbiddenException("Only patients can manage their saved card.");
    const patient = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Your portal account isn't linked to a patient record yet. Contact the practice.");
    return patient;
  }

  /** The card autopay would use: the newest one saved in the Stripe account the practice uses now. */
  async active(organizationId: string, patientId: string): Promise<SavedCard | null> {
    const account = await this.credentials.stripe(organizationId);
    if (!account) return null;
    return this.prisma.savedCard.findFirst({ where: { organizationId, patientId, status: "ACTIVE", account: account.account }, orderBy: { updatedAt: "desc" } });
  }

  /* ---------- Saving and removing a card ---------- */

  async startSaving(user: AuthenticatedUser, ipAddress?: string) {
    const patient = await this.ownPatient(user);
    const account = await this.credentials.stripe(user.organizationId);
    if (!account) throw new ServiceUnavailableException("Saving a card isn't available. Contact the practice.");
    const current = await this.active(user.organizationId, patient.id);
    const card = await this.prisma.savedCard.create({ data: { organizationId: user.organizationId, patientId: patient.id, account: account.account } });
    // Identifiers only: no names or health details go to Stripe.
    const metadata = { organizationId: user.organizationId, patientId: patient.id, purpose: "SAVE_CARD", savedCardId: card.id };
    const customerId = current?.customerId ?? (await this.stripe.createCustomer(account.keys, metadata, `customer-${card.id}`)).id;
    await this.prisma.savedCard.update({ where: { id: card.id }, data: { customerId } });
    const origin = (this.config.get<string>("FRONTEND_ORIGIN") ?? "http://localhost:3000").replace(/\/$/, "");
    const session = await this.stripe.createCardSetup(account.keys, {
      currency: await currencyOf(this.prisma, user.organizationId),
      customerId,
      metadata,
      successUrl: `${origin}/dashboard/patient/autopay?card=saved`,
      cancelUrl: `${origin}/dashboard/patient/autopay?card=cancelled`,
      idempotencyKey: `setup-${card.id}`,
    });
    await recordAudit(this.prisma, user, "SAVED_CARD_STARTED", "SavedCard", card.id, { ipAddress });
    return { url: session.url };
  }

  /** Stripe's webhook: the patient finished saving a card. It replaces any earlier one. */
  async completeSaving(session: { setup_intent?: string | null; metadata?: Record<string, string> | null }, account: string) {
    const id = session.metadata?.savedCardId;
    const card = id ? await this.prisma.savedCard.findFirst({ where: { id, account } }) : null;
    if (!card || !session.setup_intent) return { recorded: false, reason: "Not a MedSync card." };
    if (card.status !== "PENDING") return { recorded: false, reason: "Already recorded." };
    const keys = await this.keysFor(card);
    if (!keys) throw new ServiceUnavailableException("The Stripe keys for this card aren't available.");
    const intent = await this.stripe.getSetupIntent(keys, session.setup_intent);
    if (intent.status !== "succeeded" || !intent.payment_method || intent.customer !== card.customerId) return { recorded: false, reason: "The card wasn't saved." };
    const method = intent.payment_method;

    const replaced = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.savedCard.updateMany({
        where: { id: card.id, status: "PENDING" },
        data: { status: "ACTIVE", paymentMethodId: method.id, brand: method.card?.brand ?? null, last4: method.card?.last4 ?? null, expMonth: method.card?.exp_month ?? null, expYear: method.card?.exp_year ?? null },
      });
      if (claimed.count !== 1) return null;
      const owner = { organizationId: card.organizationId, patientId: card.patientId };
      const old = await tx.savedCard.findMany({ where: { ...owner, status: "ACTIVE", id: { not: card.id } } });
      await tx.savedCard.updateMany({ where: { id: { in: old.map((row) => row.id) } }, data: { status: "REMOVED" } });
      // The patient chose this card to replace the old one, so autopay moves to it.
      const moved = { where: { ...owner, autopayCardId: { in: old.map((row) => row.id) } }, data: { autopayCardId: card.id } };
      await tx.paymentPlan.updateMany(moved);
      await tx.patientPackage.updateMany(moved);
      await tx.auditEvent.create({ data: { organizationId: card.organizationId, action: "SAVED_CARD_ADDED", entityType: "SavedCard", entityId: card.id, details: { replaced: old.length } } });
      return old;
    });
    if (!replaced) return { recorded: false, reason: "Already recorded." };
    for (const old of replaced) await this.detach(old);
    return { recorded: true, reason: "Card saved." };
  }

  /** Removes the card and turns off everything that used it. */
  async remove(user: AuthenticatedUser, ipAddress?: string) {
    const patient = await this.ownPatient(user);
    const owner = { organizationId: user.organizationId, patientId: patient.id };
    const cards = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.savedCard.findMany({ where: { ...owner, status: { in: ["ACTIVE", "PENDING"] } } });
      await tx.savedCard.updateMany({ where: { id: { in: rows.map((row) => row.id) } }, data: { status: "REMOVED" } });
      const off = { where: { ...owner, autopayCardId: { not: null } }, data: { autopayCardId: null, autopayConsentAt: null } };
      await tx.paymentPlan.updateMany(off);
      await tx.patientPackage.updateMany(off);
      for (const row of rows) await recordAudit(tx, user, "SAVED_CARD_REMOVED", "SavedCard", row.id, { ipAddress });
      return rows;
    });
    for (const card of cards) await this.detach(card);
  }

  /** Best effort: MedSync has already stopped using the card. */
  private async detach(card: SavedCard) {
    if (!card.paymentMethodId) return;
    try {
      const keys = await this.keysFor(card);
      if (keys) await this.stripe.detachCard(keys, card.paymentMethodId);
    } catch (error) {
      this.logger.warn(`Saved card ${card.id} couldn't be removed from Stripe: ${String(error)}`);
    }
  }

  private async keysFor(row: { organizationId: string; account: string }) {
    const account = await this.credentials.stripe(row.organizationId);
    return account?.account === row.account ? account.keys : null;
  }

  /* ---------- Charging ---------- */

  async charge(input: AutopayCharge): Promise<ChargeResult> {
    const { card, organizationId, patientId } = input;
    const keys = await this.keysFor(card);
    if (!keys || card.status !== "ACTIVE" || !card.customerId || !card.paymentMethodId) return "SKIPPED";

    // Recorded before Stripe is asked. Nothing is charged while another payment is open.
    const record = await this.payments.reserve(async (tx) => {
      const stillSaved = await tx.savedCard.count({ where: { id: card.id, status: "ACTIVE" } });
      const open = await tx.onlinePayment.count({
        where: {
          organizationId, patientId, status: "OPEN",
          OR: [{ source: "AUTOPAY" }, { source: "CHECKOUT", createdAt: { gt: new Date(Date.now() - OPEN_PAGE_MS) } }],
        },
      });
      const tried = await tx.onlinePayment.count({ where: { autopayKey: input.key } });
      if (!stillSaved || open || tried) return null;
      return tx.onlinePayment.create({
        data: {
          organizationId, patientId, purpose: input.saleId ? "SALE" : "PATIENT_BALANCE", saleId: input.saleId, amount: input.amount,
          account: card.account, source: "AUTOPAY", autopayKey: input.key, savedCardId: card.id,
        },
      });
    });
    if (!record) return "SKIPPED";

    let intent: PaymentIntent;
    try {
      intent = await this.stripe.chargeSavedCard(keys, {
        amountCents: Number(input.amount.times(100).toFixed(0)),
        currency: record.currency,
        customerId: card.customerId,
        paymentMethodId: card.paymentMethodId,
        metadata: { organizationId, patientId, purpose: record.purpose, onlinePaymentId: record.id, source: "AUTOPAY" },
        idempotencyKey: `autopay-${record.id}`,
      });
    } catch (error) {
      if (error instanceof StripeRefusedError) return this.fail(record, error.reason);
      // Unreachable, busy or timed out: the card may have been charged. settle() finds out.
      this.logger.error(`Autopay ${record.id} has no answer yet: ${error instanceof HttpException ? error.message : String(error)}`);
      return "PENDING";
    }
    return this.finish(record, intent);
  }

  /** Asks Stripe about charges that had no clear answer. Returns how many are still unknown. */
  async settle(organizationId: string): Promise<number> {
    const open = await this.prisma.onlinePayment.findMany({ where: { organizationId, source: "AUTOPAY", status: "OPEN" } });
    let unknown = 0;
    for (const record of open) {
      try {
        const card = await this.prisma.savedCard.findUnique({ where: { id: record.savedCardId ?? "" } });
        const keys = card && (await this.keysFor(card));
        if (!card?.customerId || !keys) {
          unknown += 1;
          this.logger.error(`Autopay ${record.id} can't be checked: its Stripe keys aren't available. Check it in Stripe.`);
          continue;
        }
        const intent = await this.stripe.findCharge(keys, card.customerId, record.id, record.createdAt);
        let result: ChargeResult = "PENDING";
        if (intent) result = await this.finish(record, intent);
        // An hour later, a request Stripe never received can't still arrive.
        else if (Date.now() - record.createdAt.getTime() > HOUR) result = await this.fail(record, "Stripe didn't receive the payment");
        if (result === "PENDING") unknown += 1;
      } catch (error) {
        unknown += 1;
        this.logger.error(`Autopay ${record.id} couldn't be checked: ${String(error)}`);
      }
    }
    return unknown;
  }

  private async finish(record: OnlinePayment, intent: PaymentIntent): Promise<ChargeResult> {
    if (intent.status === "succeeded") {
      // If this can't be saved now, the record stays open and settle() or the webhook saves it.
      await this.payments.recordAutopay(intent, record.account);
      return "PAID";
    }
    if (intent.status === "processing") return "PENDING";
    const reason = intent.status === "requires_action" ? "The bank needs the cardholder to approve it" : "The card was declined";
    if (intent.status !== "canceled") {
      // Anything else needs the patient (for example their bank's approval). Cancel it before
      // another try, so it can't go through later as well.
      const keys = await this.keysFor(record);
      if (!keys) return "PENDING";
      const cancelled = await this.stripe.cancelCharge(keys, intent.id).catch(() => null);
      if (cancelled?.status !== "canceled") return "PENDING";
    }
    return this.fail(record, reason);
  }

  private async fail(record: OnlinePayment, reason: string): Promise<ChargeResult> {
    const changed = await this.prisma.onlinePayment.updateMany({ where: { id: record.id, status: "OPEN" }, data: { status: "FAILED", failureReason: reason.slice(0, 200) } });
    if (changed.count !== 1) return "SKIPPED";
    await this.prisma.auditEvent.create({
      data: { organizationId: record.organizationId, action: "AUTOPAY_FAILED", entityType: "OnlinePayment", entityId: record.id, details: { amount: amount(money(record.amount)) } },
    });
    const patient = await this.prisma.patient.findUnique({ where: { id: record.patientId }, select: { userId: true } });
    if (patient?.userId) {
      await this.notifications.notifyUser(record.organizationId, patient.userId, {
        type: "AUTOPAY_FAILED",
        title: `Your automatic payment of ${moneyText(record.amount, record.currency)} didn't go through`,
        body: "Check or replace your saved card, or pay another way.",
        link: "/dashboard/patient/autopay",
      });
    }
    return "FAILED";
  }
}
