// Shared by several portals › Patients › Detail › Chart · route /dashboard/patients/[id]/chart
// Page: One page with what billing needs to code and bill a patient's visits: details, problems, medications, allergies, every encounter (signed notes, diagnoses, procedures) and claims.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { getMedicalChart, type MedicalChart } from "@/app/lib/frontdesk-client";
import { formatDate, formatDateTime } from "@/app/lib/labels";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const nice = (value: string) => value.charAt(0) + value.slice(1).toLowerCase().replace(/_/g, " ");

/**
 * One page with what billing needs to code and bill a patient's visits: details, problems,
 * medications, allergies, every encounter (signed notes, diagnoses, procedures) and claims.
 * Unsigned notes are never shown. Every view is recorded in the audit log.
 */
export default function MedicalChartPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const isBiller = user.role === "BILLING_SPECIALIST";
  const [chart, setChart] = useState<MedicalChart | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getMedicalChart(id)
      .then((result) => !cancelled && setChart(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The chart couldn't be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!chart) return <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading the chart" /></div>;
  const { patient } = chart;

  return (
    <div className="space-y-5" data-medical-chart>
      <Link href={`/dashboard/patients/${patient.id}`} className="inline-block text-sm font-semibold text-brand-blue print:hidden">← Patient details</Link>
      <PageHeader
        eyebrow="Medical chart"
        title={`${patient.firstName} ${patient.lastName}`}
        description={`Patient ID ${patient.memberCode ?? "—"} · ${patient.dateOfBirth ? `born ${formatDate(patient.dateOfBirth, { utc: true })}` : "date of birth not recorded"}${patient.sex ? ` · ${patient.sex}` : ""}`}
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            {isBiller && <Link href="/dashboard/coding/icd10" className="inline-flex h-11 items-center rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-muted">ICD-10 lookup</Link>}
            <button type="button" onClick={() => window.print()} className="inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-muted">
              <Printer className="size-4" aria-hidden="true" /> Print
            </button>
          </div>
        }
      />

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Insurance">
          {patient.policy ? (
            <dl className="space-y-1 text-sm">
              <div><dt className="inline text-ink-muted">Payer: </dt><dd className="inline text-ink">{patient.policy.payerName}</dd></div>
              <div><dt className="inline text-ink-muted">Member ID: </dt><dd className="inline font-mono text-ink">{patient.policy.memberId ?? "—"}</dd></div>
              <div><dt className="inline text-ink-muted">Group: </dt><dd className="inline text-ink">{patient.policy.groupNumber ?? "—"}</dd></div>
              <div><dt className="inline text-ink-muted">Eligibility: </dt><dd className="inline text-ink">{nice(patient.policy.eligibilityStatus)}</dd></div>
            </dl>
          ) : <p className="text-sm text-ink-muted">No insurance on file (self-pay).</p>}
        </Card>
        <Card title="Problems">
          <SimpleList empty="No problems recorded." items={chart.problems.map((row) => ({ key: row.id, main: row.name, side: [row.code, nice(row.status)].filter(Boolean).join(" · ") }))} />
        </Card>
        <Card title="Allergies">
          <SimpleList empty={patient.allergies ? patient.allergies : "No allergies recorded."} items={chart.allergies.map((row) => ({ key: row.id, main: row.name, side: [row.severity, row.reaction].filter(Boolean).join(" · ") }))} />
        </Card>
        <Card title="Medications">
          <SimpleList empty={patient.medications ? patient.medications : "No medications recorded."} items={chart.medications.map((row) => ({ key: row.id, main: row.name, side: [row.dose, row.frequency, nice(row.status)].filter(Boolean).join(" · ") }))} />
        </Card>
        <Card title="History" className="lg:col-span-2">
          <p className="whitespace-pre-wrap text-sm text-ink">{patient.medicalHistory || <span className="text-ink-muted">No history recorded.</span>}</p>
        </Card>
      </div>

      <Card title={`Encounters (${chart.encounters.length})`} description="Notes appear once the doctor has signed them.">
        {!chart.encounters.length ? <p className="text-sm text-ink-muted">No encounters yet.</p> : (
          <ul className="space-y-4">
            {chart.encounters.map((encounter) => (
              <li key={encounter.id} className="rounded-xl border border-line p-4 text-sm" data-chart-encounter>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-ink">{formatDateTime(encounter.serviceAt)} · {encounter.doctor}</p>
                  <div className="flex flex-wrap gap-2">
                    <StatusBadge tone={encounter.status === "SIGNED" || encounter.status === "AMENDED" ? "success" : "pending"}>{nice(encounter.status)}</StatusBadge>
                    <StatusBadge tone={encounter.codingStatus === "COMPLETED" ? "success" : "info"}>Coding: {nice(encounter.codingStatus)}</StatusBadge>
                    <Link href={`/dashboard/encounters/${encounter.id}`} className="font-semibold text-brand-blue print:hidden">Open</Link>
                  </div>
                </div>
                {encounter.chiefComplaint && <p className="mt-2 text-ink"><span className="text-ink-muted">Reason: </span>{encounter.chiefComplaint}</p>}
                {encounter.note && (
                  <div className="mt-2 space-y-1">
                    {encounter.note.assessment && <p className="whitespace-pre-wrap text-ink"><span className="text-ink-muted">Assessment: </span>{encounter.note.assessment}</p>}
                    {encounter.note.plan && <p className="whitespace-pre-wrap text-ink"><span className="text-ink-muted">Plan: </span>{encounter.note.plan}</p>}
                    {encounter.note.clinicalNote && (
                      <details>
                        <summary className="cursor-pointer text-ink-muted">Full note</summary>
                        <p className="mt-1 whitespace-pre-wrap text-ink">{encounter.note.clinicalNote}</p>
                      </details>
                    )}
                  </div>
                )}
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Diagnoses (ICD-10-CM)</p>
                    {!encounter.diagnoses.length ? <p className="text-ink-muted">None coded yet.</p> : (
                      <ol className="mt-1 space-y-0.5">
                        {encounter.diagnoses.map((dx) => <li key={`${dx.sequence}-${dx.code}`}><span className="font-mono font-semibold text-ink">{dx.display}</span> <span className="text-ink-muted">{dx.description ?? ""}</span></li>)}
                      </ol>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Procedures</p>
                    {!encounter.procedures.length ? <p className="text-ink-muted">None coded yet.</p> : (
                      <ul className="mt-1 space-y-0.5">
                        {encounter.procedures.map((px, index) => (
                          <li key={`${px.code}-${index}`}><span className="font-mono font-semibold text-ink">{px.code}{px.modifiers.length ? `-${px.modifiers.join("-")}` : ""}</span> <span className="text-ink-muted">{px.description} × {px.units}</span></li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
                {encounter.claims.length > 0 && (
                  <p className="mt-2 text-ink-muted">Claims: {encounter.claims.map((claim, index) => (
                    <span key={claim.id}>{index ? ", " : ""}<Link href={`/dashboard/billing/claims/${claim.id}`} className="font-semibold text-brand-blue">{claim.claimNumber}</Link> ({nice(claim.status)})</span>
                  ))}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={`Claims (${chart.claims.length})`}>
        {!chart.claims.length ? <p className="text-sm text-ink-muted">No claims yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead><tr className="border-b border-line text-xs uppercase tracking-wide text-ink-muted"><th className="py-2 pr-3">Claim</th><th className="py-2 pr-3">Service date</th><th className="py-2 pr-3">Payer</th><th className="py-2 pr-3">Status</th><th className="py-2 text-right">Total</th></tr></thead>
              <tbody className="divide-y divide-line">
                {chart.claims.map((claim) => (
                  <tr key={claim.id}>
                    <td className="py-2 pr-3">{isBiller ? <Link href={`/dashboard/billing/claims/${claim.id}`} className="font-semibold text-brand-blue">{claim.claimNumber}</Link> : claim.claimNumber}</td>
                    <td className="py-2 pr-3">{formatDate(claim.serviceDate, { utc: true })}</td>
                    <td className="py-2 pr-3">{claim.payerName ?? "Self-pay"}</td>
                    <td className="py-2 pr-3">{nice(claim.status)}</td>
                    <td className="py-2 text-right font-mono">{claim.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function SimpleList({ items, empty }: { items: Array<{ key: string; main: string; side: string }>; empty: string }) {
  if (!items.length) return <p className="whitespace-pre-wrap text-sm text-ink-muted">{empty}</p>;
  return (
    <ul className="space-y-1 text-sm">
      {items.map((item) => <li key={item.key}><span className="text-ink">{item.main}</span>{item.side && <span className="text-ink-muted"> · {item.side}</span>}</li>)}
    </ul>
  );
}
