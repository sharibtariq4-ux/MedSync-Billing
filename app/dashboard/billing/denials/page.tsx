"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import WorkspacePage from "../../components/WorkspacePage";

type ClaimStatus = "Draft" | "Verification Required" | "Ready for Review" | "Submitted" | "Paid" | "Denied" | "Needs Correction";
type DenialStatus = "Denied" | "Needs Correction";

type Claim = {
  id: string;
  claimNumber: string;
  patientName: string;
  patientId: string;
  providerName: string;
  payerName: string;
  serviceDate: string;
  amount: number;
  status: ClaimStatus;
  payerReason?: string;
  updatedAt: string;
};

const STORAGE_KEY = "medsync-billing-claims-v1";
const DENIAL_STATUSES: DenialStatus[] = ["Denied", "Needs Correction"];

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
    typeof record.serviceDate === "string" &&
    typeof record.amount === "number" &&
    Number.isFinite(record.amount) &&
    typeof record.status === "string" &&
    (record.status === "Denied" || record.status === "Needs Correction") &&
    (record.payerReason === undefined || typeof record.payerReason === "string") &&
    typeof record.updatedAt === "string"
  );
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(amount);
}

function formatDate(value: string) {
  if (!value) return "—";
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function csvCell(value: string | number) {
  const text = String(value);
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}

export default function DenialsPage() {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"All" | DenialStatus>("All");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (Array.isArray(parsed)) setClaims(parsed.filter(isClaim));
        }
      } catch {
        setClaims([]);
      }
      setHydrated(true);
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, []);

  const filteredClaims = useMemo(() => {
    const query = search.trim().toLowerCase();

    return claims
      .filter((claim) => {
        const matchesSearch = [
          claim.claimNumber,
          claim.patientName,
          claim.patientId,
          claim.providerName,
          claim.payerName,
          claim.payerReason ?? "",
        ].some((value) => value.toLowerCase().includes(query));
        const matchesStatus = statusFilter === "All" || claim.status === statusFilter;
        return matchesSearch && matchesStatus;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [claims, search, statusFilter]);

  const deniedClaims = claims.filter((claim) => claim.status === "Denied");
  const correctionClaims = claims.filter((claim) => claim.status === "Needs Correction");
  const missingReasonCount = claims.filter((claim) => !claim.payerReason?.trim()).length;
  const deniedChargeTotal = deniedClaims.reduce((sum, claim) => sum + claim.amount, 0);

  function exportCsv() {
    if (!filteredClaims.length) {
      setNotice("There are no denial records matching the current filters.");
      return;
    }

    const headers = [
      "Claim Number",
      "Patient",
      "Patient ID",
      "Payer",
      "Provider",
      "Status",
      "Service Date",
      "Claim Charge USD",
      "Payer-Stated Reason",
      "Record Source",
    ];
    const rows = filteredClaims.map((claim) => [
      claim.claimNumber,
      claim.patientName,
      claim.patientId,
      claim.payerName,
      claim.providerName,
      claim.status,
      claim.serviceDate,
      claim.amount,
      claim.payerReason ?? "Not recorded",
      "Local demo record; manually confirmed, not imported from payer",
    ]);
    const csv = [
      headers.map(csvCell).join(","),
      ...rows.map((row) => row.map(csvCell).join(",")),
    ].join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `medsync-denials-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setNotice(`${filteredClaims.length} local record(s) exported.`);
  }

  return (
    <WorkspacePage
      title="Denial Management"
      description="Review manually recorded payer denials and claims requiring correction."
    >
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-4">
        <p className="font-semibold text-amber-950">Local records only</p>
        <p className="mt-1 text-sm leading-6 text-amber-900">
          Entries appear after a user records a confirmed payer outcome in the claim workflow.
          Payer reasons are user-entered and are not independently verified or imported.
        </p>
      </section>

      <section className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Denied claims", value: hydrated ? String(deniedClaims.length) : "—", detail: "Locally recorded status" },
          { label: "Needs correction", value: hydrated ? String(correctionClaims.length) : "—", detail: "Correction workflow required" },
          { label: "Missing payer reason", value: hydrated ? String(missingReasonCount) : "—", detail: "Reason not recorded on claim" },
          { label: "Denied claim charges", value: hydrated ? formatCurrency(deniedChargeTotal) : "—", detail: "Original claim charges, not denied balance" },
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
            <h2 className="text-lg font-semibold text-slate-900">Denial and correction queue</h2>
            <p className="mt-1 text-sm text-slate-500">Search the locally recorded payer response details.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/dashboard/billing/claims" className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              Open claims
            </Link>
            <button type="button" onClick={exportCsv} disabled={!hydrated || !filteredClaims.length} className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
              Export CSV
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-[minmax(0,1fr)_220px]">
          <label className="text-sm font-medium text-slate-700">
            Search denials
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Claim, patient, payer, reason..." className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Status
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as "All" | DenialStatus)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100">
              <option value="All">All statuses</option>
              {DENIAL_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </label>
        </div>

        {notice && <p role="status" className="mt-4 rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-blue-900">{notice}</p>}

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-240 text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-medium">Claim / patient</th>
                <th className="px-4 py-3 font-medium">Payer / provider</th>
                <th className="px-4 py-3 font-medium">Payer-stated reason</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Claim charge</th>
                <th className="px-4 py-3 font-medium">Service date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!hydrated && <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">Loading local claim records...</td></tr>}
              {hydrated && filteredClaims.map((claim) => (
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
                  <td className="max-w-sm px-4 py-4 text-slate-700">
                    {claim.payerReason?.trim() || <span className="text-amber-800">Not recorded</span>}
                  </td>
                  <td className="px-4 py-4">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${claim.status === "Denied" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
                      {claim.status}
                    </span>
                  </td>
                  <td className="px-4 py-4 text-right text-slate-700">{formatCurrency(claim.amount)}</td>
                  <td className="whitespace-nowrap px-4 py-4 text-slate-600">{formatDate(claim.serviceDate)}</td>
                </tr>
              ))}
              {hydrated && filteredClaims.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center">
                    <p className="font-semibold text-slate-900">No denial or correction records found</p>
                    <p className="mt-1 text-sm text-slate-500">Record a confirmed payer response from the claim details to add a local queue entry.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <p className="mt-4 border-t border-slate-100 pt-4 text-xs text-slate-500">
          Showing {hydrated ? filteredClaims.length : "—"} of {hydrated ? claims.length : "—"} local denial/correction records. No payer response is imported by this page.
        </p>
      </section>
    </WorkspacePage>
  );
}