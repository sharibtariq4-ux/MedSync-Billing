// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Denial intelligence: categories for every denial, the organization's reason-code mapping, the denial analysis, and the patterns that warn on new claims.
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { DenialCategory, Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { amount, money, sum, ZERO } from "./billing-rules";
import { ClaimIssue } from "./claim-scrubber";
import { BUILT_IN_REASON_CODES, DENIAL_CATEGORY_LABELS, normalizeReasonCode } from "./denial-reasons";

export type ResolvedCategory = { category: DenialCategory; label: string | null; source: "MANUAL" | "ORGANIZATION" | "BUILT_IN" | "UNMAPPED" };
export type CategoryResolver = (reasonCode: string | null, override: DenialCategory | null) => ResolvedCategory;

/** Repeated denials of one service code by one payer, for one reason, before a warning is raised. */
const PATTERN_MIN_DENIALS = 3;
const PATTERN_MONTHS = 6;
const MAX_REPORT_DAYS = 731;

const rate = (part: number, whole: number) => (whole ? part / whole : null);

/**
 * Denial intelligence: categories for every denial, the organization's
 * reason-code mapping, the denial analysis, and the patterns that warn on new
 * claims. Figures come only from denials and payer responses recorded in MedSync.
 */
@Injectable()
export class DenialInsightsService {
  constructor(private readonly prisma: PrismaService) {}

  /* ---------- Categories ---------- */

  async resolver(organizationId: string): Promise<CategoryResolver> {
    const custom = await this.prisma.denialReasonCode.findMany({ where: { organizationId }, select: { code: true, category: true, label: true } });
    const byCode = new Map(custom.map((row) => [row.code, row]));
    return (reasonCode, override) => {
      const code = normalizeReasonCode(reasonCode);
      const mapped = code ? byCode.get(code) : undefined;
      const builtIn = code ? BUILT_IN_REASON_CODES[code] : undefined;
      const label = mapped?.label ?? builtIn?.label ?? null;
      if (override) return { category: override, label, source: "MANUAL" };
      if (mapped) return { category: mapped.category, label, source: "ORGANIZATION" };
      if (builtIn) return { category: builtIn.category, label, source: "BUILT_IN" };
      return { category: DenialCategory.OTHER, label: null, source: "UNMAPPED" };
    };
  }

  /** The built-in list merged with the organization's own entries. */
  async reasonCodes(user: AuthenticatedUser) {
    const custom = await this.prisma.denialReasonCode.findMany({ where: { organizationId: user.organizationId } });
    const byCode = new Map(custom.map((row) => [row.code, row]));
    const codes = new Set([...Object.keys(BUILT_IN_REASON_CODES), ...byCode.keys()]);
    return [...codes]
      .map((code) => {
        const own = byCode.get(code);
        const builtIn = BUILT_IN_REASON_CODES[code] ?? null;
        return {
          code,
          category: own?.category ?? builtIn!.category,
          label: own?.label ?? builtIn!.label,
          customized: Boolean(own),
          builtIn,
        };
      })
      .sort((a, b) => {
        const numeric = (code: string) => (/^\d+$/.test(code) ? Number(code) : Number.MAX_SAFE_INTEGER);
        return numeric(a.code) - numeric(b.code) || a.code.localeCompare(b.code);
      });
  }

  async setReasonCode(rawCode: string, input: { category: DenialCategory; label: string }, user: AuthenticatedUser, ipAddress?: string) {
    const code = normalizeReasonCode(rawCode);
    if (!code) throw new BadRequestException("Enter a reason code like 197, CO-197 or B7.");
    const label = input.label.trim();
    if (label.length < 3) throw new BadRequestException("Describe the reason in a few words.");
    await this.prisma.$transaction(async (tx) => {
      await tx.denialReasonCode.upsert({
        where: { organizationId_code: { organizationId: user.organizationId, code } },
        create: { organizationId: user.organizationId, code, category: input.category, label },
        update: { category: input.category, label },
      });
      await recordAudit(tx, user, "DENIAL_REASON_CODE_SAVED", "DenialReasonCode", code, { details: { category: input.category }, ipAddress });
    });
    return this.reasonCodes(user);
  }

  /** Removes the organization's entry, restoring the built-in default (if any). */
  async resetReasonCode(rawCode: string, user: AuthenticatedUser, ipAddress?: string) {
    const code = normalizeReasonCode(rawCode);
    const removed = code ? await this.prisma.denialReasonCode.deleteMany({ where: { organizationId: user.organizationId, code } }) : { count: 0 };
    if (!removed.count) throw new NotFoundException("This code has no custom entry.");
    await recordAudit(this.prisma, user, "DENIAL_REASON_CODE_RESET", "DenialReasonCode", code, { ipAddress });
    return this.reasonCodes(user);
  }

  /* ---------- Analysis ---------- */

  async insights(fromDate: string, toDate: string, user: AuthenticatedUser) {
    const from = new Date(`${fromDate}T00:00:00Z`);
    const to = new Date(`${toDate}T23:59:59.999Z`);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) throw new BadRequestException("Choose a valid period.");
    if ((to.getTime() - from.getTime()) / 86_400_000 > MAX_REPORT_DAYS) throw new BadRequestException("Choose a period of two years or less.");
    const organizationId = user.organizationId;
    const resolve = await this.resolver(organizationId);

    const [submitted, denials, open, resolved] = await Promise.all([
      this.prisma.claim.findMany({
        where: { organizationId, submittedAt: { gte: from, lte: to } },
        select: {
          submittedAt: true, payerName: true,
          provider: { select: { fullName: true } },
          lines: { select: { serviceCode: true } },
          _count: { select: { denials: true } },
        },
      }),
      this.prisma.denial.findMany({
        where: { organizationId, createdAt: { gte: from, lte: to } },
        select: { reasonCode: true, categoryOverride: true, deniedAmount: true },
      }),
      this.prisma.denial.findMany({ where: { organizationId, resolvedAt: null }, select: { deniedAmount: true, appealDueAt: true } }),
      this.prisma.denial.findMany({
        where: { organizationId, resolvedAt: { gte: from, lte: to } },
        select: { appealStatus: true, appealSubmittedAt: true, recoveredAmount: true, deniedAmount: true, createdAt: true, resolvedAt: true },
      }),
    ]);

    // Denial rate: share of claims submitted in the period that drew at least one denial.
    const group = <K extends string>(keyOf: (claim: (typeof submitted)[number]) => K[]) => {
      const groups = new Map<K, { submitted: number; denied: number }>();
      for (const claim of submitted) {
        for (const key of new Set(keyOf(claim))) {
          const entry = groups.get(key) ?? { submitted: 0, denied: 0 };
          entry.submitted += 1;
          if (claim._count.denials > 0) entry.denied += 1;
          groups.set(key, entry);
        }
      }
      return [...groups.entries()]
        .map(([key, entry]) => ({ key, ...entry, rate: rate(entry.denied, entry.submitted) }))
        .sort((a, b) => b.denied - a.denied || b.submitted - a.submitted)
        .slice(0, 15);
    };
    const deniedClaims = submitted.filter((claim) => claim._count.denials > 0).length;

    // Monthly trend by submission month.
    const months: Array<{ month: string; submitted: number; denied: number; rate: number | null }> = [];
    const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
    while (cursor <= to && months.length < 25) {
      const month = cursor.toISOString().slice(0, 7);
      const inMonth = submitted.filter((claim) => claim.submittedAt!.toISOString().slice(0, 7) === month);
      const denied = inMonth.filter((claim) => claim._count.denials > 0).length;
      months.push({ month, submitted: inMonth.length, denied, rate: rate(denied, inMonth.length) });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }

    // Denials recorded in the period, by category and by reason code.
    const categories = new Map<DenialCategory, { count: number; amount: Prisma.Decimal }>();
    const reasons = new Map<string, { code: string; label: string | null; category: DenialCategory; count: number; amount: Prisma.Decimal }>();
    for (const denial of denials) {
      const resolvedCategory = resolve(denial.reasonCode, denial.categoryOverride);
      const value = money(denial.deniedAmount);
      const categoryEntry = categories.get(resolvedCategory.category) ?? { count: 0, amount: ZERO };
      categories.set(resolvedCategory.category, { count: categoryEntry.count + 1, amount: categoryEntry.amount.plus(value) });
      const code = normalizeReasonCode(denial.reasonCode) ?? "No code";
      const reason = reasons.get(code) ?? { code, label: resolvedCategory.label, category: resolvedCategory.category, count: 0, amount: ZERO };
      reason.count += 1;
      reason.amount = reason.amount.plus(value);
      reasons.set(code, reason);
    }

    // Appeals resolved in the period.
    const appealed = resolved.filter((denial) => denial.appealSubmittedAt);
    const won = appealed.filter((denial) => denial.appealStatus === "WON").length;
    const partly = appealed.filter((denial) => denial.appealStatus === "PARTIALLY_WON").length;
    const lost = appealed.filter((denial) => denial.appealStatus === "LOST").length;
    const resolveDays = resolved.map((denial) => (denial.resolvedAt!.getTime() - denial.createdAt.getTime()) / 86_400_000);
    const today = Date.now();

    return {
      period: { from: fromDate, to: toDate },
      claims: { submitted: submitted.length, denied: deniedClaims, rate: rate(deniedClaims, submitted.length) },
      denials: { count: denials.length, amount: amount(sum(denials.map((denial) => money(denial.deniedAmount)))) },
      openAtRisk: {
        count: open.length,
        amount: amount(sum(open.map((denial) => money(denial.deniedAmount)))),
        appealsOverdue: open.filter((denial) => denial.appealDueAt && denial.appealDueAt.getTime() < today).length,
      },
      byCategory: [...categories.entries()]
        .map(([category, entry]) => ({ category, label: DENIAL_CATEGORY_LABELS[category], count: entry.count, amount: amount(entry.amount) }))
        .sort((a, b) => b.count - a.count),
      topReasons: [...reasons.values()]
        .sort((a, b) => b.count - a.count)
        .slice(0, 10)
        .map((reason) => ({ ...reason, categoryLabel: DENIAL_CATEGORY_LABELS[reason.category], amount: amount(reason.amount) })),
      byPayer: group((claim) => [claim.payerName]),
      byServiceCode: group((claim) => claim.lines.map((line) => line.serviceCode)),
      byProvider: group((claim) => [claim.provider.fullName]),
      trend: months,
      appeals: {
        decided: won + partly + lost,
        won,
        partlyWon: partly,
        lost,
        successRate: rate(won + partly, won + partly + lost),
        recovered: amount(sum(resolved.map((denial) => money(denial.recoveredAmount)))),
        writtenOff: amount(sum(resolved.filter((denial) => denial.appealStatus === "WRITTEN_OFF").map((denial) => money(denial.deniedAmount)))),
      },
      averageDaysToResolve: resolveDays.length ? Math.round((resolveDays.reduce((total, days) => total + days, 0) / resolveDays.length) * 10) / 10 : null,
    };
  }

  /* ---------- Prevention ---------- */

  /**
   * Warnings for a claim whose payer has repeatedly denied the same service code
   * for the same kind of reason in the last six months.
   */
  async patternWarnings(organizationId: string, claim: { id: string; payerId: string | null; payerName: string; codes: string[] }): Promise<ClaimIssue[]> {
    if (!claim.payerId || !claim.codes.length) return [];
    const since = new Date();
    since.setMonth(since.getMonth() - PATTERN_MONTHS);
    const [denials, resolve] = await Promise.all([
      this.prisma.denial.findMany({
        where: {
          organizationId,
          createdAt: { gte: since },
          claim: { payerId: claim.payerId, id: { not: claim.id }, lines: { some: { serviceCode: { in: claim.codes } } } },
        },
        select: { reasonCode: true, categoryOverride: true, claim: { select: { lines: { select: { serviceCode: true } } } } },
      }),
      this.resolver(organizationId),
    ]);
    const counts = new Map<string, number>();
    for (const denial of denials) {
      const { category } = resolve(denial.reasonCode, denial.categoryOverride);
      if (category === DenialCategory.OTHER) continue;
      for (const code of new Set(denial.claim.lines.map((line) => line.serviceCode).filter((code) => claim.codes.includes(code)))) {
        const key = `${code}|${category}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .filter(([, count]) => count >= PATTERN_MIN_DENIALS)
      .map(([key, count]) => {
        const [code, category] = key.split("|") as [string, DenialCategory];
        return {
          level: "warning" as const,
          field: "denialPattern",
          message: `${claim.payerName} denied ${code} ${count} times in the last ${PATTERN_MONTHS} months for ${DENIAL_CATEGORY_LABELS[category].toLowerCase()}. Check this before submitting.`,
        };
      });
  }
}
