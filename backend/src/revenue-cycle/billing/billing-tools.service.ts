// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Billing tools: custom claim rules, the patient ledger, superbills and visit receipts.
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { ClaimStatus, Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { amount, money, ZERO } from "./billing-rules";
import { CLAIM_RULE_TYPES, ClaimRuleType } from "./claim-rules";
import { claimFinancials } from "./claim-scrubber";

export type ClaimRuleInput = {
  name?: string;
  ruleType?: string;
  payerId?: string | null;
  serviceCode?: string | null;
  value?: string | null;
  severity?: string;
  message?: string | null;
  active?: boolean;
};

type LedgerEntry = {
  date: Date;
  type: "CHARGE" | "INSURANCE_PAYMENT" | "ADJUSTMENT" | "PATIENT_PAYMENT" | "REFUND" | "WRITE_OFF";
  description: string;
  claimId: string;
  claimNumber: string;
  reference: string | null;
  amount: Prisma.Decimal;
};

const COUNTED = ["POSTED", "RECONCILED"];

@Injectable()
export class BillingToolsService {
  constructor(private readonly prisma: PrismaService) {}

  /* ---------- Custom claim rules ---------- */

  ruleTypes() {
    return Object.entries(CLAIM_RULE_TYPES).map(([type, description]) => ({ type, description }));
  }

  async listRules(user: AuthenticatedUser) {
    const rules = await this.prisma.claimRule.findMany({ where: { organizationId: user.organizationId }, orderBy: [{ active: "desc" }, { createdAt: "asc" }] });
    const payers = await this.prisma.payer.findMany({ where: { organizationId: user.organizationId }, select: { id: true, name: true } });
    const payerName = new Map(payers.map((payer) => [payer.id, payer.name]));
    return rules.map((rule) => ({ ...rule, payerName: rule.payerId ? payerName.get(rule.payerId) ?? null : null }));
  }

  async createRule(input: ClaimRuleInput, user: AuthenticatedUser, ipAddress?: string) {
    const data = await this.checkRule(input, user, true);
    return this.prisma.$transaction(async (tx) => {
      const rule = await tx.claimRule.create({ data: { ...data, organizationId: user.organizationId, createdById: user.id } as Prisma.ClaimRuleUncheckedCreateInput });
      await recordAudit(tx, user, "CLAIM_RULE_CREATED", "ClaimRule", rule.id, { ipAddress });
      return rule;
    });
  }

  async updateRule(id: string, input: ClaimRuleInput, user: AuthenticatedUser, ipAddress?: string) {
    const existing = await this.prisma.claimRule.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!existing) throw new NotFoundException("Rule not found.");
    const data = await this.checkRule({ ...existing, ...input }, user, false);
    return this.prisma.$transaction(async (tx) => {
      const rule = await tx.claimRule.update({ where: { id }, data });
      await recordAudit(tx, user, "CLAIM_RULE_UPDATED", "ClaimRule", id, { ipAddress });
      return rule;
    });
  }

  async deleteRule(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const existing = await this.prisma.claimRule.findFirst({ where: { id, organizationId: user.organizationId }, select: { id: true } });
    if (!existing) throw new NotFoundException("Rule not found.");
    await this.prisma.$transaction(async (tx) => {
      await tx.claimRule.delete({ where: { id } });
      await recordAudit(tx, user, "CLAIM_RULE_DELETED", "ClaimRule", id, { ipAddress });
    });
    return { deleted: true };
  }

  private async checkRule(input: ClaimRuleInput, user: AuthenticatedUser, creating: boolean) {
    const name = input.name?.trim();
    if (!name || name.length < 3) throw new BadRequestException("Give the rule a name.");
    if (!input.ruleType || !(input.ruleType in CLAIM_RULE_TYPES)) throw new BadRequestException("Choose a rule type.");
    const type = input.ruleType as ClaimRuleType;
    const value = input.value?.trim() || null;
    const serviceCode = input.serviceCode?.trim().toUpperCase() || null;
    if (type !== "REQUIRE_PRIOR_AUTH" && !value) throw new BadRequestException("Enter the rule's value.");
    if ((type === "MAX_UNITS" || type === "MIN_CHARGE") && (!value || !Number.isFinite(Number(value)) || Number(value) < 0)) {
      throw new BadRequestException("The value must be a number.");
    }
    if (type !== "REQUIRE_PRIOR_AUTH" && !serviceCode) throw new BadRequestException("Enter the service code the rule applies to.");
    if (input.payerId) {
      const payer = await this.prisma.payer.findFirst({ where: { id: input.payerId, organizationId: user.organizationId }, select: { id: true } });
      if (!payer) throw new BadRequestException("Payer not found.");
    }
    return {
      name: name.slice(0, 120),
      ruleType: type,
      payerId: input.payerId || null,
      serviceCode,
      value,
      severity: input.severity === "warning" ? "warning" : "error",
      message: input.message?.trim().slice(0, 300) || null,
      active: input.active ?? (creating ? true : undefined),
    };
  }

  /* ---------- Patient ledger ---------- */

  /**
   * Every charge, payment, adjustment, refund and write-off on a patient's account in
   * date order, with a running balance. Secondary claims re-bill the same visit, so
   * their charges aren't added again; their payments and adjustments are.
   */
  async ledger(patientId: string, user: AuthenticatedUser) {
    const patient = await this.prisma.patient.findFirst({
      where: { id: patientId, organizationId: user.organizationId },
      select: { id: true, firstName: true, lastName: true, dateOfBirth: true },
    });
    if (!patient) throw new NotFoundException("Patient not found.");

    const claims = await this.prisma.claim.findMany({
      where: { organizationId: user.organizationId, patientId },
      select: {
        id: true, claimNumber: true, status: true, serviceDate: true, billedAmount: true, payerName: true, payerSequence: true,
        transferredToSecondary: true, primaryClaimId: true, updatedAt: true, closedReason: true,
        allocations: {
          select: {
            amount: true, adjustment: true, patientResponsibility: true, adjustmentGroup: true, adjustmentReason: true,
            payment: { select: { source: true, status: true, paymentDate: true, reference: true, payerName: true, method: true } },
          },
        },
        refunds: { select: { amount: true, status: true, issuedAt: true, reference: true, method: true } },
        lines: { select: { serviceCode: true } },
      },
      orderBy: { serviceDate: "asc" },
    });

    const entries: LedgerEntry[] = [];
    let insuranceBalance = ZERO;
    let patientBalance = ZERO;
    for (const claim of claims) {
      const financials = claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary);
      if (claim.payerSequence === "PRIMARY") {
        entries.push({
          date: claim.serviceDate,
          type: "CHARGE",
          description: `Services ${claim.lines.map((line) => line.serviceCode).join(", ")}`,
          claimId: claim.id,
          claimNumber: claim.claimNumber,
          reference: null,
          amount: money(claim.billedAmount),
        });
      }
      for (const allocation of claim.allocations.filter((row) => COUNTED.includes(row.payment.status))) {
        if (allocation.payment.source === "PAYER") {
          if (!money(allocation.amount).isZero()) {
            entries.push({
              date: allocation.payment.paymentDate, type: "INSURANCE_PAYMENT",
              description: `${allocation.payment.payerName} payment (${allocation.payment.method.toLowerCase()})`,
              claimId: claim.id, claimNumber: claim.claimNumber, reference: allocation.payment.reference, amount: money(allocation.amount).negated(),
            });
          }
          if (!money(allocation.adjustment).isZero()) {
            entries.push({
              date: allocation.payment.paymentDate, type: "ADJUSTMENT",
              description: `${allocation.payment.payerName} adjustment${allocation.adjustmentGroup ? ` ${allocation.adjustmentGroup}-${allocation.adjustmentReason ?? ""}` : ""}`,
              claimId: claim.id, claimNumber: claim.claimNumber, reference: allocation.payment.reference, amount: money(allocation.adjustment).negated(),
            });
          }
        } else if (allocation.payment.method === "WRITE_OFF") {
          entries.push({
            date: allocation.payment.paymentDate, type: "ADJUSTMENT",
            description: `Patient write-off (${allocation.payment.payerName.toLowerCase()})`,
            claimId: claim.id, claimNumber: claim.claimNumber, reference: allocation.payment.reference, amount: money(allocation.adjustment).negated(),
          });
        } else {
          entries.push({
            date: allocation.payment.paymentDate, type: "PATIENT_PAYMENT",
            description: `Patient payment (${allocation.payment.method.toLowerCase()})`,
            claimId: claim.id, claimNumber: claim.claimNumber, reference: allocation.payment.reference, amount: money(allocation.amount).negated(),
          });
        }
      }
      for (const refund of claim.refunds.filter((row) => row.status === "ISSUED")) {
        entries.push({
          date: refund.issuedAt, type: "REFUND", description: `Refund to patient (${refund.method.toLowerCase()})`,
          claimId: claim.id, claimNumber: claim.claimNumber, reference: refund.reference, amount: money(refund.amount),
        });
      }
      if (claim.status === ClaimStatus.CLOSED) {
        // A closed primary claim writes off what the payer still owed; a closed secondary returns it to the patient instead.
        if (claim.payerSequence === "PRIMARY" && financials.insuranceBalance.gt(ZERO)) {
          entries.push({
            date: claim.updatedAt, type: "WRITE_OFF", description: `Written off when the claim closed${claim.closedReason ? `: ${claim.closedReason}` : ""}`,
            claimId: claim.id, claimNumber: claim.claimNumber, reference: null, amount: financials.insuranceBalance.negated(),
          });
        }
      } else {
        insuranceBalance = insuranceBalance.plus(financials.insuranceBalance);
      }
      patientBalance = patientBalance.plus(financials.patientBalance);
    }

    entries.sort((a, b) => a.date.getTime() - b.date.getTime() || order(a.type) - order(b.type));
    let running = ZERO;
    const rows = entries.map((entry) => {
      running = running.plus(entry.amount);
      return { ...entry, amount: amount(entry.amount), balance: amount(running) };
    });
    return {
      patient,
      entries: rows,
      totals: {
        charges: amount(sumOf(entries, "CHARGE")),
        insurancePayments: amount(sumOf(entries, "INSURANCE_PAYMENT").negated()),
        adjustments: amount(sumOf(entries, "ADJUSTMENT").plus(sumOf(entries, "WRITE_OFF")).negated()),
        patientPayments: amount(sumOf(entries, "PATIENT_PAYMENT").negated()),
        refunds: amount(sumOf(entries, "REFUND")),
        accountBalance: amount(running),
        insuranceBalance: amount(insuranceBalance),
        patientBalance: amount(patientBalance),
      },
    };
  }

  /* ---------- Superbill ---------- */

  /** What a blank, printable superbill needs: practice header, active fees and providers. */
  async superbillTemplate(user: AuthenticatedUser) {
    const [practice, fees, providers] = await Promise.all([
      this.prisma.organization.findUniqueOrThrow({
        where: { id: user.organizationId },
        select: { name: true, streetAddress: true, city: true, region: true, postalCode: true, phone: true, billingNpi: true, taxId: true },
      }),
      this.prisma.feeScheduleItem.findMany({
        where: { organizationId: user.organizationId, active: true },
        select: { codeSystem: true, code: true, description: true, amount: true },
        orderBy: [{ codeSystem: "asc" }, { code: "asc" }],
      }),
      this.prisma.provider.findMany({ where: { organizationId: user.organizationId }, select: { fullName: true, npi: true }, orderBy: { fullName: "asc" } }),
    ]);
    return { practice, fees: fees.map((fee) => ({ ...fee, amount: amount(money(fee.amount)) })), providers };
  }

  /** A filled superbill for one visit: practice, provider, patient, coverage, diagnoses and fees. */
  async superbill(encounterId: string, user: AuthenticatedUser) {
    const encounter = await this.prisma.encounter.findFirst({
      where: { id: encounterId, organizationId: user.organizationId },
      include: {
        organization: { select: { name: true, streetAddress: true, city: true, region: true, postalCode: true, phone: true, billingNpi: true, taxId: true } },
        provider: { select: { fullName: true, npi: true, specialty: true, licenseNumber: true } },
        patient: {
          select: {
            id: true, firstName: true, lastName: true, dateOfBirth: true, sex: true, phone: true, address: true, city: true, region: true, postalCode: true,
            policies: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], select: { payerName: true, planName: true, memberId: true, groupNumber: true, isPrimary: true } },
          },
        },
        diagnoses: { orderBy: { sequence: "asc" }, select: { sequence: true, code: true, description: true } },
        procedures: { orderBy: { createdAt: "asc" } },
        appointment: { select: { visitType: true, location: true } },
      },
    });
    if (!encounter) throw new NotFoundException("Encounter not found.");
    const fees = await this.prisma.feeScheduleItem.findMany({ where: { organizationId: user.organizationId, active: true }, select: { codeSystem: true, code: true, amount: true } });
    const feeOf = new Map(fees.map((fee) => [`${fee.codeSystem}:${fee.code}`, money(fee.amount)]));
    const letter = new Map(encounter.diagnoses.map((diagnosis, index) => [diagnosis.sequence, String.fromCharCode(65 + index)]));
    let total = ZERO;
    const procedures = encounter.procedures.map((procedure) => {
      const fee = feeOf.get(`${procedure.codeSystem}:${procedure.code}`) ?? null;
      const lineTotal = fee ? fee.times(procedure.units) : ZERO;
      total = total.plus(lineTotal);
      return {
        codeSystem: procedure.codeSystem,
        code: procedure.code,
        description: procedure.description,
        modifiers: procedure.modifiers,
        units: Number(procedure.units),
        pointers: procedure.diagnosisPointers.map((pointer) => letter.get(pointer)).filter(Boolean),
        fee: fee ? amount(fee) : null,
        total: amount(lineTotal),
      };
    });
    return {
      encounterId: encounter.id,
      serviceDate: encounter.serviceAt,
      status: encounter.status,
      visitType: encounter.appointment?.visitType ?? null,
      location: encounter.appointment?.location ?? null,
      practice: encounter.organization,
      provider: encounter.provider,
      patient: encounter.patient,
      diagnoses: encounter.diagnoses.map((diagnosis, index) => ({ letter: String.fromCharCode(65 + index), code: diagnosis.code, description: diagnosis.description })),
      procedures,
      total: amount(total),
    };
  }

  /* ---------- Insurance-friendly receipts ---------- */

  /**
   * A receipt a patient can send to their insurer for reimbursement: the superbill
   * (provider NPI, tax ID, diagnoses, procedure codes and fees) plus what the
   * patient and insurance paid for the visit.
   */
  async receipt(encounterId: string, user: AuthenticatedUser) {
    const bill = await this.superbill(encounterId, user);
    const claims = await this.prisma.claim.findMany({
      where: { organizationId: user.organizationId, encounterId, status: { not: "CLOSED" } },
      select: {
        claimNumber: true, payerName: true, payerSequence: true, billedAmount: true,
        allocations: {
          where: { payment: { status: { in: ["POSTED", "RECONCILED"] } } },
          select: { amount: true, payment: { select: { source: true, method: true, paymentDate: true, reference: true } } },
        },
      },
    });
    const patientPayments = claims
      .flatMap((claim) => claim.allocations.filter((allocation) => allocation.payment.source === "PATIENT" && allocation.payment.method !== "WRITE_OFF" && money(allocation.amount).gt(0)))
      .map((allocation) => ({ date: allocation.payment.paymentDate, method: allocation.payment.method, reference: allocation.payment.reference, amount: amount(money(allocation.amount)) }))
      .sort((a, b) => a.date.getTime() - b.date.getTime());
    const insurancePaid = claims.flatMap((claim) => claim.allocations.filter((allocation) => allocation.payment.source === "PAYER")).reduce<Prisma.Decimal>((total, allocation) => total.plus(allocation.amount), ZERO);
    const patientPaid = patientPayments.reduce<Prisma.Decimal>((total, payment) => total.plus(payment.amount), ZERO);
    const primary = claims.find((claim) => claim.payerSequence === "PRIMARY");
    return {
      ...bill,
      charged: primary ? amount(money(primary.billedAmount)) : bill.total,
      insurancePaid: amount(insurancePaid),
      patientPaid: amount(patientPaid),
      patientPayments,
      claimNumbers: claims.map((claim) => claim.claimNumber),
    };
  }

  /** The signed-in patient's visits that have a receipt to download. */
  async myReceipts(user: AuthenticatedUser) {
    const patient = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("No patient record is linked to this account.");
    return this.receiptsFor(patient.id, user);
  }

  /** Signed visits with billed services, newest first, with what the patient paid. */
  async receiptsFor(patientId: string, user: AuthenticatedUser) {
    const patient = await this.prisma.patient.findFirst({ where: { id: patientId, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Patient not found.");
    const encounters = await this.prisma.encounter.findMany({
      where: { organizationId: user.organizationId, patientId: patient.id, status: { in: ["SIGNED", "AMENDED"] }, procedures: { some: {} } },
      orderBy: { serviceAt: "desc" },
      select: {
        id: true, serviceAt: true,
        provider: { select: { fullName: true } },
        claims: { where: { status: { not: "CLOSED" } }, select: { allocations: { where: { payment: { source: "PATIENT", status: { in: ["POSTED", "RECONCILED"] }, method: { not: "WRITE_OFF" } } }, select: { amount: true } } } },
      },
    });
    return encounters.map((encounter) => ({
      encounterId: encounter.id,
      serviceDate: encounter.serviceAt,
      provider: encounter.provider.fullName,
      youPaid: amount(encounter.claims.flatMap((claim) => claim.allocations).reduce<Prisma.Decimal>((total, allocation) => total.plus(allocation.amount), ZERO)),
    }));
  }

  async myReceipt(encounterId: string, user: AuthenticatedUser) {
    const patient = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
    const encounter = patient
      ? await this.prisma.encounter.findFirst({ where: { id: encounterId, organizationId: user.organizationId, patientId: patient.id, status: { in: ["SIGNED", "AMENDED"] } }, select: { id: true } })
      : null;
    if (!encounter) throw new NotFoundException("Receipt not found.");
    return this.receipt(encounter.id, user);
  }
}

function sumOf(entries: LedgerEntry[], type: LedgerEntry["type"]) {
  return entries.filter((entry) => entry.type === type).reduce<Prisma.Decimal>((total, entry) => total.plus(entry.amount), ZERO);
}

function order(type: LedgerEntry["type"]) {
  return ["CHARGE", "INSURANCE_PAYMENT", "ADJUSTMENT", "PATIENT_PAYMENT", "REFUND", "WRITE_OFF"].indexOf(type);
}
