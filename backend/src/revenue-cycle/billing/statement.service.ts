// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: What patients owe after insurance: statements (snapshots that were sent), refunds of credits, and the patient portal's view of the patient's own bills and visits.
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { ClaimStatus, EncounterStatus, Prisma, RefundStatus, StatementStatus, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { displayCode } from "../../clinical-care/encounters/code-format";
import { NotificationService } from "../../platform/notifications/notification.service";
import { pageAfter } from "../../platform/common/paging";
import { moneyText } from "../../platform/common/currency";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { OnlinePaymentService } from "../payments-online/online-payment.service";
import { addDays, amount, money, sum, ZERO } from "./billing-rules";
import { claimFinancials } from "./claim-scrubber";
import { CreateRefundDto } from "./dto/billing.dto";

const STATEMENT_DUE_DAYS = 30;

const balanceSelect = {
  id: true,
  claimNumber: true,
  status: true,
  serviceDate: true,
  billedAmount: true, transferredToSecondary: true,
  payerName: true,
  patientId: true,
  provider: { select: { fullName: true } },
  allocations: { select: { amount: true, adjustment: true, patientResponsibility: true, payment: { select: { source: true, status: true } } } },
  refunds: { select: { amount: true, status: true } },
} satisfies Prisma.ClaimSelect;

type BalanceClaim = Prisma.ClaimGetPayload<{ select: typeof balanceSelect }>;

/** Plain-language claim status for patients; never implies more than the payer reported. */
const PATIENT_CLAIM_STATUS: Partial<Record<ClaimStatus, string>> = {
  DRAFT: "Being prepared by the billing team",
  VALIDATION_FAILED: "Being prepared by the billing team",
  READY_FOR_REVIEW: "Being prepared by the billing team",
  APPROVED: "Ready to send to your insurance",
  CORRECTED: "Being corrected and resent to your insurance",
  SUBMITTED: "Sent to your insurance",
  ACKNOWLEDGED: "Received by your insurance",
  IN_ADJUDICATION: "Your insurance is processing it",
  REJECTED: "Returned by your insurance; the billing team is fixing it",
  DENIED: "Denied by your insurance; the billing team is reviewing it",
  PARTIALLY_PAID: "Partly paid by your insurance",
  PAID: "Processed by your insurance",
};

/**
 * What patients owe after insurance: statements (snapshots that were sent), refunds of
 * credits, and the patient portal's view of the patient's own bills and visits.
 */
@Injectable()
export class StatementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly onlinePayments: OnlinePaymentService,
  ) {}

  /* ---------- Staff: balances, statements, refunds ---------- */

  /** Patients with a balance or a credit, from posted payments. */
  async balances(user: AuthenticatedUser) {
    const claims = await this.prisma.claim.findMany({
      where: { organizationId: user.organizationId, status: { not: ClaimStatus.CLOSED }, allocations: { some: {} } },
      select: { ...balanceSelect, patient: { select: { id: true, firstName: true, lastName: true, userId: true } } },
    });
    const lastStatements = await this.prisma.patientStatement.groupBy({
      by: ["patientId"],
      where: { organizationId: user.organizationId, status: StatementStatus.ISSUED },
      _max: { statementDate: true },
    });
    const lastByPatient = new Map(lastStatements.map((row) => [row.patientId, row._max.statementDate]));

    const byPatient = new Map<string, { patient: { id: string; firstName: string; lastName: string; hasPortal: boolean }; balance: Prisma.Decimal; credit: Prisma.Decimal; claims: number; oldest: Date }>();
    for (const claim of claims) {
      const financials = claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary);
      if (financials.patientBalance.isZero()) continue;
      const row = byPatient.get(claim.patientId) ?? {
        patient: { id: claim.patient.id, firstName: claim.patient.firstName, lastName: claim.patient.lastName, hasPortal: Boolean(claim.patient.userId) },
        balance: ZERO,
        credit: ZERO,
        claims: 0,
        oldest: claim.serviceDate,
      };
      if (financials.patientBalance.gt(ZERO)) row.balance = row.balance.plus(financials.patientBalance);
      else row.credit = row.credit.plus(financials.patientBalance.negated());
      row.claims += 1;
      if (claim.serviceDate < row.oldest) row.oldest = claim.serviceDate;
      byPatient.set(claim.patientId, row);
    }
    return [...byPatient.values()]
      .sort((a, b) => b.balance.comparedTo(a.balance))
      .map((row) => ({
        patient: row.patient,
        balance: amount(row.balance),
        credit: amount(row.credit),
        claims: row.claims,
        oldestServiceDate: row.oldest,
        lastStatementDate: lastByPatient.get(row.patient.id) ?? null,
      }));
  }

  async issue(patientId: string, user: AuthenticatedUser, ipAddress?: string) {
    const patient = await this.prisma.patient.findFirst({
      where: { id: patientId, organizationId: user.organizationId },
      select: { id: true, firstName: true, lastName: true, userId: true },
    });
    if (!patient) throw new NotFoundException("Patient not found.");
    const items = (await this.patientClaims(user.organizationId, patient.id))
      .map((claim) => ({ claim, financials: claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary) }))
      .filter(({ financials }) => financials.patientBalance.gt(ZERO));
    if (!items.length) throw new BadRequestException("This patient doesn't owe anything right now.");

    const now = new Date();
    const statement = await this.prisma.$transaction(async (tx) => {
      const organization = await tx.organization.update({
        where: { id: user.organizationId },
        data: { statementSequence: { increment: 1 } },
        select: { statementSequence: true, claimPrefix: true },
      });
      const created = await tx.patientStatement.create({
        data: {
          organizationId: user.organizationId,
          patientId: patient.id,
          statementNumber: `${organization.claimPrefix}-S${String(organization.statementSequence).padStart(6, "0")}`,
          statementDate: now,
          dueDate: addDays(now, STATEMENT_DUE_DAYS),
          amountDue: sum(items.map(({ financials }) => financials.patientBalance)),
          items: items.map(({ claim, financials }) => ({
            claimId: claim.id,
            claimNumber: claim.claimNumber,
            serviceDate: claim.serviceDate.toISOString(),
            provider: claim.provider.fullName,
            payerName: claim.payerName,
            billed: amount(financials.billed),
            insurancePaid: amount(financials.payerPaid),
            adjustments: amount(financials.adjustments),
            patientResponsibility: amount(financials.patientResponsibility),
            patientPaid: amount(financials.patientPaid),
            balance: amount(financials.patientBalance),
          })),
          createdById: user.id,
        },
      });
      await recordAudit(tx, user, "STATEMENT_ISSUED", "PatientStatement", created.id, { details: { claims: items.length }, ipAddress });
      return created;
    });

    if (patient.userId) {
      await this.notifications.notifyUser(user.organizationId, patient.userId, {
        type: "STATEMENT_ISSUED",
        title: "New statement",
        body: `You have a new statement for ${moneyText(statement.amountDue, statement.currency)}, due ${statement.dueDate.toISOString().slice(0, 10)}.`,
        link: "/dashboard/patient/billing",
      });
    }
    return this.presentStatement(statement, patient);
  }

  /** Who a statement run would send to, with the reasons others are skipped. */
  async batchPreview(user: AuthenticatedUser, minBalance = 5, skipIfSentWithinDays = 25) {
    const rows = await this.balances(user);
    const cutoff = new Date(Date.now() - skipIfSentWithinDays * 86_400_000);
    const eligible: typeof rows = [];
    let belowMinimum = 0;
    let sentRecently = 0;
    for (const row of rows) {
      const balance = Number(row.balance);
      if (balance <= 0) continue;
      if (balance < minBalance) belowMinimum += 1;
      else if (row.lastStatementDate && row.lastStatementDate > cutoff) sentRecently += 1;
      else eligible.push(row);
    }
    return {
      minBalance,
      skipIfSentWithinDays,
      eligible,
      total: amount(sum(eligible.map((row) => money(row.balance)))),
      skipped: { belowMinimum, sentRecently },
    };
  }

  /** Statement run: issues a statement to every eligible patient. One failure doesn't stop the rest. */
  async issueBatch(user: AuthenticatedUser, minBalance = 5, skipIfSentWithinDays = 25, ipAddress?: string) {
    const preview = await this.batchPreview(user, minBalance, skipIfSentWithinDays);
    if (preview.eligible.length > 1000) throw new BadRequestException("More than 1,000 patients qualify. Raise the minimum balance and run it in parts.");
    const issued: Array<{ patientId: string; name: string; statementNumber: string; amountDue: string; portal: boolean }> = [];
    const failed: Array<{ patientId: string; name: string; reason: string }> = [];
    for (const row of preview.eligible) {
      const name = `${row.patient.firstName} ${row.patient.lastName}`;
      try {
        const statement = await this.issue(row.patient.id, user, ipAddress);
        issued.push({ patientId: row.patient.id, name, statementNumber: statement.statementNumber, amountDue: statement.amountDue, portal: row.patient.hasPortal });
      } catch (error) {
        failed.push({ patientId: row.patient.id, name, reason: error instanceof Error ? error.message : "Could not issue." });
      }
    }
    await recordAudit(this.prisma, user, "STATEMENT_RUN", "Organization", user.organizationId, {
      details: { issued: issued.length, failed: failed.length, minBalance, skipIfSentWithinDays },
      ipAddress,
    });
    return {
      issued,
      failed,
      total: amount(sum(issued.map((row) => money(row.amountDue)))),
      withoutPortal: issued.filter((row) => !row.portal).length,
      skipped: preview.skipped,
    };
  }

  async listStatements(user: AuthenticatedUser, patientId?: string, after?: string) {
    const statements = await this.prisma.patientStatement.findMany({
      where: { NOT: { id: after }, organizationId: user.organizationId, ...(patientId ? { patientId } : {}) },
      include: { patient: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: [{ statementDate: "desc" }, { id: "desc" }],
      ...(await pageAfter(this.prisma.patientStatement, user.organizationId, after)),
    });
    return statements.map((statement) => this.presentStatement(statement, statement.patient));
  }

  async getStatement(id: string, user: AuthenticatedUser) {
    const statement = await this.prisma.patientStatement.findFirst({
      where: { id, organizationId: user.organizationId },
      include: { patient: { select: { id: true, firstName: true, lastName: true, address: true, city: true, region: true, postalCode: true } } },
    });
    if (!statement) throw new NotFoundException("Statement not found.");
    return { ...this.presentStatement(statement, statement.patient), patient: statement.patient, practice: await this.practice(user.organizationId) };
  }

  async voidStatement(id: string, reason: string, user: AuthenticatedUser, ipAddress?: string) {
    const statement = await this.prisma.patientStatement.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!statement) throw new NotFoundException("Statement not found.");
    if (statement.status === StatementStatus.VOID) throw new BadRequestException("This statement is already void.");
    await this.prisma.patientStatement.update({ where: { id }, data: { status: StatementStatus.VOID, voidReason: reason.trim() } });
    await recordAudit(this.prisma, user, "STATEMENT_VOIDED", "PatientStatement", id, { ipAddress });
    return this.getStatement(id, user);
  }

  /** Claims where the patient has paid more than they owe. */
  async credits(user: AuthenticatedUser) {
    const claims = await this.prisma.claim.findMany({
      where: { organizationId: user.organizationId, allocations: { some: { payment: { source: "PATIENT" } } } },
      select: { ...balanceSelect, patient: { select: { id: true, firstName: true, lastName: true } } },
    });
    return claims
      .map((claim) => ({ claim, financials: claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary) }))
      .filter(({ financials }) => financials.patientBalance.lt(ZERO))
      .map(({ claim, financials }) => ({
        claimId: claim.id,
        claimNumber: claim.claimNumber,
        serviceDate: claim.serviceDate,
        patient: claim.patient,
        patientPaid: amount(financials.patientPaid),
        patientResponsibility: amount(financials.patientResponsibility),
        refunded: amount(financials.refunded),
        credit: amount(financials.patientBalance.negated()),
      }));
  }

  async listRefunds(user: AuthenticatedUser, after?: string) {
    const refunds = await this.prisma.refund.findMany({
      where: { NOT: { id: after }, organizationId: user.organizationId },
      include: {
        patient: { select: { id: true, firstName: true, lastName: true } },
        claim: { select: { id: true, claimNumber: true } },
        createdBy: { select: { firstName: true, lastName: true } },
      },
      orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
      ...(await pageAfter(this.prisma.refund, user.organizationId, after)),
    });
    return refunds.map((refund) => ({
      id: refund.id,
      amount: amount(money(refund.amount)),
      reason: refund.reason,
      method: refund.method,
      reference: refund.reference,
      status: refund.status,
      issuedAt: refund.issuedAt,
      voidReason: refund.voidReason,
      patient: refund.patient,
      claim: refund.claim,
      recordedBy: refund.createdBy ? [refund.createdBy.firstName, refund.createdBy.lastName].filter(Boolean).join(" ") : "Stripe",
      /** Reported by Stripe, so it can't be voided by hand. */
      fromStripe: Boolean(refund.paymentId),
    }));
  }

  async createRefund(dto: CreateRefundDto, user: AuthenticatedUser, ipAddress?: string) {
    const issuedAt = new Date(`${dto.issuedOn}T12:00:00Z`);
    if (issuedAt.getTime() > Date.now() + 86_400_000) throw new BadRequestException("The refund date can't be in the future.");
    const refund = await this.prisma.$transaction(
      async (tx) => {
        const claim = await tx.claim.findFirst({ where: { id: dto.claimId, organizationId: user.organizationId }, select: balanceSelect });
        if (!claim) throw new NotFoundException("Claim not found.");
        const credit = claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary).patientBalance.negated();
        const value = new Prisma.Decimal(dto.amount);
        if (credit.lte(ZERO)) throw new BadRequestException("The patient has no credit on this claim.");
        if (value.gt(credit)) throw new BadRequestException(`The patient's credit on this claim is ${amount(credit)}.`);
        const created = await tx.refund.create({
          data: {
            organizationId: user.organizationId,
            patientId: claim.patientId,
            claimId: claim.id,
            amount: value,
            reason: dto.reason.trim(),
            method: dto.method,
            reference: dto.reference?.trim() || null,
            issuedAt,
            createdById: user.id,
          },
        });
        await recordAudit(tx, user, "REFUND_ISSUED", "Refund", created.id, { details: { claimId: claim.id, method: dto.method }, ipAddress });
        return created;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return { id: refund.id, amount: amount(money(refund.amount)), status: refund.status };
  }

  async voidRefund(id: string, reason: string, user: AuthenticatedUser, ipAddress?: string) {
    const refund = await this.prisma.refund.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!refund) throw new NotFoundException("Refund not found.");
    if (refund.status === RefundStatus.VOID) throw new BadRequestException("This refund is already void.");
    if (refund.paymentId) throw new BadRequestException("Stripe returned this money to the card, so the refund can't be voided here.");
    await this.prisma.refund.update({ where: { id }, data: { status: RefundStatus.VOID, voidReason: reason.trim() } });
    await recordAudit(this.prisma, user, "REFUND_VOIDED", "Refund", id, { ipAddress });
    return { id, status: RefundStatus.VOID };
  }

  /* ---------- Patient portal ---------- */

  private async ownPatient(user: AuthenticatedUser) {
    if (user.role !== UserRole.PATIENT) throw new ForbiddenException("This view is for patients.");
    const patient = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true, firstName: true, lastName: true } });
    if (!patient) throw new NotFoundException("Your portal account isn't linked to a patient record yet. Contact the practice.");
    return patient;
  }

  /** The patient's own bills: balance, visits billed to insurance, statements, payments and refunds. */
  async myBilling(user: AuthenticatedUser) {
    const patient = await this.ownPatient(user);
    const [claims, statements, payments, refunds] = await Promise.all([
      this.patientClaims(user.organizationId, patient.id),
      this.prisma.patientStatement.findMany({ where: { organizationId: user.organizationId, patientId: patient.id, status: StatementStatus.ISSUED }, orderBy: { statementDate: "desc" } }),
      this.prisma.payment.findMany({
        where: { organizationId: user.organizationId, patientId: patient.id, source: "PATIENT", status: { in: ["POSTED", "RECONCILED"] } },
        select: { id: true, reference: true, paymentDate: true, method: true, amount: true, refundedUnapplied: true },
        orderBy: { paymentDate: "desc" },
      }),
      this.prisma.refund.findMany({
        where: { organizationId: user.organizationId, patientId: patient.id, status: RefundStatus.ISSUED },
        select: { id: true, amount: true, issuedAt: true, method: true },
        orderBy: { issuedAt: "desc" },
      }),
    ]);

    const visits = claims.map((claim) => {
      const financials = claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary);
      return {
        claimNumber: claim.claimNumber,
        serviceDate: claim.serviceDate,
        provider: claim.provider.fullName,
        insurance: claim.payerName,
        status: PATIENT_CLAIM_STATUS[claim.status] ?? "Closed",
        billed: amount(financials.billed),
        insurancePaid: amount(financials.payerPaid),
        adjustments: amount(financials.adjustments),
        yourShare: amount(financials.patientResponsibility),
        youPaid: amount(financials.patientPaid),
        youOwe: amount(financials.patientBalance),
      };
    });
    const balance = sum(claims.map((claim) => claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary).patientBalance));

    return {
      balance: amount(balance),
      onlinePayment: await this.onlinePayments.availability(user.organizationId, patient.id),
      practice: await this.practice(user.organizationId),
      visits,
      statements: statements.map((statement) => this.presentStatement(statement, patient)),
      payments: payments.map((payment) => ({ ...payment, amount: amount(money(payment.amount)), refundedUnapplied: amount(money(payment.refundedUnapplied)) })),
      refunds: refunds.map((refund) => ({ ...refund, amount: amount(money(refund.amount)) })),
    };
  }

  async myStatement(id: string, user: AuthenticatedUser) {
    const patient = await this.ownPatient(user);
    const statement = await this.prisma.patientStatement.findFirst({
      where: { id, organizationId: user.organizationId, patientId: patient.id, status: StatementStatus.ISSUED },
      include: { patient: { select: { id: true, firstName: true, lastName: true, address: true, city: true, region: true, postalCode: true } } },
    });
    if (!statement) throw new NotFoundException("Statement not found.");
    if (!statement.viewedAt) await this.prisma.patientStatement.update({ where: { id }, data: { viewedAt: new Date() } });
    return { ...this.presentStatement(statement, statement.patient), patient: statement.patient, practice: await this.practice(user.organizationId) };
  }

  /** Signed visit notes for the patient's own record (open notes). Drafts are never shown. */
  async myVisits(user: AuthenticatedUser) {
    const patient = await this.ownPatient(user);
    const encounters = await this.prisma.encounter.findMany({
      where: { organizationId: user.organizationId, patientId: patient.id, status: { in: [EncounterStatus.SIGNED, EncounterStatus.AMENDED] } },
      select: {
        id: true, serviceAt: true, status: true, chiefComplaint: true, clinicalNote: true, assessment: true, plan: true, signedAt: true,
        provider: { select: { fullName: true, specialty: true } },
        diagnoses: { orderBy: { sequence: "asc" }, select: { codeSystem: true, code: true, description: true } },
        followUps: { where: { status: { not: "CANCELLED" } }, select: { dueDate: true, reason: true, status: true } },
      },
      orderBy: { serviceAt: "desc" },
    });
    return encounters.map((encounter) => ({
      ...encounter,
      amended: encounter.status === EncounterStatus.AMENDED,
      diagnoses: encounter.diagnoses.map((diagnosis) => ({ code: displayCode(diagnosis.codeSystem, diagnosis.code), description: diagnosis.description })),
      followUps: encounter.followUps.map((followUp) => ({ ...followUp, dueDate: followUp.dueDate.toISOString().slice(0, 10) })),
    }));
  }

  /* ---------- Helpers ---------- */

  private patientClaims(organizationId: string, patientId: string): Promise<BalanceClaim[]> {
    return this.prisma.claim.findMany({
      where: { organizationId, patientId, status: { not: ClaimStatus.CLOSED } },
      select: balanceSelect,
      orderBy: { serviceDate: "desc" },
    });
  }

  private practice(organizationId: string) {
    return this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { name: true, phone: true, contactEmail: true, streetAddress: true, city: true, region: true, postalCode: true },
    });
  }

  private presentStatement(
    statement: { currency: string; pkrPerUsd: Prisma.Decimal | null; pkrRateAt: Date | null; id: string; statementNumber: string; statementDate: Date; dueDate: Date; amountDue: Prisma.Decimal; items: Prisma.JsonValue; status: StatementStatus; voidReason: string | null; viewedAt: Date | null; createdAt: Date },
    patient: { id: string; firstName: string; lastName: string },
  ) {
    return {
      // From the day it was issued, so a reprint never changes.
      currency: statement.currency,
      pkrPerUsd: statement.pkrPerUsd?.toString() ?? null,
      pkrRateAt: statement.pkrRateAt,
      id: statement.id,
      statementNumber: statement.statementNumber,
      statementDate: statement.statementDate,
      dueDate: statement.dueDate,
      amountDue: amount(money(statement.amountDue)),
      items: statement.items as Array<Record<string, string>>,
      status: statement.status,
      voidReason: statement.voidReason,
      viewedAt: statement.viewedAt,
      patient: { id: patient.id, firstName: patient.firstName, lastName: patient.lastName },
    };
  }
}
