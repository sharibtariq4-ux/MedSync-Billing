// Shared by several portals › Patients › Detail
// Part of this tab: Vital signs over time on the patient's record (clinicians).
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Card from "@/app/components/ui/Card";
import { getPatientVitals, type Vitals } from "@/app/lib/letters-vitals-client";
import { formatDate } from "@/app/lib/labels";

type Series = { label: string; unit: string; pick: (row: Vitals) => number | null; second?: (row: Vitals) => number | null };
const SERIES: Series[] = [
  { label: "Blood pressure", unit: "mmHg", pick: (row) => row.systolic, second: (row) => row.diastolic },
  { label: "Weight", unit: "lb", pick: (row) => row.weightLb },
  { label: "BMI", unit: "", pick: (row) => row.bmi },
  { label: "Pulse", unit: "bpm", pick: (row) => row.pulse },
];

/** Small line chart for one reading over time (oldest left). Values are also listed in the table. */
function Sparkline({ values, second }: { values: Array<number | null>; second?: Array<number | null> }) {
  const all = [...values, ...(second ?? [])].filter((value): value is number => value !== null);
  if (all.length < 2) return <span className="text-xs text-ink-muted">Not enough readings</span>;
  const min = Math.min(...all);
  const max = Math.max(...all);
  const width = 160;
  const height = 40;
  const x = (index: number, count: number) => (count === 1 ? width / 2 : (index / (count - 1)) * (width - 8) + 4);
  const y = (value: number) => (max === min ? height / 2 : height - 4 - ((value - min) / (max - min)) * (height - 8));
  const path = (series: Array<number | null>) =>
    series
      .map((value, index) => (value === null ? null : `${x(index, series.length).toFixed(1)},${y(value).toFixed(1)}`))
      .filter(Boolean)
      .join(" ");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className="overflow-visible">
      <polyline points={path(values)} fill="none" stroke="currentColor" strokeWidth={2} className="text-brand-blue" />
      {second && <polyline points={path(second)} fill="none" stroke="currentColor" strokeWidth={2} strokeDasharray="4 3" className="text-teal" />}
    </svg>
  );
}

/** Vital signs over time on the patient's record (clinicians). */
export default function VitalsTrendCard({ patientId }: { patientId: string }) {
  const [readings, setReadings] = useState<Vitals[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getPatientVitals(patientId)
      .then((result) => !cancelled && setReadings(result.readings))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Vitals could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [patientId]);

  const oldestFirst = [...(readings ?? [])].reverse();
  const latest = readings?.[0];

  return (
    <Card title="Vital signs" description={latest ? `Latest ${formatDate(latest.recordedAt)}: ${latest.summary}` : "Recorded on visit notes."}>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {readings && !readings.length && <p className="text-sm text-ink-muted">No vitals recorded yet. Add them on a visit note.</p>}
      {readings && readings.length > 0 && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {SERIES.map((series) => {
              const current = latest ? series.pick(latest) : null;
              const currentSecond = latest && series.second ? series.second(latest) : null;
              return (
                <div key={series.label} className="rounded-xl border border-line p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{series.label}</p>
                  <p className="text-lg font-bold text-ink">
                    {current === null ? "—" : series.second ? `${current}/${currentSecond ?? "—"}` : current} <span className="text-xs font-normal text-ink-muted">{series.unit}</span>
                  </p>
                  <Sparkline values={oldestFirst.map(series.pick)} second={series.second ? oldestFirst.map(series.second) : undefined} />
                </div>
              );
            })}
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-ink-muted">
                  <th scope="col" className="py-2 pr-3 font-semibold">Date</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Readings</th>
                  <th scope="col" className="py-2 pl-2 font-semibold">Flags</th>
                </tr>
              </thead>
              <tbody>
                {readings.slice(0, 12).map((row) => (
                  <tr key={row.id} className="border-b border-line align-top">
                    <td className="py-2 pr-3 text-ink">
                      {row.encounterId ? <Link href={`/dashboard/encounters/${row.encounterId}`} className="font-semibold text-brand-blue hover:text-teal">{formatDate(row.recordedAt)}</Link> : formatDate(row.recordedAt)}
                    </td>
                    <td className="px-2 py-2 text-ink">{row.summary}</td>
                    <td className="py-2 pl-2 text-xs text-ink-muted">{row.flags.map((flag) => flag.message).join("; ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}
