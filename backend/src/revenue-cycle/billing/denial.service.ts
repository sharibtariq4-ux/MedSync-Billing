// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Denials recorded from payer responses, worked through appeal to a resolution.
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { pageAfter } from "../../platform/common/paging";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { amount, money, RECOVERY_APPEAL_STATUSES, RESOLVED_APPEAL_STATUSES, type AppealStatus } from "./billing-rules";
import { CategoryResolver, DenialInsightsService } from "./denial-insights.service";
import { DENIAL_CATEGORY_LABELS } from "./denial-reasons";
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly insights: DenialInsightsService,
  ) {}

  async list(query: ListDenialsDto, user: AuthenticatedUser) {
    const state = query.state ?? "open";
    const orderBy: Prisma.DenialOrderByWithRelationInput[] = state === "open"
      ? [{ appealDueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }]
      : [{ createdAt: "desc" }, { id: "desc" }];
    const denials = await this.prisma.denial.findMany({
      where: {
        NOT: { id: query.after },
        organizationId: user.organizationId,
        ...(state === "open" ? { resolvedAt: null } : state === "resolved" ? { resolvedAt: { not: null } } : {}),
      },
      include: denialInclude,
      // Every open denial, soonest appeal first. Finished ones are a history, newest first.
      orderBy,
      ...(state === "open" ? {} : await pageAfter(this.prisma.denial, user.organizationId, query.after)),
    });

    // Reasons across open denials, for spotting patterns.
    const open = await this.prisma.denial.groupBy({
      by: ["reasonCode"],
      where: { organizationId: user.organizationId, resolvedAt: null },
      _count: { _all: true },
      _sum: { deniedAmount: true },
    });

    const resolve = await this.insights.resolver(user.organizationId);
    return {
      denials: denials.map((denial) => this.present(denial, resolve)),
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
    const finalStatus = (appealStatus ?? denial.appealStatus) as AppealStatus;
    if (dto.recoveredAmount !== undefined) {
      if (!RECOVERY_APPEAL_STATUSES.includes(finalStatus)) throw new BadRequestException("Record a recovered amount only for a won or partly won appeal.");
      if (denial.deniedAmount && money(dto.recoveredAmount).gt(money(denial.deniedAmount))) throw new BadRequestException("The recovered amount can't be more than the denied amount.");
    }
    const resolving = appealStatus ? RESOLVED_APPEAL_STATUSES.includes(appealStatus) : undefined;
    const updated = await this.prisma.denial.update({
      where: { id: denial.id },
      data: {
        assignedToId,
        appealStatus,
        appealDueAt: dto.appealDueOn === undefined ? undefined : dto.appealDueOn ? new Date(`${dto.appealDueOn}T00:00:00Z`) : null,
        notes: dto.notes === undefined ? undefined : dto.notes.trim() || null,
        categoryOverride: dto.category === undefined ? undefined : dto.category || null,
        recoveredAmount:
          dto.recoveredAmount !== undefined
            ? new Prisma.Decimal(dto.recoveredAmount)
            : appealStatus && !RECOVERY_APPEAL_STATUSES.includes(appealStatus)
              ? null
              : undefined,
        ...(appealStatus === "SUBMITTED" && !denial.appealSubmittedAt ? { appealSubmittedAt: new Date() } : {}),
        ...(resolving === true ? { resolvedAt: denial.resolvedAt ?? new Date() } : resolving === false ? { resolvedAt: null } : {}),
      },
      include: denialInclude,
    });
    await recordAudit(this.prisma, user, "DENIAL_UPDATED", "Denial", denial.id, {
      details: { fields: Object.keys(dto), appealStatus: updated.appealStatus },
      ipAddress,
    });
    return this.present(updated, await this.insights.resolver(user.organizationId));
  }

  private present(denial: Prisma.DenialGetPayload<{ include: typeof denialInclude }>, resolve: CategoryResolver) {
    const category = resolve(denial.reasonCode, denial.categoryOverride);
    return {
      category: category.category,
      categoryLabel: DENIAL_CATEGORY_LABELS[category.category],
      /** MANUAL (set by hand), ORGANIZATION or BUILT_IN (from the reason code), or UNMAPPED. */
      categorySource: category.source,
      reasonLabel: category.label,
      recoveredAmount: denial.recoveredAmount ? amount(money(denial.recoveredAmount)) : null,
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
