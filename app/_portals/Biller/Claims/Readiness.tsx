// Biller portal › Claims
// Part of this tab: The claim readiness score: a badge for lists and a checklist card for the claim page.
import StatusBadge from "@/app/components/ui/StatusBadge";
import Card from "@/app/components/ui/Card";
import type { ClaimReadiness, ReadinessBand } from "@/app/lib/api-client";

export const READINESS_BAND: Record<ReadinessBand, { label: string; tone: "success" | "info" | "warning" | "danger" }> = {
  READY: { label: "Ready", tone: "success" },
  REVIEW: { label: "Review", tone: "info" },
  AT_RISK: { label: "At risk", tone: "warning" },
  NOT_READY: { label: "Not ready", tone: "danger" },
};

export function ReadinessBadge({ readiness }: { readiness: ClaimReadiness | null }) {
  if (!readiness) return <span className="text-xs text-ink-muted">Submitted</span>;
  const band = READINESS_BAND[readiness.band];
  return (
    <span className="inline-flex items-center gap-2" title={`Readiness ${readiness.score}/100: ${band.label}`}>
      <span className="w-7 text-right font-semibold tabular-nums text-ink">{readiness.score}</span>
      <StatusBadge tone={band.tone}>{band.label}</StatusBadge>
    </span>
  );
}

/** The score with every point lost explained. */
export function ReadinessCard({ readiness }: { readiness: ClaimReadiness | null }) {
  if (!readiness) return null;
  const band = READINESS_BAND[readiness.band];
  return (
    <Card title="Readiness" description="A checklist score for this claim before submission. It isn't a prediction of payment.">
      <div className="flex items-center gap-3">
        <span className="text-3xl font-bold tabular-nums text-ink">{readiness.score}</span>
        <span className="text-sm text-ink-muted">/ 100</span>
        <StatusBadge tone={band.tone}>{band.label}</StatusBadge>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-muted" aria-hidden="true">
        <div
          className={`h-full rounded-full ${readiness.band === "READY" ? "bg-emerald-500" : readiness.band === "REVIEW" ? "bg-brand-blue" : readiness.band === "AT_RISK" ? "bg-amber-500" : "bg-red-500"}`}
          style={{ width: `${readiness.score}%` }}
        />
      </div>
      <ul className="mt-4 space-y-2.5 text-sm">
        {readiness.factors.map((factor) => (
          <li key={factor.key} className="flex items-start gap-3">
            <span className={`mt-0.5 w-9 shrink-0 text-right font-semibold tabular-nums ${factor.impact < 0 ? "text-red-600" : "text-emerald-600"}`}>
              {factor.impact < 0 ? factor.impact : "✓"}
            </span>
            <span className="min-w-0">
              <span className="block font-medium text-ink">{factor.label}</span>
              <span className="block text-ink-muted">{factor.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
