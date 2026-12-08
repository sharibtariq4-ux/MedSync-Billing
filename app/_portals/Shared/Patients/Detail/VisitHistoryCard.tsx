// Shared by several portals › Patients › Detail
// Part of this tab: Visit history on a chart.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { getMyVisits, listEncounters, type EncounterSummary, type MyVisit } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import { CODING_STATUS, ENCOUNTER_STATUS, formatDate } from "@/app/lib/labels";
import { formatDateTimeIn } from "@/app/lib/zoned-time";

/**
 * Visit history on a chart. Patients see their own signed notes (never drafts);
 * clinicians see the chart's encounters and open them. Other roles see nothing here.
 */
export default function VisitHistoryCard({ patientId }: { patientId: string }) {
  const { user } = useAuth();
  if (user.role === "PATIENT") return <MyVisitNotes />;
  if (user.role === "DOCTOR") return <ChartEncounters patientId={patientId} timeZone={user.organization.timezone} />;
  return null;
}

function MyVisitNotes() {
  const { user } = useAuth();
  const [visits, setVisits] = useState<MyVisit[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getMyVisits()
      .then((result) => !cancelled && setVisits(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Visit notes could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Card title="Visit notes" description="Notes your clinician signed after each visit. Ask your care team if anything is unclear.">
      {error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : !visits ? (
        <Spinner size="sm" label="Loading visit notes" />
      ) : !visits.length ? (
        <p className="text-sm text-ink-muted">No signed visit notes yet.</p>
      ) : (
        <ul className="space-y-3">
          {visits.map((visit) => (
            <li key={visit.id}>
              <details className="rounded-xl border border-line p-4">
                <summary className="cursor-pointer text-sm">
                  <span className="font-semibold text-ink">{formatDateTimeIn(visit.serviceAt, user.organization.timezone)} · {visit.provider.fullName}</span>
                  {visit.chiefComplaint && <span className="text-ink-muted"> · {visit.chiefComplaint}</span>}
                  {visit.amended && <span className="ml-2"><StatusBadge tone="info">Updated</StatusBadge></span>}
                </summary>
                <dl className="mt-3 space-y-3 text-sm">
                  {visit.diagnoses.length > 0 && (
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Diagnoses</dt>
                      <dd className="mt-1 text-ink">{visit.diagnoses.map((diagnosis) => `${diagnosis.description ?? diagnosis.code} (${diagnosis.code})`).join("; ")}</dd>
                    </div>
                  )}
                  {[["Visit notes", visit.clinicalNote], ["Assessment", visit.assessment], ["Plan", visit.plan]].map(([label, text]) =>
                    text ? (
                      <div key={label}>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{label}</dt>
                        <dd className="mt-1 whitespace-pre-wrap text-ink">{text}</dd>
                      </div>
                    ) : null,
                  )}
                  {visit.followUps.length > 0 && (
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Follow-up</dt>
                      <dd className="mt-1 text-ink">{visit.followUps.map((followUp) => `${followUp.reason} by ${formatDate(followUp.dueDate, { utc: true })}`).join("; ")}</dd>
                    </div>
                  )}
                </dl>
              </details>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ChartEncounters({ patientId, timeZone }: { patientId: string; timeZone: string }) {
  const [rows, setRows] = useState<EncounterSummary[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listEncounters({ patientId, mine: false })
      .then((result) => !cancelled && setRows(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Encounters could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [patientId]);

  return (
    <Card title="Encounters" description="Clinical notes for this patient across the practice.">
      {error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : !rows ? (
        <Spinner size="sm" label="Loading encounters" />
      ) : !rows.length ? (
        <p className="text-sm text-ink-muted">No encounters documented yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((row) => {
            const status = row.status === "OPEN" ? ENCOUNTER_STATUS.OPEN : CODING_STATUS[row.codingStatus];
            return (
              <li key={row.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <Link href={`/dashboard/encounters/${row.id}`} className="min-w-0 text-ink hover:text-brand-blue">
                  <span className="font-semibold">{formatDateTimeIn(row.serviceAt, timeZone)}</span>
                  <span className="text-ink-muted"> · {row.provider.fullName}{row.chiefComplaint ? ` · ${row.chiefComplaint}` : ""}</span>
                </Link>
                <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              </li>
            );
          })}
        </ul>
      )}
      {rows && <LoadOlder key={patientId} rows={rows} load={(after) => listEncounters({ patientId, mine: false, after })} onLoaded={setRows} />}
    </Card>
  );
}
