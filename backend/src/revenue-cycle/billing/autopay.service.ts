// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Autopay for payment plans and membership dues.
import { BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { PatientStatus, Prisma, SavedCard, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { NotificationService } from "../../platform/notifications/notification.service";
import { OnlinePaymentService } from "../payments-online/online-payment.service";
import { SavedCardService } from "../payments-online/saved-card.service";
import { moneyFor } from "../../platform/common/currency";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { amount, money, ZERO } from "./billing-rules";
import { PatientAccountService } from "./patient-account.service";

const DAY = 86_400_000;
const MAX_TRIES = 3;
const RETRY_AFTER_MS = 3 * DAY;
const NOTICE_MS = 3 * DAY;
/** Below this, the patient pays it another way. */
const SMALLEST = new Prisma.Decimal(1);

export type AutopayTarget = "PLAN" | "MEMBERSHIP";
type Due = { key: string; patientId: string; cardId: string; amount: Prisma.Decimal; saleId: string | null };

/**
 * Autopay for payment plans and membership dues. Only the patient can turn it on, for
 * one plan or membership at a time, and only what falls due after that is charged:
 * never more than one instalment at a time, or more than is still owed.
 */
@Injectable()
export class AutopayService {
  private readonly logger = new Logger(AutopayService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: PatientAccountService,
    private readonly cards: SavedCardService,
    private readonly payments: OnlinePaymentService,
    private readonly notifications: NotificationService,
  ) {}

  /* ---------- Patient portal ---------- */

  async mine(user: AuthenticatedUser) {
    const patient = await this.cards.ownPatient(user);
    const [available, enabled, card, plans, memberships] = await Promise.all([
      this.payments.isAvailable(user.organizationId),
      this.isEnabled(user.organizationId),
      this.cards.active(user.organizationId, patient.id).catch(() => null),
      this.accounts.plans(user, { patientId: patient.id }),
      this.prisma.patientPackage.findMany({
        where: { organizationId: user.organizationId, patientId: patient.id, kind: "MEMBERSHIP", status: "ACTIVE" },
        select: { id: true, name: true, price: true, nextDueAt: true, autopayCardId: true },
      }),
    ]);
    return {
      available: available && enabled,
      card: card ? { brand: card.brand, last4: card.last4, expMonth: card.expMonth, expYear: card.expYear } : null,
      plans: plans.filter((plan) => plan.status === "ACTIVE").map((plan) => ({
        id: plan.id, installmentAmount: plan.installmentAmount, frequency: plan.frequency, remaining: plan.remaining, nextDue: plan.nextDue,
        autopay: Boolean(card) && plan.autopayCardId === card?.id,
      })),
      memberships: memberships.map((row) => ({
        id: row.id, name: row.name, price: amount(money(row.price)), nextDueAt: row.nextDueAt, autopay: Boolean(card) && row.autopayCardId === card?.id,
      })),
    };
  }

  async setAutopay(user: AuthenticatedUser, input: { target: AutopayTarget; id: string; enabled: boolean }, ipAddress?: string) {
    const patient = await this.cards.ownPatient(user);
    let data: { autopayCardId: string | null; autopayConsentAt: Date | null } = { autopayCardId: null, autopayConsentAt: null };
    if (input.enabled) {
      const card = await this.cards.active(user.organizationId, patient.id);
      if (!card) throw new BadRequestException("Save a card first.");
      if (!(await this.isEnabled(user.organizationId))) throw new BadRequestException("The practice has turned autopay off. Contact them for help.");
      data = { autopayCardId: card.id, autopayConsentAt: new Date() };
    }
    const where = { id: input.id, organizationId: user.organizationId, patientId: patient.id, ...(input.enabled ? { status: "ACTIVE" } : {}) };
    await this.prisma.$transaction(async (tx) => {
      const changed = input.target === "PLAN"
        ? await tx.paymentPlan.updateMany({ where, data })
        : await tx.patientPackage.updateMany({ where: { ...where, kind: "MEMBERSHIP" }, data });
      if (changed.count !== 1) throw new NotFoundException(input.target === "PLAN" ? "That payment plan isn't active." : "That membership isn't active.");
      // The record of the patient's permission.
      await recordAudit(tx, user, input.enabled ? "AUTOPAY_AUTHORIZED" : "AUTOPAY_STOPPED", input.target === "PLAN" ? "PaymentPlan" : "PatientPackage", input.id, {
        details: data.autopayCardId ? { savedCardId: data.autopayCardId } : undefined, ipAddress,
      });
    });
    return this.mine(user);
  }

  /** On unless an administrator switched the automation off. */
  private async isEnabled(organizationId: string) {
    const setting = await this.prisma.automationSetting.findUnique({ where: { organizationId_key: { organizationId, key: "AUTOPAY" } }, select: { enabled: true } });
    return setting?.enabled ?? true;
  }

  /* ---------- Automation ---------- */

  /** Settles unclear charges, then charges what's due. Each patient is charged at most once per run. */
  async run(organizationId: string, now = new Date()) {
    const unknown = await this.cards.settle(organizationId);
    const charged = new Set<string>();
    const counts = { PAID: 0, FAILED: 0, PENDING: 0, SKIPPED: 0 };
    for (const due of [...(await this.planCharges(organizationId, now)), ...(await this.membershipCharges(organizationId))]) {
      if (charged.has(due.patientId)) continue;
      const card = await this.usableCard(organizationId, due);
      if (!card) continue;
      const key = await this.nextTry(due.key, now);
      if (!key) continue;
      charged.add(due.patientId);
      try {
        // Asked again for each patient, right before charging.
        const limit = due.saleId ? due.amount : Prisma.Decimal.min(due.amount, await this.payments.balanceOwed(organizationId, due.patientId));
        if (limit.lt(SMALLEST)) continue;
        const result = await this.cards.charge({ organizationId, patientId: due.patientId, card, amount: limit, saleId: due.saleId, key });
        counts[result] += 1;
        if (result === "FAILED" && key.endsWith(`:${MAX_TRIES}`)) await this.tellStaff(organizationId, due.patientId);
      } catch (error) {
        // One patient's problem must not stop the others. settle() checks any open charge.
        counts.PENDING += 1;
        this.logger.error(`Autopay ${key} stopped: ${String(error)}`);
      }
    }
    const noticed = await this.notices(organizationId, now);
    const pending = counts.PENDING + unknown;
    return {
      items: counts.PAID + counts.FAILED + noticed,
      summary: [`${counts.PAID} paid`, `${counts.FAILED} declined or failed`, `${noticed} reminder${noticed === 1 ? "" : "s"} sent`, ...(pending ? [`${pending} waiting for Stripe`] : [])].join(", ") + ".",
    };
  }

  private async planCharges(organizationId: string, now: Date): Promise<Due[]> {
    const charges: Due[] = [];
    for (const plan of await this.accounts.plans({ organizationId }, { status: "ACTIVE" })) {
      if (plan.status !== "ACTIVE" || !plan.autopayCardId || !plan.autopayConsentAt) continue;
      let dueSoFar = ZERO;
      for (const row of plan.schedule) {
        dueSoFar = dueSoFar.plus(row.amount);
        if (row.due > now) break;
        if (row.due < plan.autopayConsentAt) continue;
        const behind = dueSoFar.minus(plan.paid);
        if (behind.lte(ZERO)) continue;
        const key = `plan:${plan.id}:${row.due.toISOString().slice(0, 10)}`;
        // Already collected once. If it was refunded since, staff decide what's next.
        if (!(await this.canStillCharge(key))) continue;
        charges.push({ key, patientId: plan.patient.id, cardId: plan.autopayCardId, amount: Prisma.Decimal.min(money(row.amount), behind), saleId: null });
        break;
      }
    }
    return charges;
  }

  private async membershipCharges(organizationId: string): Promise<Due[]> {
    const packages = await this.prisma.patientPackage.findMany({
      where: { organizationId, kind: "MEMBERSHIP", status: "ACTIVE", autopayCardId: { not: null }, autopayConsentAt: { not: null } },
      select: { id: true, patientId: true, autopayCardId: true, autopayConsentAt: true },
    });
    const charges: Due[] = [];
    for (const membership of packages) {
      const sales = await this.prisma.sale.findMany({
        where: { organizationId, patientPackageId: membership.id, kind: "DUES", status: "OPEN", soldAt: { gte: membership.autopayConsentAt! } },
        orderBy: { soldAt: "asc" },
      });
      for (const sale of sales) {
        const key = `sale:${sale.id}`;
        if (!(await this.canStillCharge(key))) continue;
        charges.push({ key, patientId: membership.patientId, cardId: membership.autopayCardId!, amount: money(sale.total).minus(sale.paidAmount), saleId: sale.id });
        break;
      }
    }
    return charges;
  }

  /** Not collected yet, and not out of tries. */
  private async canStillCharge(key: string) {
    const tries = await this.prisma.onlinePayment.findMany({ where: { autopayKey: { startsWith: `${key}:` } }, select: { status: true } });
    return tries.length < MAX_TRIES && !tries.some((row) => row.status === "PAID");
  }

  /** The next try's key, or null when it's too soon to try again. */
  private async nextTry(key: string, now: Date): Promise<string | null> {
    const tries = await this.prisma.onlinePayment.findMany({ where: { autopayKey: { startsWith: `${key}:` } }, orderBy: { createdAt: "desc" }, select: { status: true, createdAt: true } });
    if (tries.length >= MAX_TRIES || tries.some((row) => row.status !== "FAILED")) return null;
    if (tries[0] && now.getTime() - tries[0].createdAt.getTime() < RETRY_AFTER_MS) return null;
    return `${key}:${tries.length + 1}`;
  }

  private async usableCard(organizationId: string, due: Due): Promise<SavedCard | null> {
    const patient = await this.prisma.patient.findFirst({ where: { id: due.patientId, organizationId }, select: { status: true, collectionsStatus: true } });
    if (!patient || patient.status === PatientStatus.ARCHIVED || patient.collectionsStatus) return null;
    const card = await this.cards.active(organizationId, due.patientId);
    return card?.id === due.cardId ? card : null;
  }

  private async tellStaff(organizationId: string, patientId: string) {
    const patient = await this.prisma.patient.findUnique({ where: { id: patientId }, select: { firstName: true, lastName: true } });
    await this.notifications.notifyRoles(organizationId, [UserRole.ADMIN, UserRole.BILLING_SPECIALIST], {
      type: "AUTOPAY_FAILED",
      title: `Autopay failed ${MAX_TRIES} times for ${patient?.firstName ?? "a patient"} ${patient?.lastName ?? ""}`.trim(),
      body: "MedSync won't try this payment again. Contact the patient about another way to pay.",
      link: `/dashboard/patients/${patientId}/wallet`,
    });
  }

  /** Tells patients about a plan payment up to three days before it's taken. */
  private async notices(organizationId: string, now: Date) {
    let sent = 0;
    for (const plan of await this.accounts.plans({ organizationId }, { status: "ACTIVE" })) {
      if (plan.status !== "ACTIVE" || !plan.autopayCardId || !plan.autopayConsentAt) continue;
      const next = plan.schedule.find((row) => row.due > now);
      if (!next || next.due.getTime() - now.getTime() > NOTICE_MS || money(plan.remaining).lte(ZERO)) continue;
      const [patient, card] = await Promise.all([
        this.prisma.patient.findFirst({ where: { id: plan.patient.id, organizationId }, select: { userId: true } }),
        this.cards.active(organizationId, plan.patient.id).catch(() => null),
      ]);
      if (!patient?.userId || !card || card.id !== plan.autopayCardId) continue;
      const fresh = await this.prisma.automationMarker
        .create({ data: { organizationId, key: "AUTOPAY", entityId: plan.id, marker: `notice:${next.due.toISOString().slice(0, 10)}` } })
        .then(() => true)
        .catch((error: unknown) => {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
          throw error;
        });
      if (!fresh) continue;
      await this.notifications.notifyUser(organizationId, patient.userId, {
        type: "AUTOPAY_UPCOMING",
        title: `Automatic payment of up to ${await moneyFor(this.prisma, organizationId, Prisma.Decimal.min(money(next.amount), money(plan.remaining)))} on ${next.due.toISOString().slice(0, 10)}`,
        body: `From your card ending in ${card.last4 ?? "****"}. You can turn autopay off before then.`,
        link: "/dashboard/patient/autopay",
      });
      sent += 1;
    }
    return sent;
  }
}
