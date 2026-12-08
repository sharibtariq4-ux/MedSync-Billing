// Biller portal › Dashboard
// Part of this tab: The billing work queue: every count comes from the organization's records.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Card from "@/app/components/ui/Card";
import StatusBadge from "@/app/components/ui/StatusBadge";
import {
  getChargeQueue,
  getCodingSummary,
  getReceivables,
  listDenials,
  listPayments,
  type BillingSummary,
  type ClaimStatus,
  type CodingSummary,
  type DenialList,
  type Receivables,
} from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { CLAIM_STATUS, formatDate, formatMoney } from "@/app/lib/labels";
import { todayIn } from "@/app/lib/zoned-time";
import { DashboardState, SeeAll, Stat, StatGrid, useDashboardSummary } from "@/app/_portals/Shared/components/dashboards/shared";

type WorkData = {
  coding: CodingSummary;
  charges: number;
  unposted: number;
  denials: DenialList;
  receivables: Receivables;
};

const sumStatuses = (counts: Record<string, number>, statuses: ClaimStatus[]) => statuses.reduce((total, status) => total + (counts[status] ?? 0), 0);

/** The billing work queue: every count comes from the organization's records. */
export default function BillingDashboard() {
  const { user } = useAuth();
  const today = todayIn(user.organization.timezone);
  const { summary, error, refresh } = useDashboardSummary<BillingSummary>();
  const [work, setWork] = useState<WorkData | null>(null);
  const [workError, setWorkError] = useState("");

  useEffect(() => {
    let cancelled = false;
    Promise.all([getCodingSummary(), getChargeQueue(), listPayments({ status: "RECEIVED" }), listDenials("open"), getReceivables()])
      .then(([coding, charges, unposted, denials, receivables]) => {
        if (!cancelled) setWork({ coding, charges: charges.length, unposted: unposted.length, denials, receivables });
      })
      .catch((loadError: unknown) => !cancelled && setWorkError(loadError instanceof Error ? loadError.message : "The work queue could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  if (!summary) return <DashboardState error={error} loading={!summary} onRetry={() => void refresh()} />;
  const claims = summary.claimsByStatus;
  const toFix = sumStatuses(claims, ["VALIDATION_FAILED", "REJECTED", "CORRECTED"]);
  const toApprove = sumStatuses(claims, ["READY_FOR_REVIEW"]);
  const toSubmit = sumStatuses(claims, ["APPROVED"]);
  const over90 = work
    ? work.receivables.insurance.buckets.filter((bucket) => bucket.key === "91-120" || bucket.key === "120+").reduce((total, bucket) => total + Number(bucket.amount), 0)
    : 0;
  const appealsDue = work?.denials.denials.filter((denial) => denial.appealDueAt && denial.appealDueAt.slice(0, 10) <= today) ?? [];

  const queue: Array<{ label: string; count: number | null; href: string; hint: string }> = [
    { label: "Ready for coding", count: work ? work.coding.counts.READY_FOR_CODING + work.coding.counts.IN_REVIEW : null, href: "/dashboard/coding", hint: "Signed encounters to code" },
    { label: "Waiting on clinicians", count: work?.coding.counts.QUERY_OPEN ?? null, href: "/dashboard/coding", hint: "Open coding questions" },
    { label: "Charges to enter", count: work?.charges ?? null, href: "/dashboard/billing/charges", hint: "Coded encounters without a claim" },
    { label: "Claims to fix", count: toFix, href: "/dashboard/billing/claims", hint: "Failed checks, rejections, corrections" },
    { label: "Claims to approve", count: toApprove, href: "/dashboard/billing/claims", hint: "Passed checks, awaiting review" },
    { label: "Approved, not submitted", count: toSubmit, href: "/dashboard/billing/claims", hint: "Submit, then record it" },
    { label: "Payments to post", count: work?.unposted ?? null, href: "/dashboard/billing/payments", hint: "Recorded but not applied" },
    { label: "Open denials", count: summary.openDenials, href: "/dashboard/billing/denials", hint: appealsDue.length ? `${appealsDue.length} appeal deadline${appealsDue.length === 1 ? "" : "s"} due` : "Being worked or not started" },
  ];

  return (
    <div className="space-y-6">
      <StatGrid>
        <Stat label="Insurance A/R" value={work ? formatMoney(work.receivables.insurance.total) : "…"} hint={work ? `${formatMoney(over90)} over 90 days` : "Loading"} href="/dashboard/billing/receivables" />
        <Stat label="Patient balances" value={work ? formatMoney(work.receivables.patient.total) : "…"} hint="After insurance" href="/dashboard/billing/receivables" />
        <Stat label="With payers" value={sumStatuses(claims, ["SUBMITTED", "ACKNOWLEDGED", "IN_ADJUDICATION", "PARTIALLY_PAID"])} hint="Submitted, not fully paid" href="/dashboard/billing/claims" />
        <Stat label="Patients without insurance" value={summary.patientsWithoutInsurance} hint="Active patients, no primary policy" href="/dashboard/patients" tone="attention" />
      </StatGrid>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="Work queue" className="xl:col-span-2" description="What needs doing, in workflow order.">
          {workError && <p className="mb-3 text-sm text-red-600">{workError}</p>}
          <ul className="grid gap-3 sm:grid-cols-2">
            {queue.map((item) => (
              <li key={item.label}>
                <Link href={item.href} className="flex items-center justify-between gap-3 rounded-xl border border-line p-4 transition hover:border-brand-blue/40 hover:bg-surface-muted">
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-ink">{item.label}</span>
                    <span className="block text-xs text-ink-muted">{item.hint}</span>
                  </span>
                  <span className={`text-2xl font-bold ${item.count ? "text-ink" : "text-ink-muted"}`}>{item.count ?? "…"}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <div className="space-y-6">
          <Card title="Claims by status" actions={<SeeAll href="/dashboard/billing/claims">Claims</SeeAll>}>
            {!Object.keys(claims).length ? (
              <p className="text-sm text-ink-muted">No claims yet. Create them from coded encounters in Charge Entry.</p>
            ) : (
              <ul className="space-y-2">
                {(Object.entries(claims) as Array<[ClaimStatus, number]>).filter(([, count]) => count > 0).map(([status, count]) => (
                  <li key={status} className="flex items-center justify-between text-sm">
                    <StatusBadge tone={CLAIM_STATUS[status].tone}>{CLAIM_STATUS[status].label}</StatusBadge>
                    <span className="font-semibold text-ink">{count}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Appeal deadlines" actions={<SeeAll href="/dashboard/billing/denials">Denials</SeeAll>}>
            {!work ? (
              <p className="text-sm text-ink-muted">Loading…</p>
            ) : !work.denials.denials.some((denial) => denial.appealDueAt) ? (
              <p className="text-sm text-ink-muted">No open denials with an appeal deadline.</p>
            ) : (
              <ul className="space-y-2.5">
                {work.denials.denials.filter((denial) => denial.appealDueAt).slice(0, 5).map((denial) => (
                  <li key={denial.id} className="flex items-center justify-between gap-3 text-sm">
                    <Link href={`/dashboard/billing/claims/${denial.claim.id}`} className="min-w-0 truncate font-mono font-semibold text-ink hover:text-brand-blue">{denial.claim.claimNumber}</Link>
                    <StatusBadge tone={denial.appealDueAt!.slice(0, 10) < today ? "danger" : "warning"}>{formatDate(denial.appealDueAt, { utc: true })}</StatusBadge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {work && !work.coding.codeSets.length && (
            <Card title="Code sets not loaded">
              <p className="text-sm text-ink-muted">ICD-10-CM and HCPCS validation needs the CMS code sets. An administrator runs the import once per release.</p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
