// Receptionist portal › Dashboard
// Part of this tab: The Receptionist dashboard: today's schedule, missing information, new online registrations, insurance checks and follow-ups to book.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Card from "@/app/components/ui/Card";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { listFollowUps, type EligibilityStatus, type FollowUp, type ReceptionSummary } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { ELIGIBILITY, formatDate } from "@/app/lib/labels";
import { DashboardState, SeeAll, Stat, StatGrid, TodaySchedule, useDashboardSummary } from "@/app/_portals/Shared/components/dashboards/shared";

export default function ReceptionDashboard() {
  const { user } = useAuth();
  const { summary, error, refresh } = useDashboardSummary<ReceptionSummary>();
  const timeZone = user.organization.timezone;
  if (!summary) return <DashboardState error={error} loading={!summary} onRetry={() => void refresh()} />;

  const status = summary.today.byStatus;
  const total = Object.values(status).reduce((sum, count) => sum + (count ?? 0), 0);
  const toArrive = (status.SCHEDULED ?? 0) + (status.CONFIRMED ?? 0);
  const insuranceTotal = Object.values(summary.insuranceVerification).reduce((sum, count) => sum + (count ?? 0), 0);

  return (
    <div className="space-y-6">
      <StatGrid>
        <Stat label="Appointments today" value={total} hint={`${status.COMPLETED ?? 0} completed · ${status.CANCELLED ?? 0} cancelled`} href="/dashboard/appointments" />
        <Stat label="Waiting room" value={status.CHECKED_IN ?? 0} hint={`${status.IN_PROGRESS ?? 0} with a provider now`} tone="attention" />
        <Stat label="Still to arrive" value={toArrive} hint={`${status.SCHEDULED ?? 0} not yet confirmed`} />
        <Stat label="Missing information" value={summary.missingInformation.count} hint="Phone, date of birth or insurance" href="/dashboard/patients" tone="attention" />
      </StatGrid>

      <TodaySchedule timeZone={timeZone} onChanged={() => void refresh()} emptyHint="Book a visit from the Appointments page." />

      <FollowUpsToBook />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Missing information" description="Complete these before the visit to avoid claim problems.">
          {!summary.missingInformation.patients.length ? (
            <p className="text-sm text-ink-muted">All active patients have phone, date of birth and insurance on file.</p>
          ) : (
            <ul className="space-y-3">
              {summary.missingInformation.patients.map((patient) => (
                <li key={patient.id} className="text-sm">
                  <Link href={`/dashboard/patients/${patient.id}`} className="font-semibold text-ink hover:text-brand-blue">
                    {patient.firstName} {patient.lastName}
                  </Link>
                  <p className="text-xs text-amber-700 dark:text-amber-400">Missing {patient.missing.join(", ")}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="New online registrations" description="Self-registered in the last 14 days. Check for duplicates and collect insurance.">
          {!summary.recentOnlineRegistrations.length ? (
            <p className="text-sm text-ink-muted">No new online registrations.</p>
          ) : (
            <ul className="space-y-3">
              {summary.recentOnlineRegistrations.map((patient) => (
                <li key={patient.id} className="flex items-center justify-between gap-3 text-sm">
                  <div>
                    <Link href={`/dashboard/patients/${patient.id}`} className="font-semibold text-ink hover:text-brand-blue">{patient.firstName} {patient.lastName}</Link>
                    <p className="text-xs text-ink-muted">Registered {formatDate(patient.createdAt)}</p>
                  </div>
                  {!patient.hasInsurance && <StatusBadge tone="warning">No insurance</StatusBadge>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Insurance verification" description="Primary policies on file, by eligibility status.">
          {!insuranceTotal ? (
            <p className="text-sm text-ink-muted">No insurance policies on file yet.</p>
          ) : (
            <ul className="space-y-2">
              {(Object.entries(summary.insuranceVerification) as Array<[EligibilityStatus, number]>).map(([key, count]) => (
                <li key={key} className="flex items-center justify-between text-sm">
                  <StatusBadge tone={ELIGIBILITY[key].tone}>{ELIGIBILITY[key].label}</StatusBadge>
                  <span className="font-semibold text-ink">{count}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs text-ink-muted">
            Automatic eligibility checks need a payer connection, which isn&apos;t configured yet. Nothing is shown as verified without an actual result.
          </p>
        </Card>
      </div>
      <div className="flex justify-end"><SeeAll href="/dashboard/patients">Go to patients</SeeAll></div>
    </div>
  );
}

/** Follow-ups clinicians requested that still need a visit booked, overdue first. */
function FollowUpsToBook() {
  const [rows, setRows] = useState<FollowUp[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listFollowUps({ status: ["OPEN"] })
      .then((result) => !cancelled && setRows(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Follow-ups could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  const shown = rows?.slice(0, 5) ?? [];
  return (
    <Card
      title="Follow-ups to book"
      description={rows ? `${rows.length} requested by clinicians${rows.some((row) => row.overdue) ? ` · ${rows.filter((row) => row.overdue).length} overdue` : ""}` : undefined}
      actions={<SeeAll href="/dashboard/follow-ups">All follow-ups</SeeAll>}
    >
      {error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : !rows ? (
        <p className="text-sm text-ink-muted">Loading…</p>
      ) : !rows.length ? (
        <p className="text-sm text-ink-muted">No follow-up visits waiting to be booked.</p>
      ) : (
        <ul className="divide-y divide-line">
          {shown.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="font-semibold text-ink">{row.patient.firstName} {row.patient.lastName}</p>
                <p className="truncate text-xs text-ink-muted">{row.reason} · {row.provider.fullName} · due {formatDate(row.dueDate, { utc: true })}</p>
              </div>
              {row.overdue && <StatusBadge tone="danger">Overdue</StatusBadge>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
