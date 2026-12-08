// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Organization billing setup: the payers it bills and its standard charges.
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { isCptFormat, isHcpcsFormat, normalizeCode } from "../../clinical-care/encounters/code-format";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { amount } from "./billing-rules";
import { FeeDto, PayerDto, UpdateFeeDto, UpdatePayerDto } from "./dto/billing.dto";

/** Organization billing setup: the payers it bills and its standard charges. */
@Injectable()
export class BillingConfigService {
  constructor(private readonly prisma: PrismaService) {}

  /* ---------- Payers ---------- */

  async listPayers(user: AuthenticatedUser) {
    const payers = await this.prisma.payer.findMany({
      where: { organizationId: user.organizationId },
      orderBy: [{ active: "desc" }, { name: "asc" }],
      include: { _count: { select: { policies: true, claims: true } } },
    });
    return payers.map(({ _count, ...payer }) => ({ ...payer, policyCount: _count.policies, claimCount: _count.claims }));
  }

  async createPayer(dto: PayerDto, user: AuthenticatedUser, ipAddress?: string) {
    try {
      const payer = await this.prisma.payer.create({ data: { organizationId: user.organizationId, ...this.payerData(dto), name: dto.name.trim() } });
      // Link existing policies that name this payer, so claims pick it up.
      const linked = await this.prisma.insurancePolicy.updateMany({
        where: { organizationId: user.organizationId, payerId: null, payerName: { equals: payer.name, mode: "insensitive" } },
        data: { payerId: payer.id },
      });
      await recordAudit(this.prisma, user, "PAYER_CREATED", "Payer", payer.id, { details: { linkedPolicies: linked.count }, ipAddress });
      return payer;
    } catch (error) {
      throw this.uniqueError(error, "A payer with that name already exists.");
    }
  }

  async updatePayer(id: string, dto: UpdatePayerDto, user: AuthenticatedUser, ipAddress?: string) {
    await this.findPayer(id, user);
    try {
      const payer = await this.prisma.payer.update({
        where: { id },
        data: { ...this.payerData(dto), ...(dto.name ? { name: dto.name.trim() } : {}) },
      });
      await recordAudit(this.prisma, user, "PAYER_UPDATED", "Payer", id, { details: { fields: Object.keys(dto) }, ipAddress });
      return payer;
    } catch (error) {
      throw this.uniqueError(error, "A payer with that name already exists.");
    }
  }

  async findPayer(id: string, user: AuthenticatedUser) {
    const payer = await this.prisma.payer.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!payer) throw new NotFoundException("Payer not found.");
    return payer;
  }

  private payerData(dto: UpdatePayerDto) {
    const optional = (value: string | undefined) => (value === undefined ? undefined : value.trim() || null);
    return {
      type: dto.type,
      payerCode: optional(dto.payerCode?.toUpperCase()),
      phone: optional(dto.phone),
      claimsAddress: optional(dto.claimsAddress),
      timelyFilingDays: dto.timelyFilingDays,
      active: dto.active,
    };
  }

  /* ---------- Fee schedule ---------- */

  async listFees(user: AuthenticatedUser) {
    const fees = await this.prisma.feeScheduleItem.findMany({
      where: { organizationId: user.organizationId },
      orderBy: [{ active: "desc" }, { codeSystem: "asc" }, { code: "asc" }],
    });
    return fees.map((fee) => ({ ...fee, amount: amount(fee.amount) }));
  }

  async createFee(dto: FeeDto, user: AuthenticatedUser, ipAddress?: string) {
    const code = normalizeCode(dto.code);
    if (dto.codeSystem === "CPT" && !isCptFormat(code)) throw new BadRequestException(`"${dto.code}" isn't a CPT code.`);
    if (dto.codeSystem === "HCPCS" && !isHcpcsFormat(code)) throw new BadRequestException(`"${dto.code}" isn't an HCPCS Level II code.`);
    try {
      const fee = await this.prisma.feeScheduleItem.create({
        data: {
          organizationId: user.organizationId,
          codeSystem: dto.codeSystem,
          code,
          description: dto.description.trim(),
          amount: new Prisma.Decimal(dto.amount),
          active: dto.active ?? true,
        },
      });
      await recordAudit(this.prisma, user, "FEE_CREATED", "FeeScheduleItem", fee.id, { details: { codeSystem: fee.codeSystem, code: fee.code }, ipAddress });
      return { ...fee, amount: amount(fee.amount) };
    } catch (error) {
      throw this.uniqueError(error, `${dto.codeSystem} ${code} is already in the fee schedule.`);
    }
  }

  async updateFee(id: string, dto: UpdateFeeDto, user: AuthenticatedUser, ipAddress?: string) {
    const existing = await this.prisma.feeScheduleItem.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!existing) throw new NotFoundException("Fee not found.");
    const fee = await this.prisma.feeScheduleItem.update({
      where: { id },
      data: {
        description: dto.description?.trim(),
        amount: dto.amount === undefined ? undefined : new Prisma.Decimal(dto.amount),
        active: dto.active,
      },
    });
    await recordAudit(this.prisma, user, "FEE_UPDATED", "FeeScheduleItem", id, {
      details: { fields: Object.keys(dto), from: amount(existing.amount), to: amount(fee.amount) },
      ipAddress,
    });
    return { ...fee, amount: amount(fee.amount) };
  }

  private uniqueError(error: unknown, message: string) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return new ConflictException(message);
    return error;
  }
}
