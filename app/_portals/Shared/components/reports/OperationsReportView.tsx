// Shared by several portals › shared parts › reports
// Part of this tab: No-shows, cancellations and waiting times, for the practice or a clinician's own schedule.
"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import { getOperationsReport, type OperationsReport, type VisitStats } from "@/app/lib/api-client";
import { downloadCsv } from "@/app/lib/csv";
import { Stat, StatGrid } from "@/app/_portals/Shared/components/dashboards/shared";
import { RateCell, ReportPeriodPicker, useReportPeriod } from "@/app/_portals/Shared/components/reports/ReportPeriod";

const percent = (value: number | null) => (value === null ? "—" : `${value.toFixed(1)}%`);
const minutes = (value: number | null) => (value === null ? "—" : `${value} min`);
const CHANNEL_LABEL: Record<string, string> = { STAFF: "Booked by staff", PORTAL: "Booked online by patients" };

function StatsTable({ rows, label }: { rows: Array<VisitStats & { name: string }>; label: string }) {
  // One hue, one measure: the bar shows the no-show rate; counts sit beside it.
  const max = Math.max(1, ...rows.map((row) => row.noShowRate ?? 0));
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
          <tr>
            <th scope="col" className="px-5 py-2 font-semibold sm:px-6">{label}</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Booked</th>
            <th scope="col" className="px-3 py-2 font-semibold">No-show rate</th>
            <th scope="col" className="px-3 py-2 font-semibold">Cancellations</th>
            <th scope="col" className="px-5 py-2 text-right font-semibold sm:px-6">Median wait</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={row.name}>
              <td className="px-5 py-2.5 font-medium text-ink sm:px-6">{row.name}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-ink">{row.booked}</td>
              <td className="px-3 py-2.5">
                <span className="flex items-center gap-2">
                  <span className="h-2 w-24 shrink-0 rounded-full bg-surface-muted" aria-hidden="true">
                    <span className="block h-2 rounded-r-[4px]" style={{ width: `${((row.noShowRate ?? 0) / max) * 100}%`, background: "var(--medsync-action)" }} />
                  </span>
                  <RateCell value={row.noShowRate} of={row.booked - row.cancelled} />
                  <span className="text-xs text-ink-muted">{row.noShows}</span>
                </span>
              </td>
              <td className="px-3 py-2.5 tabular-nums text-ink">
                {row.cancelled} <span className="text-xs text-ink-muted">({percent(row.cancellationRate)}{row.lateCancellations ? `, ${row.lateCancellations} late` : ""})</span>
              </td>
              <td className="px-5 py-2.5 text-right tabular-nums text-ink sm:px-6">{minutes(row.medianWaitMinutes)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** No-shows, cancellations and waiting times, for the practice or a clinician's own schedule. */
export default function OperationsReportView() {
  const periodState = useReportPeriod("90");
  const { period } = periodState;
  const [report, setReport] = useState<OperationsReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getOperationsReport(period.from, period.to)
      .then((result) => {
        if (cancelled) return;
        setReport(result);
        setError("");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The report could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [period]);

  const exportCsv = () => {
    if (!report) return;
    const header = ["Booked", "Cancelled", "Cancellation rate %", "Late cancellations", "No-shows", "No-show rate %", "Checked in", "Average wait (min)", "Median wait (min)", "90th percentile wait (min)", "Waits measured"];
    const values = (row: VisitStats) => [row.booked, row.cancelled, row.cancellationRate, row.lateCancellations, row.noShows, row.noShowRate, row.checkedIn, row.averageWaitMinutes, row.medianWaitMinutes, row.longWait90thPercentileMinutes, row.waitsMeasured];
    downloadCsv(`medsync-operations-${report.period.from}-to-${report.period.to}.csv`, [
      ["MedSync operations report", `${report.period.from} to ${report.period.to}`, report.scope === "MY_SCHEDULE" ? "My schedule" : "Whole practice"],
      [],
      ["Scope", ...header],
      ["Total", ...values(report.totals)],
      [],
      ["Weekday", ...header],
      ...report.byWeekday.map((row) => [row.weekday, ...values(row)]),
      [],
      ["Clinician", ...header],
      ...report.byClinician.map((row) => [row.clinician, ...values(row)]),
      [],
      ["Booking channel", "Visits"],
      ...report.bookingChannels.map((row) => [row.channel, row.count]),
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
      ) : !report.totals.booked ? (
        <EmptyState title="No visits were booked in this period" />
      ) : (
        <>
          {report.scope === "MY_SCHEDULE" && <Alert tone="info">These figures cover your own schedule.</Alert>}
          <StatGrid>
            <Stat label="Visits booked" value={report.totals.booked} hint={`${report.totals.checkedIn} checked in`} />
            <Stat label="No-show rate" value={percent(report.totals.noShowRate)} hint={`${report.totals.noShows} no-show${report.totals.noShows === 1 ? "" : "s"} of visits already due`} tone="attention" />
            <Stat label="Cancellations" value={percent(report.totals.cancellationRate)} hint={`${report.totals.cancelled} cancelled · ${report.totals.lateCancellations} within 24 hours`} />
            <Stat label="Median wait" value={minutes(report.totals.medianWaitMinutes)} hint={report.totals.waitsMeasured ? `Check-in to start · 90% within ${minutes(report.totals.longWait90thPercentileMinutes)}` : "No visits with both times recorded"} />
          </StatGrid>

          <Card title="By weekday">
            <StatsTable label="Weekday" rows={report.byWeekday.filter((row) => row.booked > 0).map((row) => ({ ...row, name: row.weekday.charAt(0).toUpperCase() + row.weekday.slice(1) }))} />
          </Card>
          {report.scope === "ORGANIZATION" && (
            <Card title="By clinician">
              <StatsTable label="Clinician" rows={report.byClinician.map((row) => ({ ...row, name: row.clinician }))} />
            </Card>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="How visits were booked">
              <ul className="space-y-2 text-sm">
                {report.bookingChannels.map((row) => (
                  <li key={row.channel} className="flex justify-between gap-3">
                    <span className="text-ink">{CHANNEL_LABEL[row.channel] ?? row.channel}</span>
                    <span className="tabular-nums text-ink">{row.count}</span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="Arrival">
              <p className="text-sm text-ink">
                {report.arrival.medianMinutesFromStart === null
                  ? "No check-ins recorded in this period."
                  : report.arrival.medianMinutesFromStart <= 0
                    ? `Patients typically check in ${Math.abs(report.arrival.medianMinutesFromStart)} minutes before their booked time.`
                    : `Patients typically check in ${report.arrival.medianMinutesFromStart} minutes after their booked time.`}
              </p>
              <p className="mt-1 text-xs text-ink-muted">Median over {report.arrival.measured} check-in{report.arrival.measured === 1 ? "" : "s"}.</p>
            </Card>
          </div>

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
