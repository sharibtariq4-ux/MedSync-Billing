"use client";

import { useEffect, useState } from "react";
import { Download, Info } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import SegmentedTabs from "../../components/ui/SegmentedTabs";
import Spinner from "../../components/ui/Spinner";
import { inlineFieldClass } from "../../components/ui/TextField";
import { getRevenueReport, type RevenueReport } from "../../lib/api-client";
import { useAuth } from "../../lib/auth/AuthProvider";
import { formatMoney } from "../../lib/labels";
import { addDays, todayIn } from "../../lib/zoned-time";
import { Stat, StatGrid } from "./dashboards/shared";

type Preset = "30" | "90" | "ytd" | "custom";

function rangeFor(preset: Preset, today: string): { from: string; to: string } {
  if (preset === "ytd") return { from: `${today.slice(0, 4)}-01-01`, to: today };
  return { from: addDays(today, preset === "90" ? -89 : -29), to: today };
}

function toCsv(report: RevenueReport): string {
  const rows: Array<Array<string | number>> = [
    ["MedSync revenue report", `${report.period.from} to ${report.period.to}`],
    [],
    ["Measure", "Value"],
    ...Object.entries(report.totals).map(([key, value]) => [key, value]),
    ["denialRatePercent", report.rates.denialRate ?? ""],
    ["netCollectionRatePercent", report.rates.netCollectionRate ?? ""],
    ["daysInAr", report.rates.daysInAr ?? ""],
    [],
    ["Month", "Charges", "Collected"],
    ...report.monthly.map((row) => [row.month, row.charges, row.collected]),
    [],
    ["Payer", "Claims", "Billed", "Paid", "Denied claims"],
    ...report.byPayer.map((row) => [row.payerName, row.claims, row.billed, row.paid, row.denied]),
    [],
    ["Provider", "Claims", "Billed"],
    ...report.byProvider.map((row) => [row.provider, row.claims, row.billed]),
    [],
    ["Denial reason", "Description", "Count", "Amount"],
    ...report.denialReasons.map((row) => [row.code, row.label, row.count, row.amount]),
  ];
  const cell = (value: string | number) => {
    const text = String(value);
    // Quote, and neutralize spreadsheet formulas in text cells.
    const safe = /^[=+\-@]/.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return rows.map((row) => row.map(cell).join(",")).join("\r\n");
}

/** Revenue cycle report from the organization's records, with the definition behind each figure. */
export default function RevenueReportView() {
  const { user } = useAuth();
  const today = todayIn(user.organization.timezone);
  const [preset, setPreset] = useState<Preset>("30");
  const [range, setRange] = useState(() => rangeFor("30", today));
  const [report, setReport] = useState<RevenueReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getRevenueReport(range.from, range.to)
      .then((result) => {
        if (cancelled) return;
        setReport(result);
        setError("");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The report could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [range]);

  function choose(next: Preset) {
    setPreset(next);
    if (next !== "custom") {
      setReport(null);
      setRange(rangeFor(next, today));
    }
  }

  function download() {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([toCsv(report)], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `medsync-revenue-${report.period.from}-to-${report.period.to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const maxMonthly = report ? Math.max(1, ...report.monthly.flatMap((row) => [Number(row.charges), Number(row.collected)])) : 1;
  const rate = (value: string | null, suffix = "%") => (value === null ? "—" : `${value}${suffix}`);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-end gap-3">
          <SegmentedTabs
            label="Report period"
            value={preset}
            options={[{ key: "30", label: "Last 30 days" }, { key: "90", label: "Last 90 days" }, { key: "ytd", label: "Year to date" }, { key: "custom", label: "Custom" }]}
            onChange={choose}
          />
          {preset === "custom" && (
            <div className="flex items-center gap-2 text-sm">
              <input aria-label="From" type="date" max={range.to} className={`${inlineFieldClass} py-2`} value={range.from} onChange={(event) => setRange({ ...range, from: event.target.value })} />
              <span className="text-ink-muted">to</span>
              <input aria-label="To" type="date" min={range.from} max={today} className={`${inlineFieldClass} py-2`} value={range.to} onChange={(event) => setRange({ ...range, to: event.target.value })} />
            </div>
          )}
        </div>
        <Button variant="secondary" icon={<Download className="size-4" />} disabled={!report} onClick={download}>Export CSV</Button>
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {!report ? (
        !error && <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Running report" /></div>
      ) : (
        <>
          <StatGrid>
            <Stat label="Charges" value={formatMoney(report.totals.charges)} hint={`${report.totals.claims} claim${report.totals.claims === 1 ? "" : "s"} by date of service`} />
            <Stat label="Collected" value={formatMoney(report.totals.collected)} hint={`${formatMoney(report.totals.payerPayments)} insurance · ${formatMoney(report.totals.patientPayments)} patients`} />
            <Stat label="Net collection rate" value={rate(report.rates.netCollectionRate)} hint="Collected ÷ (charges − contractual)" />
            <Stat label="Denial rate" value={rate(report.rates.denialRate)} hint={`${report.totals.claimsDenied} denied of ${report.totals.claimsSubmitted} submitted`} tone="attention" />
          </StatGrid>

          <div className="grid gap-6 xl:grid-cols-3">
            <Card title="Charges and collections by month" className="xl:col-span-2">
              <ul className="space-y-3">
                {report.monthly.map((row) => (
                  <li key={row.month} className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-3 text-sm">
                    <span className="text-ink-muted">{row.month}</span>
                    <span className="space-y-1">
                      <span className="flex items-center gap-2">
                        <span className="h-2 rounded-full bg-brand-blue" style={{ width: `${(Number(row.charges) / maxMonthly) * 100}%` }} />
                        <span className="shrink-0 text-xs text-ink">{formatMoney(row.charges)} charged</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="h-2 rounded-full bg-teal" style={{ width: `${(Number(row.collected) / maxMonthly) * 100}%` }} />
                        <span className="shrink-0 text-xs text-ink">{formatMoney(row.collected)} collected</span>
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="Receivables now">
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between"><dt className="text-ink-muted">Insurance A/R</dt><dd className="font-semibold text-ink">{formatMoney(report.receivables.insurance)}</dd></div>
                <div className="flex justify-between"><dt className="text-ink-muted">Patient balances</dt><dd className="font-semibold text-ink">{formatMoney(report.receivables.patient)}</dd></div>
                <div className="flex justify-between"><dt className="text-ink-muted">Days in A/R</dt><dd className="font-semibold text-ink">{report.rates.daysInAr ?? "—"}</dd></div>
                <div className="flex justify-between"><dt className="text-ink-muted">Contractual adjustments</dt><dd className="text-ink">{formatMoney(report.totals.contractualAdjustments)}</dd></div>
                <div className="flex justify-between"><dt className="text-ink-muted">Other adjustments</dt><dd className="text-ink">{formatMoney(report.totals.otherAdjustments)}</dd></div>
                <div className="flex justify-between"><dt className="text-ink-muted">Refunds</dt><dd className="text-ink">{formatMoney(report.totals.refunds)}</dd></div>
                <div className="flex justify-between"><dt className="text-ink-muted">Open denials</dt><dd className="text-ink">{report.totals.openDenials} · {formatMoney(report.totals.deniedAmount)} denied</dd></div>
              </dl>
            </Card>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card title="By payer">
              <SimpleTable
                head={["Payer", "Claims", "Billed", "Paid", "Denied"]}
                rows={report.byPayer.map((row) => [row.payerName, row.claims, formatMoney(row.billed), formatMoney(row.paid), row.denied])}
                empty="No claims in this period."
              />
            </Card>
            <Card title="By provider">
              <SimpleTable
                head={["Provider", "Claims", "Billed"]}
                rows={report.byProvider.map((row) => [row.provider, row.claims, formatMoney(row.billed)])}
                empty="No claims in this period."
              />
            </Card>
          </div>

          <Card title="Denials by reason">
            <SimpleTable
              head={["Code", "Payer's reason", "Count", "Amount"]}
              rows={report.denialReasons.map((row) => [row.code, row.label, row.count, formatMoney(row.amount)])}
              empty="No denials recorded in this period."
            />
          </Card>

          <Card title="How these figures are calculated">
            <ul className="space-y-2 text-sm">
              {Object.entries(report.definitions).map(([key, text]) => (
                <li key={key} className="flex gap-2 text-ink-muted">
                  <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-blue" />
                  <span><span className="font-semibold text-ink">{key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())}:</span> {text}</span>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}

function SimpleTable({ head, rows, empty }: { head: string[]; rows: Array<Array<string | number>>; empty: string }) {
  if (!rows.length) return <p className="text-sm text-ink-muted">{empty}</p>;
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
          <tr>{head.map((label, index) => <th key={label} scope="col" className={`py-2.5 font-semibold ${index === 0 ? "px-5 sm:px-6" : "px-3 text-right"}`}>{label}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={String(row[0])}>
              {row.map((value, index) => <td key={index} className={`py-2.5 ${index === 0 ? "px-5 text-ink sm:px-6" : "px-3 text-right text-ink"}`}>{value}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
