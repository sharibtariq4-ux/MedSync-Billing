// Biller portal › Claims · route /dashboard/billing/claims
// Page: The "Claims" page. Every insurance claim, from preparation to payment.
"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Card from "@/app/components/ui/Card";
import EmptyState from "@/app/components/ui/EmptyState";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { inlineFieldClass } from "@/app/components/ui/TextField";
import { listClaims, type ClaimStatus, type ClaimSummary } from "@/app/lib/api-client";
import { CLAIM_STATUS, CLAIM_STATUS_GUIDE, formatDate, formatMoney } from "@/app/lib/labels";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import { ReadinessBadge } from "@/app/_portals/Biller/Claims/Readiness";

type View = "work" | "with-payer" | "problems" | "paid" | "closed" | "all";
// The claim's life in stages. Each tab shows one stage; "All" shows every claim.
const VIEWS: Array<{ key: View; label: string; status?: ClaimStatus[]; hint?: string }> = [
  { key: "work", label: "To prepare", status: ["DRAFT", "VALIDATION_FAILED", "READY_FOR_REVIEW", "APPROVED", "CORRECTED"], hint: "Our work: check, fix, approve and send." },
  { key: "with-payer", label: "With payer", status: ["SUBMITTED", "ACKNOWLEDGED", "IN_ADJUDICATION", "PARTIALLY_PAID"], hint: "Sent. Waiting for the payer." },
  { key: "problems", label: "Rejected & denied", status: ["REJECTED", "DENIED"], hint: "Refused by the payer. Correct, appeal or close." },
  { key: "paid", label: "Paid", status: ["PAID"], hint: "Paid in full by the payer." },
  { key: "closed", label: "Closed", status: ["CLOSED"], hint: "Finished. No more work." },
  { key: "all", label: "All" },
];

type Assignee = "all" | "me" | "none";
const ASSIGNEES: Array<{ key: Assignee; label: string }> = [
  { key: "all", label: "Everyone" },
  { key: "me", label: "Mine" },
  { key: "none", label: "Unassigned" },
];

type Sort = "updated" | "readiness";

export default function ClaimsPage() {
  const [view, setView] = useState<View>("work");
  const [assignee, setAssignee] = useState<Assignee>("all");
  const [sort, setSort] = useState<Sort>("readiness");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<ClaimSummary[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    listClaims({ status: VIEWS.find((item) => item.key === view)?.status, q: search || undefined, assignee: assignee === "all" ? undefined : assignee })
      .then((result) => !cancelled && setRows(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Claims could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [view, search, assignee]);

  const showReadiness = view === "work" || view === "all";
  // Lowest readiness first puts the claims that need the most work at the top; submitted claims sort last.
  const sorted = useMemo(() => {
    if (!rows || !showReadiness || sort !== "readiness") return rows;
    return [...rows].sort((a, b) => (a.readiness?.score ?? 101) - (b.readiness?.score ?? 101));
  }, [rows, showReadiness, sort]);

  return (
    <>
      <PageHeader
        eyebrow="Claims & Denials"
        title="Claims"
        description="Every insurance claim, from preparation to payment. Claims are created from coded encounters in Charge Entry."
        actions={<Link href="/dashboard/billing/charges" className="text-sm font-semibold text-brand-blue hover:text-teal">Charge Entry →</Link>}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}

      <Card
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Search claims"
              className={`${inlineFieldClass} w-56 py-2`}
              placeholder="Claim number or patient"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <SegmentedTabs label="Claim views" value={view} options={VIEWS} onChange={(next) => { setRows(null); setView(next); }} />
          </div>
        }
      >
        {VIEWS.find((item) => item.key === view)?.hint && (
          <p className="mb-3 text-sm text-ink-muted">{VIEWS.find((item) => item.key === view)?.hint}</p>
        )}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <SegmentedTabs label="Assigned to" value={assignee} options={ASSIGNEES} onChange={(next) => { setRows(null); setAssignee(next); }} />
          {showReadiness && (
            <label className="flex items-center gap-2 text-sm text-ink-muted">
              Sort by
              <select className={`${inlineFieldClass} py-1.5`} value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
                <option value="readiness">Readiness (lowest first)</option>
                <option value="updated">Recently updated</option>
              </select>
            </label>
          )}
        </div>
        {!sorted ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading claims" /></div>
        ) : !sorted.length ? (
          <EmptyState title="No claims here" description={view === "work" && assignee === "all" ? "Create claims from coded encounters in Charge Entry." : undefined} />
        ) : (
          <div className="-mx-5 overflow-x-auto sm:-mx-6">
            <table className="w-full min-w-225 text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-semibold sm:px-6">Claim</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Patient</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Payer</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Service</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Billed</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Payer owes</th>
                  {showReadiness && <th scope="col" className="px-3 py-2.5 font-semibold">Readiness</th>}
                  <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Assigned</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {sorted.map((row) => (
                  <tr key={row.id} className="hover:bg-surface-muted/60">
                    <td className="px-5 py-3 sm:px-6">
                      <Link href={`/dashboard/billing/claims/${row.id}`} className="font-mono font-semibold text-ink hover:text-brand-blue">{row.claimNumber}</Link>
                    </td>
                    <td className="px-3 py-3 text-ink">{row.patient.firstName} {row.patient.lastName}</td>
                    <td className="px-3 py-3 text-ink">{row.payerName}</td>
                    <td className="px-3 py-3 text-ink-muted">{formatDate(row.serviceDate)}</td>
                    <td className="px-3 py-3 text-right text-ink">{formatMoney(row.billedAmount)}</td>
                    <td className="px-3 py-3 text-right text-ink">{formatMoney(row.insuranceBalance)}</td>
                    {showReadiness && <td className="px-3 py-3"><ReadinessBadge readiness={row.readiness} /></td>}
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <StatusBadge tone={CLAIM_STATUS[row.status].tone}>{CLAIM_STATUS[row.status].label}</StatusBadge>
                        {row.errorCount > 0 && row.status === "VALIDATION_FAILED" && (
                          <StatusBadge tone="danger">{row.errorCount} to fix</StatusBadge>
                        )}
                      </div>
                      <p className="mt-1 max-w-56 text-xs text-ink-muted">Next: {CLAIM_STATUS_GUIDE[row.status].next}</p>
                    </td>
                    <td className="px-3 py-3 text-ink-muted">{row.assignedTo?.name ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows && (
          <LoadOlder
            key={`${view}-${assignee}-${search}`}
            rows={rows}
            load={(after) => listClaims({ status: VIEWS.find((item) => item.key === view)?.status, q: search || undefined, assignee: assignee === "all" ? undefined : assignee, after })}
            onLoaded={setRows}
          />
        )}
      </Card>
      <StatusGuide />
    </>
  );
}

/** Every claim status in order of the claim's life: what it means and what to do next. */
function StatusGuide() {
  return (
    <details className="medsync-card mt-6 rounded-2xl border border-line bg-surface p-5 shadow-(--medsync-shadow) sm:p-6">
      <summary className="cursor-pointer text-sm font-semibold text-ink">What the claim statuses mean</summary>
      <div className="mt-4 grid gap-5 md:grid-cols-2">
        {VIEWS.filter((stage) => stage.status).map((stage) => (
          <div key={stage.key}>
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{stage.label}</p>
            <ul className="mt-2 space-y-2.5">
              {stage.status!.map((status) => (
                <li key={status} className="text-sm">
                  <StatusBadge tone={CLAIM_STATUS[status].tone}>{CLAIM_STATUS[status].label}</StatusBadge>
                  <p className="mt-1 text-ink">{CLAIM_STATUS_GUIDE[status].meaning}</p>
                  <p className="text-ink-muted">Next: {CLAIM_STATUS_GUIDE[status].next}</p>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </details>
  );
}
