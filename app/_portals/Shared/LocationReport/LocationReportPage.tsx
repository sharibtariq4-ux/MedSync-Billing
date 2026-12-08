// Shared by several portals › Location Report · route /dashboard/location-report
// Page: Visits, no-shows, patients seen and charges broken down by clinic location.
"use client";

import { useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Card from "@/app/components/ui/Card";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import TextField from "@/app/components/ui/TextField";
import { formatMoney } from "@/app/lib/labels";
import { getLocationReport, type LocationReport } from "@/app/lib/practice-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** Visits, no-shows, patients seen and charges broken down by clinic location. */
export default function LocationReportPage() {
  const [from, setFrom] = useState(() => isoDay(new Date(Date.now() - 30 * 86_400_000)));
  const [to, setTo] = useState(() => isoDay(new Date()));
  const [report, setReport] = useState<LocationReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!from || !to || from > to) return;
    let cancelled = false;
    getLocationReport(from, to)
      .then((result) => {
        if (cancelled) return;
        setReport(result);
        setError("");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The report could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [from, to]);

  const rows = report?.rows ?? [];
  const showCharges = rows.some((row) => row.charges !== null);
  const total = rows.reduce(
    (sum, row) => ({
      visits: sum.visits + row.visits,
      completed: sum.completed + row.completed,
      noShows: sum.noShows + row.noShows,
      cancelled: sum.cancelled + row.cancelled,
      charges: sum.charges + Number(row.charges ?? 0),
    }),
    { visits: 0, completed: 0, noShows: 0, cancelled: 0, charges: 0 },
  );

  return (
    <>
      <PageHeader eyebrow="Reports" title="Locations" description="Compare activity across your clinic locations. Set a location on appointments (or on rooms) to have them counted here." />
      <div className="mb-6 grid max-w-md gap-4 sm:grid-cols-2">
        <TextField label="From" type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} />
        <TextField label="To" type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} />
      </div>
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!report ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>
      ) : !rows.length ? (
        <EmptyState title="No visits in this period" description="Try a wider date range." />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-ink-muted">
                  <th scope="col" className="py-2 pr-3 font-semibold">Location</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Booked</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Completed</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Cancelled</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">No-shows</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">No-show rate</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Patients seen</th>
                  {showCharges && <th scope="col" className="py-2 pl-3 text-right font-semibold">Charges</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.locationId ?? "none"} className="border-b border-line">
                    <th scope="row" className={`py-2 pr-3 text-left font-semibold ${row.locationId ? "text-ink" : "text-ink-muted"}`}>{row.name}</th>
                    <td className="px-3 py-2 text-right text-ink">{row.visits}</td>
                    <td className="px-3 py-2 text-right text-ink">{row.completed}</td>
                    <td className="px-3 py-2 text-right text-ink">{row.cancelled}</td>
                    <td className="px-3 py-2 text-right text-ink">{row.noShows}</td>
                    <td className="px-3 py-2 text-right text-ink">{row.noShowRate}%</td>
                    <td className="px-3 py-2 text-right text-ink">{row.patientsSeen}</td>
                    {showCharges && <td className="py-2 pl-3 text-right text-ink">{formatMoney(row.charges)}</td>}
                  </tr>
                ))}
              </tbody>
              {rows.length > 1 && (
                <tfoot>
                  <tr className="font-semibold text-ink">
                    <th scope="row" className="py-2 pr-3 text-left">All locations</th>
                    <td className="px-3 py-2 text-right">{total.visits}</td>
                    <td className="px-3 py-2 text-right">{total.completed}</td>
                    <td className="px-3 py-2 text-right">{total.cancelled}</td>
                    <td className="px-3 py-2 text-right">{total.noShows}</td>
                    <td className="px-3 py-2 text-right">{total.visits - total.cancelled ? Math.round((total.noShows / (total.visits - total.cancelled)) * 1000) / 10 : 0}%</td>
                    <td className="px-3 py-2 text-right text-ink-muted">—</td>
                    {showCharges && <td className="py-2 pl-3 text-right">{formatMoney(total.charges)}</td>}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <p className="mt-3 text-xs text-ink-muted">Charges are billed amounts on primary claims for these visits. Patients seen counts each patient once per location.</p>
        </Card>
      )}
    </>
  );
}
