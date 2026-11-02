"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import WorkspacePage from "../../components/WorkspacePage";

type ClaimStatus =
  | "Draft"
  | "Verification Required"
  | "Ready for Review"
  | "Submitted"
  | "Paid"
  | "Denied"
  | "Needs Correction";

type Claim = {
  id: string;
  claimNumber: string;
  patientName: string;
  patientId: string;
  providerName: string;
  payerName: string;
  amount: number;
  status: ClaimStatus;
  createdAt: string;
  submittedAt?: string;
};

type Payment = {
  id: string;
  claimNumber: string;
  amount: number;
  status: "Received" | "Posted" | "Reconciled" | "Exception";
};

type AgingFilter = "All" | "0-30" | "31-60" | "61-90" | "90+";

type Receivable = Claim & {
  postedAmount: number;
  recordedBalance: number;
  ageDays: number;
};

const CLAIMS_KEY = "medsync-billing-claims-v1";
const PAYMENTS_KEY = "medsync-billing-payments-v1";

const claimStatuses: ClaimStatus[] = [
  "Draft",
  "Verification Required",
  "Ready for Review",
  "Submitted",
  "Paid",
  "Denied",
  "Needs Correction",
];

const paymentStatuses: Payment["status"][] = [
  "Received",
  "Posted",
  "Reconciled",
  "Exception",
];

const agingFilters: AgingFilter[] = ["All", "0-30", "31-60", "61-90", "90+"];

function isClaim(value: unknown): value is Claim {
  if (typeof value !== "object" || value === null) return false;

  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.claimNumber === "string" &&
    typeof record.patientName === "string" &&
    typeof record.patientId === "string" &&
    typeof record.providerName === "string" &&
    typeof record.payerName === "string" &&
    typeof record.amount === "number" &&
    Number.isFinite(record.amount) &&
    typeof record.status === "string" &&
    claimStatuses.includes(record.status as ClaimStatus) &&
    typeof record.createdAt === "string" &&
    (record.submittedAt === undefined || typeof record.submittedAt === "string")
  );
}

function isPayment(value: unknown): value is Payment {
  if (typeof value !== "object" || value === null) return false;

  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.claimNumber === "string" &&
    typeof record.amount === "number" &&
    Number.isFinite(record.amount) &&
    typeof record.status === "string" &&
    paymentStatuses.includes(record.status as Payment["status"])
  );
}

function readStoredArray<T>(key: string, isRecord: (value: unknown) => value is T): T[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];

    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isRecord) : [];
  } catch {
    return [];
  }
}

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(amount);
}

function getAgeDays(dateValue: string, today: Date): number {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return 0;

  return Math.max(
    0,
    Math.floor((today.getTime() - date.getTime()) / (24 * 60 * 60 * 1000)),
  );
}

function getAgingBucket(days: number): Exclude<AgingFilter, "All"> {
  if (days <= 30) return "0-30";
  if (days <= 60) return "31-60";
  if (days <= 90) return "61-90";
  return "90+";
}

function escapeCsv(value: string | number): string {
  const text = String(value);
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}

export default function ReceivablesPage() {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [asOfDate, setAsOfDate] = useState<Date | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [search, setSearch] = useState("");
  const [agingFilter, setAgingFilter] = useState<AgingFilter>("All");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setClaims(readStoredArray(CLAIMS_KEY, isClaim));
      setPayments(readStoredArray(PAYMENTS_KEY, isPayment));
      setAsOfDate(new Date());
      setHydrated(true);
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, []);

  const receivables = useMemo(() => {
    if (!asOfDate) return [];

    const postedByClaim = new Map<string, number>();

    for (const payment of payments) {
      if (payment.status !== "Posted" && payment.status !== "Reconciled") continue;
      const key = payment.claimNumber.trim().toLowerCase();
      postedByClaim.set(key, (postedByClaim.get(key) ?? 0) + payment.amount);
    }

    return claims
      .filter((claim) =>
        claim.status === "Submitted" ||
        claim.status === "Denied" ||
        claim.status === "Needs Correction"
      )
      .map((claim): Receivable => {
        const postedAmount = postedByClaim.get(claim.claimNumber.toLowerCase()) ?? 0;
        const dateForAge = claim.submittedAt ?? claim.createdAt;
        return {
          ...claim,
          postedAmount,
          recordedBalance: Math.max(claim.amount - postedAmount, 0),
          ageDays: getAgeDays(dateForAge, asOfDate),
        };
      })
      .filter((claim) => claim.recordedBalance > 0)
      .sort((a, b) => b.ageDays - a.ageDays);
  }, [claims, payments, asOfDate]);

  const filteredReceivables = useMemo(() => {
    const query = search.trim().toLowerCase();

    return receivables.filter((claim) => {
      const matchesSearch = [
        claim.claimNumber,
        claim.patientName,
        claim.patientId,
        claim.payerName,
        claim.providerName,
      ].some((value) => value.toLowerCase().includes(query));
      const matchesAging =
        agingFilter === "All" || getAgingBucket(claim.ageDays) === agingFilter;
      return matchesSearch && matchesAging;
    });
  }, [receivables, search, agingFilter]);

  const totalBalance = receivables.reduce(
    (sum, claim) => sum + claim.recordedBalance,
    0,
  );
  const over30Balance = receivables
    .filter((claim) => claim.ageDays > 30)
    .reduce((sum, claim) => sum + claim.recordedBalance, 0);
  const deniedCount = receivables.filter((claim) => claim.status === "Denied").length;
  const unpostedPaymentTotal = payments
    .filter((payment) => payment.status === "Received" || payment.status === "Exception")
    .reduce((sum, payment) => sum + payment.amount, 0);

  function exportCsv() {
    if (!filteredReceivables.length) {
      setNotice("There are no receivables matching the current filters.");
      return;
    }

    const headers = [
      "Claim Number",
      "Patient",
      "Patient ID",
      "Payer",
      "Provider",
      "Claim Status",
      "Age Since Submission (Days)",
      "Recorded Charge (USD)",
      "Posted Payments (USD)",
      "Recorded Remainder (USD)",
      "Data Type",
    ];
    const rows = filteredReceivables.map((claim) => [
      claim.claimNumber,
      claim.patientName,
      claim.patientId,
      claim.payerName,
      claim.providerName,
      claim.status,
      claim.ageDays,
      claim.amount,
      claim.postedAmount,
      claim.recordedBalance,
      "Local demo estimate; excludes adjustments and adjudication",
    ]);
    const csv = [
      headers.map(escapeCsv).join(","),
      ...rows.map((row) => row.map(escapeCsv).join(",")),
    ].join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `medsync-receivables-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setNotice(`${filteredReceivables.length} local receivable record(s) exported.`);
  }

  return (
    <WorkspacePage
      title="Accounts Receivable"
      description="Review submitted claims with recorded balances and prioritize follow-up."
    >
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-4">
        <p className="font-semibold text-amber-950">Local demo estimate, not finalized A/R</p>
        <p className="mt-1 text-sm leading-6 text-amber-900">
          Remaining amounts use saved claim charges minus payments marked Posted or Reconciled.
          They do not include contractual adjustments, payer adjudication, reversals, or other
          balance rules. Draft and review-stage claims are excluded. Do not use these totals for
          collections or financial reporting.
        </p>
      </section>

      <section className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Open claim records", value: hydrated ? String(receivables.length) : "—", detail: "Submitted, denied, or correction-needed" },
          { label: "Recorded remainder", value: hydrated ? formatCurrency(totalBalance) : "—", detail: "Charge less posted/reconciled payment entries" },
          { label: "Over 30 days", value: hydrated ? formatCurrency(over30Balance) : "—", detail: "Age from submission date when available" },
          { label: "Denied claims", value: hydrated ? String(deniedCount) : "—", detail: "Manually recorded denial status" },
        ].map((metric) => (
          <article key={metric.label} className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-sm font-medium text-slate-500">{metric.label}</p>
            <p className="mt-3 text-2xl font-bold text-slate-900">{metric.value}</p>
            <p className="mt-2 text-xs leading-5 text-slate-500">{metric.detail}</p>
          </article>
        ))}
      </section>

      <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Follow-up queue</h2>
            <p className="mt-1 text-sm text-slate-500">
              Payments awaiting posting or reconciliation: {hydrated ? formatCurrency(unpostedPaymentTotal) : "—"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/dashboard/billing/claims" className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              Review claims
            </Link>
            <Link href="/dashboard/billing/payments" className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              Review payments
            </Link>
            <button type="button" onClick={exportCsv} disabled={!hydrated || !filteredReceivables.length} className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
              Export CSV
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-[minmax(0,1fr)_220px]">
          <label className="text-sm font-medium text-slate-700">
            Search claims
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Claim, patient, payer, provider..." className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Aging bucket
            <select value={agingFilter} onChange={(event) => setAgingFilter(event.target.value as AgingFilter)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100">
              {agingFilters.map((filter) => <option key={filter} value={filter}>{filter === "All" ? "All ages" : `${filter} days`}</option>)}
            </select>
          </label>
        </div>

        {notice && <p role="status" className="mt-4 rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-blue-900">{notice}</p>}

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-262.5 text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-medium">Claim / patient</th>
                <th className="px-4 py-3 font-medium">Payer / provider</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Age</th>
                <th className="px-4 py-3 text-right font-medium">Charge</th>
                <th className="px-4 py-3 text-right font-medium">Posted</th>
                <th className="px-4 py-3 text-right font-medium">Recorded remainder</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!hydrated && <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-500">Loading local billing records...</td></tr>}
              {hydrated && filteredReceivables.map((claim) => (
                <tr key={claim.id} className="align-top hover:bg-slate-50">
                  <td className="px-4 py-4">
                    <p className="font-semibold text-slate-900">{claim.claimNumber}</p>
                    <p className="mt-1 text-slate-700">{claim.patientName}</p>
                    <p className="mt-1 text-xs text-slate-500">{claim.patientId}</p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="text-slate-800">{claim.payerName}</p>
                    <p className="mt-1 text-xs text-slate-500">{claim.providerName}</p>
                  </td>
                  <td className="px-4 py-4">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${claim.status === "Denied" ? "bg-red-50 text-red-700" : claim.status === "Needs Correction" ? "bg-amber-50 text-amber-800" : "bg-blue-50 text-blue-700"}`}>
                      {claim.status}
                    </span>
                  </td>
                  <td className="px-4 py-4 text-slate-600">{claim.ageDays} days</td>
                  <td className="px-4 py-4 text-right text-slate-700">{formatCurrency(claim.amount)}</td>
                  <td className="px-4 py-4 text-right text-slate-700">{formatCurrency(claim.postedAmount)}</td>
                  <td className="px-4 py-4 text-right font-semibold text-slate-900">{formatCurrency(claim.recordedBalance)}</td>
                </tr>
              ))}
              {hydrated && filteredReceivables.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-14 text-center">
                    <p className="font-semibold text-slate-900">No open claim balances found</p>
                    <p className="mt-1 text-sm text-slate-500">
                      Submitted, denied, and correction-needed claims with a recorded remainder appear here.
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <p className="mt-4 border-t border-slate-100 pt-4 text-xs text-slate-500">
          Showing {hydrated ? filteredReceivables.length : "—"} of {hydrated ? receivables.length : "—"} local records. This is an operational follow-up aid, not a posted ledger or final balance report.
        </p>
      </section>
    </WorkspacePage>
  );
}