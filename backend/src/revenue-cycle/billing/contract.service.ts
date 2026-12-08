// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Payer contracts: the expected allowed amount per service, used to spot underpayments.
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { ClaimStatus, Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { amount, money, sum, ZERO } from "./billing-rules";
import { claimFinancials } from "./claim-scrubber";

type Db = PrismaService | Prisma.TransactionClient;
type Line = { serviceCodeSystem: string; serviceCode: string; units: Prisma.Decimal | number };

/**
 * What the payer's contract says it should allow for these lines. `complete` is false
 * when a code has no contracted rate, so the total can't be trusted for comparison.
 */
export async function expectedAllowed(db: Db, organizationId: string, payerId: string | null, lines: Line[]) {
  if (!payerId || !lines.length) return { expected: null as Prisma.Decimal | null, missing: [] as string[] };
  const rates = await db.payerContractRate.findMany({
    where: { organizationId, payerId, OR: lines.map((line) => ({ codeSystem: line.serviceCodeSystem, code: line.serviceCode })) },
    select: { codeSystem: true, code: true, allowedAmount: true },
  });
  const rate = new Map(rates.map((row) => [`${row.codeSystem}:${row.code}`, money(row.allowedAmount)]));
  const missing = lines.filter((line) => !rate.has(`${line.serviceCodeSystem}:${line.serviceCode}`)).map((line) => line.serviceCode);
  if (missing.length) return { expected: null, missing };
  return { expected: sum(lines.map((line) => rate.get(`${line.serviceCodeSystem}:${line.serviceCode}`)!.times(line.units))), missing };
}

/** Tolerance for rounding differences before a claim counts as underpaid. */
const TOLERANCE = new Prisma.Decimal("0.50");

@Injectable()
export class ContractService {
  constructor(private readonly prisma: PrismaService) {}

  async listRates(user: AuthenticatedUser, payerId?: string) {
    const rates = await this.prisma.payerContractRate.findMany({
      where: { organizationId: user.organizationId, ...(payerId ? { payerId } : {}) },
      orderBy: [{ payerId: "asc" }, { codeSystem: "asc" }, { code: "asc" }],
    });
    return rates.map((rate) => ({ ...rate, allowedAmount: amount(money(rate.allowedAmount)) }));
  }

  /** Saves the payer's allowed amounts (adds new codes, updates existing ones). */
  async saveRates(payerId: string, rates: Array<{ codeSystem: string; code: string; allowedAmount: number }>, user: AuthenticatedUser, ipAddress?: string) {
    const payer = await this.prisma.payer.findFirst({ where: { id: payerId, organizationId: user.organizationId }, select: { id: true } });
    if (!payer) throw new NotFoundException("Payer not found.");
    for (const rate of rates) {
      if (!["CPT", "HCPCS"].includes(rate.codeSystem)) throw new BadRequestException("Codes are CPT or HCPCS.");
      if (!/^[A-Z0-9]{5}$/i.test(rate.code.trim())) throw new BadRequestException(`"${rate.code}" isn't a 5-character CPT or HCPCS code.`);
      if (!(rate.allowedAmount >= 0)) throw new BadRequestException("Allowed amounts can't be negative.");
    }
    await this.prisma.$transaction(async (tx) => {
      for (const rate of rates) {
        await tx.payerContractRate.upsert({
          where: { organizationId_payerId_codeSystem_code: { organizationId: user.organizationId, payerId, codeSystem: rate.codeSystem, code: rate.code.trim().toUpperCase() } },
          create: { organizationId: user.organizationId, payerId, codeSystem: rate.codeSystem, code: rate.code.trim().toUpperCase(), allowedAmount: new Prisma.Decimal(rate.allowedAmount) },
          update: { allowedAmount: new Prisma.Decimal(rate.allowedAmount) },
        });
      }
      await recordAudit(tx, user, "CONTRACT_RATES_SAVED", "Payer", payerId, { details: { rates: rates.length }, ipAddress });
    });
    return this.listRates(user, payerId);
  }

  /** Starts a payer's contract from the fee schedule at a percentage (e.g. 80% of charges). */
  async seedFromFeeSchedule(payerId: string, percent: number, user: AuthenticatedUser, ipAddress?: string) {
    if (!(percent > 0 && percent <= 200)) throw new BadRequestException("Use a percentage between 1 and 200.");
    const fees = await this.prisma.feeScheduleItem.findMany({ where: { organizationId: user.organizationId, active: true }, select: { codeSystem: true, code: true, amount: true } });
    if (!fees.length) throw new BadRequestException("The fee schedule is empty.");
    return this.saveRates(
      payerId,
      fees.map((fee) => ({ codeSystem: fee.codeSystem, code: fee.code, allowedAmount: Number(money(fee.amount).times(percent).dividedBy(100).toDecimalPlaces(2)) })),
      user,
      ipAddress,
    );
  }

  async deleteRate(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const rate = await this.prisma.payerContractRate.findFirst({ where: { id, organizationId: user.organizationId }, select: { id: true, payerId: true } });
    if (!rate) throw new NotFoundException("Rate not found.");
    await this.prisma.$transaction(async (tx) => {
      await tx.payerContractRate.delete({ where: { id } });
      await recordAudit(tx, user, "CONTRACT_RATE_DELETED", "Payer", rate.payerId, { ipAddress });
    });
    return { deleted: true };
  }

  /**
   * Claims the payer allowed less for than its contract: allowed (paid + patient
   * responsibility) below the contracted amount for the billed services.
   */
  async underpayments(user: AuthenticatedUser) {
    const claims = await this.prisma.claim.findMany({
      where: {
        organizationId: user.organizationId,
        payerSequence: "PRIMARY",
        status: { in: [ClaimStatus.PAID, ClaimStatus.PARTIALLY_PAID, ClaimStatus.CLOSED] },
        allocations: { some: { payment: { source: "PAYER", status: { in: ["POSTED", "RECONCILED"] } } } },
      },
      select: {
        id: true, claimNumber: true, status: true, serviceDate: true, payerId: true, payerName: true, billedAmount: true, transferredToSecondary: true,
        patient: { select: { firstName: true, lastName: true } },
        lines: { select: { serviceCodeSystem: true, serviceCode: true, units: true } },
        allocations: { select: { amount: true, adjustment: true, patientResponsibility: true, payment: { select: { source: true, status: true } } } },
        refunds: { select: { amount: true, status: true } },
      },
      orderBy: { serviceDate: "desc" },
    });
    const rows = [];
    let total = ZERO;
    for (const claim of claims) {
      const { expected } = await expectedAllowed(this.prisma, user.organizationId, claim.payerId, claim.lines);
      if (!expected) continue;
      const financials = claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary);
      const allowed = financials.payerPaid.plus(financials.patientResponsibility);
      const variance = expected.minus(allowed);
      if (variance.lte(TOLERANCE)) continue;
      total = total.plus(variance);
      rows.push({
        id: claim.id,
        claimNumber: claim.claimNumber,
        status: claim.status,
        serviceDate: claim.serviceDate,
        payerName: claim.payerName,
        patient: `${claim.patient.firstName} ${claim.patient.lastName}`,
        codes: claim.lines.map((line) => line.serviceCode),
        expected: amount(expected),
        allowed: amount(allowed),
        paid: amount(financials.payerPaid),
        variance: amount(variance),
      });
    }
    const ratesCount = await this.prisma.payerContractRate.count({ where: { organizationId: user.organizationId } });
    return { claims: rows, totalVariance: amount(total), ratesConfigured: ratesCount > 0 };
  }
}
