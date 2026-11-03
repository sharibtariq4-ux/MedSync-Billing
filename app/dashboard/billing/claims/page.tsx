"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Alert from "../../../components/ui/Alert";
import Card from "../../../components/ui/Card";
import EmptyState from "../../../components/ui/EmptyState";
import SegmentedTabs from "../../../components/ui/SegmentedTabs";
import Spinner from "../../../components/ui/Spinner";
import StatusBadge from "../../../components/ui/StatusBadge";
import { inlineFieldClass } from "../../../components/ui/TextField";
import { listClaims, type ClaimStatus, type ClaimSummary } from "../../../lib/api-client";
import { CLAIM_STATUS, formatDate, formatMoney } from "../../../lib/labels";
import { PageHeader } from "../../components/WorkspacePage";

type View = "work" | "with-payer" | "problems" | "paid" | "closed" | "all";
const VIEWS: Array<{ key: View; label: string; status?: ClaimStatus[] }> = [
  { key: "work", label: "To prepare", status: ["DRAFT", "VALIDATION_FAILED", "READY_FOR_REVIEW", "APPROVED", "CORRECTED"] },
  { key: "with-payer", label: "With payer", status: ["SUBMITTED", "ACKNOWLEDGED", "IN_ADJUDICATION", "PARTIALLY_PAID"] },
  { key: "problems", label: "Rejected & denied", status: ["REJECTED", "DENIED"] },
  { key: "paid", label: "Paid", status: ["PAID"] },
  { key: "closed", label: "Closed", status: ["CLOSED"] },
  { key: "all", label: "All" },
];

export default function ClaimsPage() {
  const [view, setView] = useState<View>("work");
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
    listClaims({ status: VIEWS.find((item) => item.key === view)?.status, q: search || undefined })
      .then((result) => !cancelled && setRows(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Claims could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [view, search]);

  return (
    <>
      <PageHeader
        eyebrow="Revenue Cycle"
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
        {!rows ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading claims" /></div>
        ) : !rows.length ? (
          <EmptyState title="No claims here" description={view === "work" ? "Create claims from coded encounters in Charge Entry." : undefined} />
        ) : (
          <div className="-mx-5 overflow-x-auto sm:-mx-6">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-semibold sm:px-6">Claim</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Patient</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Payer</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Service</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Billed</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Payer owes</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-surface-muted/60">
                    <td className="px-5 py-3 sm:px-6">
                      <Link href={`/dashboard/billing/claims/${row.id}`} className="font-mono font-semibold text-ink hover:text-brand-blue">{row.claimNumber}</Link>
                    </td>
                    <td className="px-3 py-3 text-ink">{row.patient.firstName} {row.patient.lastName}</td>
                    <td className="px-3 py-3 text-ink">{row.payerName}</td>
                    <td className="px-3 py-3 text-ink-muted">{formatDate(row.serviceDate)}</td>
                    <td className="px-3 py-3 text-right text-ink">{formatMoney(row.billedAmount)}</td>
                    <td className="px-3 py-3 text-right text-ink">{formatMoney(row.insuranceBalance)}</td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <StatusBadge tone={CLAIM_STATUS[row.status].tone}>{CLAIM_STATUS[row.status].label}</StatusBadge>
                        {row.errorCount > 0 && row.status === "VALIDATION_FAILED" && (
                          <StatusBadge tone="danger">{row.errorCount} to fix</StatusBadge>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
