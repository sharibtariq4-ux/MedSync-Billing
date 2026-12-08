// API › Revenue cycle › billing · helper · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: The claim readiness score: a checklist score before submission, not a prediction of payment.
import { Injectable } from "@nestjs/common";
import { ClaimStatus, EligibilityStatus, Prisma } from "@prisma/client";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { addDays, EDITABLE_CLAIM_STATUSES } from "./billing-rules";
import { ClaimIssue } from "./claim-scrubber";

/**
 * Claim readiness: a transparent checklist score for claims that haven't been
 * submitted. Every point lost has a stated reason. It is not a prediction of
 * payment; the payer decides that.
 */
export type ReadinessBand = "READY" | "REVIEW" | "AT_RISK" | "NOT_READY";
export type ReadinessFactor = { key: string; label: string; impact: number; detail: string };
export type Readiness = { score: number; band: ReadinessBand; factors: ReadinessFactor[] };

/** Eligibility older than this is treated as stale. */
const ELIGIBILITY_FRESH_DAYS = 30;
/** Payer history counts only with at least this many comparable submitted claims. */
export const MIN_HISTORY_CLAIMS = 10;
const HISTORY_MONTHS = 12;

/** Fields readiness needs; spread into claim selects. */
export const readinessSelect = {
  id: true,
  status: true,
  serviceDate: true,
  validationIssues: true,
  validatedAt: true,
  payerId: true,
  payer: { select: { name: true, timelyFilingDays: true } },
  insurancePolicy: {
    select: {
      eligibilityStatus: true,
      eligibilityChecks: { orderBy: { checkedAt: "desc" }, take: 1, select: { checkedAt: true } },
    },
  },
  lines: { select: { serviceCode: true } },
} satisfies Prisma.ClaimSelect;

export type ReadinessSource = Prisma.ClaimGetPayload<{ select: typeof readinessSelect }>;

type History = Map<string, { total: number; denied: number }>;

const BAD_ELIGIBILITY: EligibilityStatus[] = [EligibilityStatus.INACTIVE, EligibilityStatus.FAILED, EligibilityStatus.INFORMATION_REQUIRED];

function days(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / 86_400_000);
}

/** Pure scoring, so it can be tested and explained without the database. */
export function scoreReadiness(claim: ReadinessSource, history: History, now = new Date()): Readiness | null {
  if (!EDITABLE_CLAIM_STATUSES.includes(claim.status)) return null;
  const factors: ReadinessFactor[] = [];
  const add = (key: string, label: string, impact: number, detail: string) => factors.push({ key, label, impact, detail });

  const issues = (claim.validationIssues as ClaimIssue[] | null) ?? [];
  const errors = issues.filter((issue) => issue.level === "error");
  const warnings = issues.filter((issue) => issue.level === "warning");
  if (!claim.validatedAt) {
    add("checks", "Claim checks", -10, "The claim hasn't been checked yet.");
  } else if (errors.length) {
    add("checks", "Claim checks", -Math.min(100, errors.length * 25), `${errors.length} error${errors.length === 1 ? "" : "s"} must be fixed before approval.`);
  } else {
    add("checks", "Claim checks", 0, "No errors.");
  }
  if (warnings.length) add("warnings", "Warnings to review", -Math.min(15, warnings.length * 5), warnings.map((warning) => warning.message).join(" "));

  const policy = claim.insurancePolicy;
  if (policy) {
    const checkedAt = policy.eligibilityChecks[0]?.checkedAt ?? null;
    if (policy.eligibilityStatus === EligibilityStatus.VERIFIED_ACTIVE) {
      const age = checkedAt ? days(checkedAt, now) : null;
      if (age === null || age > ELIGIBILITY_FRESH_DAYS) {
        add("eligibility", "Insurance eligibility", -10, age === null ? "Marked active, but no check is on record." : `Last verified ${age} days ago; re-verify (older than ${ELIGIBILITY_FRESH_DAYS} days).`);
      } else {
        add("eligibility", "Insurance eligibility", 0, `Verified active ${age === 0 ? "today" : `${age} day${age === 1 ? "" : "s"} ago`}.`);
      }
    } else if (BAD_ELIGIBILITY.includes(policy.eligibilityStatus)) {
      add("eligibility", "Insurance eligibility", -30, `The last eligibility result was ${policy.eligibilityStatus.toLowerCase().replace(/_/g, " ")}.`);
    } else {
      add("eligibility", "Insurance eligibility", -15, "Eligibility hasn't been verified.");
    }
  }

  if (claim.payer) {
    const deadline = addDays(claim.serviceDate, claim.payer.timelyFilingDays);
    const left = days(now, deadline);
    if (left >= 0 && left <= 14) add("filing", "Filing deadline", -10, `${left} day${left === 1 ? "" : "s"} left to file with ${claim.payer.name}.`);
    else if (left > 14 && left <= 30) add("filing", "Filing deadline", -5, `${left} days left to file with ${claim.payer.name}.`);
    else if (left > 30) add("filing", "Filing deadline", 0, `${left} days left to file.`);
    // A passed deadline is already a claim-check error.
  }

  if (claim.payerId) {
    let worst: { code: string; total: number; denied: number } | null = null;
    for (const code of new Set(claim.lines.map((line) => line.serviceCode))) {
      const stats = history.get(`${claim.payerId}|${code}`);
      if (!stats || stats.total < MIN_HISTORY_CLAIMS) continue;
      if (!worst || stats.denied / stats.total > worst.denied / worst.total) worst = { code, ...stats };
    }
    if (worst) {
      const rate = Math.round((worst.denied / worst.total) * 100);
      const detail = `${claim.payer?.name ?? "This payer"} denied ${worst.denied} of ${worst.total} claims with ${worst.code} in the last ${HISTORY_MONTHS} months (${rate}%).`;
      add("history", "Payer history", rate >= 40 ? -20 : rate >= 20 ? -10 : 0, detail);
    }
  }

  const score = Math.max(0, 100 + factors.reduce((total, factor) => total + factor.impact, 0));
  const band: ReadinessBand = errors.length ? "NOT_READY" : score >= 90 ? "READY" : score >= 70 ? "REVIEW" : "AT_RISK";
  return { score: errors.length ? Math.min(score, 49) : score, band, factors };
}

@Injectable()
export class ClaimReadinessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Denial history by payer and service code over the last 12 months of submitted claims. */
  async history(organizationId: string, payerIds: string[]): Promise<History> {
    const history: History = new Map();
    if (!payerIds.length) return history;
    const since = new Date();
    since.setMonth(since.getMonth() - HISTORY_MONTHS);
    const claims = await this.prisma.claim.findMany({
      where: { organizationId, payerId: { in: payerIds }, submittedAt: { gte: since }, status: { not: ClaimStatus.CLOSED } },
      select: { payerId: true, lines: { select: { serviceCode: true } }, _count: { select: { denials: true } } },
    });
    for (const claim of claims) {
      for (const code of new Set(claim.lines.map((line) => line.serviceCode))) {
        const key = `${claim.payerId}|${code}`;
        const stats = history.get(key) ?? { total: 0, denied: 0 };
        stats.total += 1;
        if (claim._count.denials > 0) stats.denied += 1;
        history.set(key, stats);
      }
    }
    return history;
  }

  async forClaims(organizationId: string, claims: ReadinessSource[]): Promise<Map<string, Readiness | null>> {
    const open = claims.filter((claim) => EDITABLE_CLAIM_STATUSES.includes(claim.status));
    const history = await this.history(organizationId, [...new Set(open.map((claim) => claim.payerId).filter((id): id is string => Boolean(id)))]);
    const now = new Date();
    return new Map(claims.map((claim) => [claim.id, scoreReadiness(claim, history, now)]));
  }
}
