// Shared by several portals › shared parts › reports
// Part of this tab: How each payer handles the practice's claims: acceptance, denials, speed and what's still owed.
"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import { getPayerScorecard, type PayerScorecard } from "@/app/lib/api-client";
import { downloadCsv } from "@/app/lib/csv";
import { formatMoney } from "@/app/lib/labels";
import { currencyRow } from "@/app/lib/money";
import { Stat, StatGrid } from "@/app/_portals/Shared/components/dashboards/shared";
import { RateCell, ReportPeriodPicker, useReportPeriod } from "@/app/_portals/Shared/components/reports/ReportPeriod";

const days = (value: number | null) => (value === null ? "—" : `${value} day${value === 1 ? "" : "s"}`);
const percent = (value: number | null) => (value === null ? "—" : `${value.toFixed(1)}%`);

/** How each payer handles the practice's claims: acceptance, denials, speed and what's still owed. */
export default function PayerScorecardView() {
  const periodState = useReportPeriod("90");
  const { period } = periodState;
  const [report, setReport] = useState<PayerScorecard | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getPayerScorecard(period.from, period.to)
      .then((result) => {
        if (cancelled) return;
        setReport(result);
        setError("");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The scorecard could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [period]);

  const exportCsv = () => {
    if (!report) return;
    downloadCsv(`medsync-payer-scorecard-${report.period.from}-to-${report.period.to}.csv`, [
      ["MedSync payer scorecard", `${report.period.from} to ${report.period.to}`],
      currencyRow(),
      [],
      ["Payer", "Claims submitted", "With payer response", "Awaiting response", "First-pass accepted", "First-pass rate %", "Rejected", "Claims denied", "Denial rate %", "Claims paid", "Average days to pay", "Median days to pay", "Billed", "Payer paid", "Still owed"],
      ...[...report.payers.map((row) => ({ name: row.payerName, row })), { name: "All payers", row: report.totals }].map(({ name, row }) => [
        name, row.claimsSubmitted, row.withPayerResponse, row.awaitingResponse, row.firstPassAccepted, row.firstPassRate, row.rejected, row.claimsDenied, row.denialRate,
        row.claimsPaid, row.averageDaysToPay, row.medianDaysToPay, row.billed, row.payerPaid, row.outstanding,
      ]),
      [],
      ["Definitions"],
      ...Object.entries(report.definitions).map(([key, text]) => [key, text]),
    ]);
  };

  return (
    <div className="space-y-6">
      <ReportPeriodPicker
        state={periodState}
        actions={<Button variant="secondary" icon={<Download className="size-4" />} disabled={!report} onClick={exportCsv}>Export CSV</Button>}
      />
      {error && <Alert tone="error">{error}</Alert>}
      {!report ? (
        !error && <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Running report" /></div>
      ) : !report.totals.claimsSubmitted ? (
        <EmptyState title="No claims were submitted in this period" description="Choose a longer period, or submit claims to see payer performance." />
      ) : (
        <>
          <StatGrid>
            <Stat label="First-pass acceptance" value={percent(report.totals.firstPassRate)} hint={`${report.totals.firstPassAccepted} of ${report.totals.withPayerResponse} claims with a response · ${report.totals.awaitingResponse} awaiting`} />
            <Stat label="Denial rate" value={percent(report.totals.denialRate)} hint={`${report.totals.claimsDenied} of ${report.totals.claimsSubmitted} submitted`} tone="attention" />
            <Stat label="Median days to pay" value={days(report.totals.medianDaysToPay)} hint={`${report.totals.claimsPaid} claim${report.totals.claimsPaid === 1 ? "" : "s"} paid so far`} />
            <Stat label="Still owed by payers" value={formatMoney(report.totals.outstanding)} hint={`${formatMoney(report.totals.payerPaid)} paid of ${formatMoney(report.totals.billed)} billed`} />
          </StatGrid>

          <Card title="By payer" description="Claims first submitted in the period. A rate based on fewer than 5 claims is marked (few).">
            <div className="-mx-5 overflow-x-auto sm:-mx-6">
              <table className="w-full min-w-[860px] text-left text-sm">
                <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                  <tr>
                    <th scope="col" className="px-5 py-2 font-semibold sm:px-6">Payer</th>
                    <th scope="col" className="px-3 py-2 text-right font-semibold">Submitted</th>
                    <th scope="col" className="px-3 py-2 font-semibold">First-pass</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Denial rate</th>
                    <th scope="col" className="px-3 py-2 text-right font-semibold">Median days to pay</th>
                    <th scope="col" className="px-3 py-2 text-right font-semibold">Paid</th>
                    <th scope="col" className="px-5 py-2 text-right font-semibold sm:px-6">Still owed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {report.payers.map((row) => (
                    <tr key={row.payerName}>
                      <td className="px-5 py-2.5 font-medium text-ink sm:px-6">{row.payerName}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-ink">{row.claimsSubmitted}</td>
                      <td className="px-3 py-2.5"><RateCell value={row.firstPassRate} of={row.withPayerResponse} /> <span className="text-xs text-ink-muted">{row.firstPassAccepted}/{row.withPayerResponse}</span></td>
                      <td className="px-3 py-2.5"><RateCell value={row.denialRate} of={row.claimsSubmitted} /> <span className="text-xs text-ink-muted">{row.claimsDenied}/{row.claimsSubmitted}</span></td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-ink">{days(row.medianDaysToPay)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-ink">{formatMoney(row.payerPaid)}</td>
                      <td className="px-5 py-2.5 text-right tabular-nums text-ink sm:px-6">{formatMoney(row.outstanding)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="How these figures are calculated">
            <dl className="space-y-2 text-sm">
              {Object.entries(report.definitions).map(([key, text]) => (
                <div key={key}>
                  <dt className="font-medium text-ink">{key.replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase())}</dt>
                  <dd className="text-ink-muted">{text}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </>
      )}
    </div>
  );
}
