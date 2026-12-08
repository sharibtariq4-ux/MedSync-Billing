// Shared by several portals › Practice Growth
// Part of this tab: Do new patients come back?
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import { getRetentionReport, type RetentionReport } from "@/app/lib/business-client";
import { formatDate } from "@/app/lib/labels";
import { downloadCsv, Stat } from "@/app/_portals/Shared/PracticeGrowth/shared";

const LAPSE_OPTIONS = [60, 90, 180, 365];

/** Do new patients come back? And who hasn't been seen in a while? */
export default function RetentionTab({ from, to }: { from: string; to: string }) {
  const [lapsedDays, setLapsedDays] = useState(90);
  const [report, setReport] = useState<RetentionReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getRetentionReport(from, to, lapsedDays)
      .then((result) => {
        if (cancelled) return;
        setReport(result);
        setError("");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The report could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [from, to, lapsedDays]);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!report) return <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>;
  const overall = report.overall;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="New patients seen" value={overall.newPatients} hint="First completed visit in the period" />
        <Stat label="Came back" value={`${overall.returnRate}%`} hint={`${overall.returned} patient${overall.returned === 1 ? "" : "s"} · ${overall.bookedToReturn} more booked`} />
        <Stat label="Back within 30 days" value={`${overall.returnedWithin30}%`} hint={`${overall.returnedWithin90}% within 90 days`} />
        <Stat label="Median days to return" value={overall.medianDaysToReturn ?? "—"} hint={`${overall.averageVisits} visits per patient on average`} />
      </div>

      {report.providers.length > 0 && (
        <Card title="By provider" description="Grouped by the provider who saw the patient first.">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-ink-muted">
                  <th scope="col" className="py-2 pr-3 font-semibold">Provider</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">New patients</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Came back</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Within 30 days</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Booked, not back yet</th>
                  <th scope="col" className="py-2 pl-3 text-right font-semibold">Visits per patient</th>
                </tr>
              </thead>
              <tbody>
                {report.providers.map((row) => (
                  <tr key={row.providerId} className="border-b border-line">
                    <th scope="row" className="py-2 pr-3 text-left font-semibold text-ink">{row.name}</th>
                    <td className="px-3 py-2 text-right text-ink">{row.newPatients}</td>
                    <td className="px-3 py-2 text-right text-ink">{row.returnRate}%</td>
                    <td className="px-3 py-2 text-right text-ink">{row.returnedWithin30}%</td>
                    <td className="px-3 py-2 text-right text-ink">{row.bookedToReturn}</td>
                    <td className="py-2 pl-3 text-right text-ink">{row.averageVisits}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card
        title="Patients to recall"
        description={`Active patients last seen more than ${report.lapsedDays} days ago (within the last 3 years) with nothing booked. This list ignores the dates above.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Not seen for" className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink" value={lapsedDays} onChange={(event) => setLapsedDays(Number(event.target.value))}>
              {LAPSE_OPTIONS.map((days) => <option key={days} value={days}>Not seen in {days}+ days</option>)}
            </select>
            {report.lapsed.length > 0 && (
              <Button
                size="sm"
                variant="ghost"
                icon={<Download className="size-4" aria-hidden="true" />}
                onClick={() =>
                  downloadCsv(
                    `recall-list-${report.lapsedDays}-days.csv`,
                    ["Patient", "Phone", "Email", "Last visit", "Days since", "Total visits"],
                    report.lapsed.map((row) => [row.name, row.phone, row.email, row.lastVisit, row.daysSince, row.totalVisits]),
                  )
                }
              >
                CSV
              </Button>
            )}
          </div>
        }
      >
        {!report.lapsed.length ? (
          <p className="text-sm text-ink-muted">No lapsed patients. Everyone seen recently or has a visit booked.</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-ink-muted">
                    <th scope="col" className="py-2 pr-3 font-semibold">Patient</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Contact</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Last visit</th>
                    <th scope="col" className="py-2 pl-3 text-right font-semibold">Visits</th>
                  </tr>
                </thead>
                <tbody>
                  {report.lapsed.map((row) => (
                    <tr key={row.patientId} className="border-b border-line">
                      <th scope="row" className="py-2 pr-3 text-left">
                        <Link href={`/dashboard/patients/${row.patientId}`} className="font-semibold text-brand-blue hover:text-teal">{row.name}</Link>
                      </th>
                      <td className="px-3 py-2 text-ink-muted">{[row.phone, row.email].filter(Boolean).join(" · ") || "No contact details"}</td>
                      <td className="px-3 py-2 text-ink">
                        {formatDate(row.lastVisit, { utc: true })} <span className="text-ink-muted">({row.daysSince} days)</span>
                      </td>
                      <td className="py-2 pl-3 text-right text-ink">{row.totalVisits}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {report.lapsedTotal > report.lapsed.length && (
              <p className="mt-3 text-xs text-ink-muted">Showing the {report.lapsed.length} most recently seen of {report.lapsedTotal}. Raise the threshold to narrow the list.</p>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
