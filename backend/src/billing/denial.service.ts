import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../auth/auth.types";
import { recordAudit } from "../common/audit";
import { PrismaService } from "../prisma/prisma.service";
import { amount, money, RESOLVED_APPEAL_STATUSES, type AppealStatus } from "./billing-rules";
import { ListDenialsDto, UpdateDenialDto } from "./dto/billing.dto";

const denialInclude = {
  claim: {
    select: {
      id: true, claimNumber: true, status: true, payerName: true, serviceDate: true, billedAmount: true,
      patient: { select: { id: true, firstName: true, lastName: true } },
    },
  },
  assignedTo: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.DenialInclude;

/** Denials recorded from payer responses, worked through appeal to a resolution. */
@Injectable()
export class DenialService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ListDenialsDto, user: AuthenticatedUser) {
    const state = query.state ?? "open";
    const denials = await this.prisma.denial.findMany({
      where: {
        organizationId: user.organizationId,
        ...(state === "open" ? { resolvedAt: null } : state === "resolved" ? { resolvedAt: { not: null } } : {}),
      },
      include: denialInclude,
      orderBy: [{ appealDueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      take: 300,
    });

    // Reasons across open denials, for spotting patterns.
    const open = await this.prisma.denial.groupBy({
      by: ["reasonCode"],
      where: { organizationId: user.organizationId, resolvedAt: null },
      _count: { _all: true },
      _sum: { deniedAmount: true },
    });

    return {
      denials: denials.map((denial) => this.present(denial)),
      byReason: open
        .map((group) => ({ reasonCode: group.reasonCode, count: group._count._all, amount: amount(money(group._sum.deniedAmount)) }))
        .sort((a, b) => b.count - a.count),
    };
  }

  /** Billing staff a denial can be assigned to. */
  assignees(user: AuthenticatedUser) {
    return this.prisma.user.findMany({
      where: { organizationId: user.organizationId, role: { in: [UserRole.BILLING_SPECIALIST, UserRole.ADMIN] }, status: UserStatus.ACTIVE },
      select: { id: true, firstName: true, lastName: true, role: true },
      orderBy: [{ role: "desc" }, { lastName: "asc" }],
    });
  }

  async update(id: string, dto: UpdateDenialDto, user: AuthenticatedUser, ipAddress?: string) {
    const denial = await this.prisma.denial.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!denial) throw new NotFoundException("Denial not found.");

    let assignedToId: string | null | undefined;
    if (dto.assignedToId !== undefined) {
      if (dto.assignedToId === "") {
        assignedToId = null;
      } else {
        const assignee = await this.prisma.user.findFirst({
          where: { id: dto.assignedToId, organizationId: user.organizationId, status: UserStatus.ACTIVE, role: { in: [UserRole.BILLING_SPECIALIST, UserRole.ADMIN] } },
          select: { id: true },
        });
        if (!assignee) throw new BadRequestException("Denials can be assigned to active billing staff or administrators.");
        assignedToId = assignee.id;
      }
    }

    const appealStatus = dto.appealStatus as AppealStatus | undefined;
    const resolving = appealStatus ? RESOLVED_APPEAL_STATUSES.includes(appealStatus) : undefined;
    const updated = await this.prisma.denial.update({
      where: { id: denial.id },
      data: {
        assignedToId,
        appealStatus,
        appealDueAt: dto.appealDueOn === undefined ? undefined : dto.appealDueOn ? new Date(`${dto.appealDueOn}T00:00:00Z`) : null,
        notes: dto.notes === undefined ? undefined : dto.notes.trim() || null,
        ...(appealStatus === "SUBMITTED" && !denial.appealSubmittedAt ? { appealSubmittedAt: new Date() } : {}),
        ...(resolving === true ? { resolvedAt: denial.resolvedAt ?? new Date() } : resolving === false ? { resolvedAt: null } : {}),
      },
      include: denialInclude,
    });
    await recordAudit(this.prisma, user, "DENIAL_UPDATED", "Denial", denial.id, {
      details: { fields: Object.keys(dto), appealStatus: updated.appealStatus },
      ipAddress,
    });
    return this.present(updated);
  }

  private present(denial: Prisma.DenialGetPayload<{ include: typeof denialInclude }>) {
    return {
      id: denial.id,
      reasonCode: denial.reasonCode,
      groupCode: denial.groupCode,
      payerReason: denial.payerReason,
      deniedAmount: denial.deniedAmount ? amount(money(denial.deniedAmount)) : null,
      appealStatus: denial.appealStatus,
      appealDueAt: denial.appealDueAt,
      appealSubmittedAt: denial.appealSubmittedAt,
      resolvedAt: denial.resolvedAt,
      notes: denial.notes,
      createdAt: denial.createdAt,
      assignedTo: denial.assignedTo ? { id: denial.assignedTo.id, name: [denial.assignedTo.firstName, denial.assignedTo.lastName].filter(Boolean).join(" ") } : null,
      claim: { ...denial.claim, billedAmount: amount(money(denial.claim.billedAmount)) },
    };
  }
}
