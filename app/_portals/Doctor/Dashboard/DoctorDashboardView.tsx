// Doctor portal › Dashboard
// Part of this tab: The Doctor dashboard: next patient, waiting room, provider profile and notes waiting to be signed.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Card from "@/app/components/ui/Card";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { getDocumentationAttention, type DocumentationAttention, type DoctorSummary } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { APPOINTMENT_STATUS, LICENSE, VISIT_TYPE_LABEL } from "@/app/lib/labels";
import { formatDateTimeIn, formatTime } from "@/app/lib/zoned-time";
import { DashboardState, SeeAll, Stat, StatGrid, TodaySchedule, useDashboardSummary } from "@/app/_portals/Shared/components/dashboards/shared";

export default function DoctorDashboard() {
  const { user } = useAuth();
  const { summary, error, refresh } = useDashboardSummary<DoctorSummary>();
  const timeZone = user.organization.timezone;
  if (!summary) return <DashboardState error={error} loading={!summary} onRetry={() => void refresh()} />;

  if (!summary.provider || !summary.today) {
    return (
      <Alert tone="info" title="Your account isn't linked to a provider record yet">
        Ask your administrator to link your account on the Providers page. Your schedule, waiting room and patients appear here once it is.
      </Alert>
    );
  }

  const next = summary.nextAppointment;
  const license = LICENSE[summary.provider.licenseVerification];

  return (
    <div className="space-y-6">
      <StatGrid>
        <Stat label="Today's patients" value={summary.today.schedule.filter((row) => row.status !== "CANCELLED").length} hint={`${summary.today.completed} completed`} href="/dashboard/appointments" />
        <Stat label="Waiting room" value={summary.today.waiting.length} hint={summary.today.inProgress.length ? `${summary.today.inProgress.length} in progress` : "Checked in and waiting"} tone="attention" />
        <Stat label="Next 7 days" value={summary.upcomingNext7Days ?? 0} hint="Booked appointments" href="/dashboard/appointments" />
        <Stat label="Patients seen" value={summary.patientsSeenLast30Days ?? 0} hint="Last 30 days" />
      </StatGrid>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <TodaySchedule timeZone={timeZone} showProvider={false} onChanged={() => void refresh()} emptyHint="Your open times are bookable by the front desk and patients." />
        </div>
        <div className="space-y-6">
          <DocumentationCard />
          <Card title="Up next">
            {next ? (
              <div>
                <Link href={`/dashboard/patients/${next.patient.id}`} className="text-lg font-semibold text-ink hover:text-brand-blue">
                  {next.patient.firstName} {next.patient.lastName}
                </Link>
                <p className="mt-1 text-sm text-ink-muted">{formatDateTimeIn(next.startsAt, timeZone)} – {formatTime(next.endsAt, timeZone)}</p>
                <p className="text-sm text-ink-muted">{VISIT_TYPE_LABEL[next.visitType]}{next.reason ? ` · ${next.reason}` : ""}</p>
                <div className="mt-3"><StatusBadge tone={APPOINTMENT_STATUS[next.status].tone}>{APPOINTMENT_STATUS[next.status].label}</StatusBadge></div>
              </div>
            ) : (
              <p className="text-sm text-ink-muted">No upcoming appointments.</p>
            )}
          </Card>

          <Card title="Waiting room">
            {!summary.today.waiting.length ? (
              <p className="text-sm text-ink-muted">No one is waiting.</p>
            ) : (
              <ul className="space-y-3">
                {summary.today.waiting.map((row) => (
                  <li key={row.id} className="text-sm">
                    <p className="font-semibold text-ink">{row.patient.firstName} {row.patient.lastName}</p>
                    <p className="text-xs text-ink-muted">
                      {formatTime(row.startsAt, timeZone)} visit · arrived {row.checkedInAt ? formatTime(row.checkedInAt, timeZone) : "—"}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Your provider profile" actions={<SeeAll href="/dashboard/providers">Working hours</SeeAll>}>
            <p className="text-sm text-ink">{summary.provider.fullName} · {summary.provider.specialty}</p>
            <div className="mt-2"><StatusBadge tone={license.tone}>License: {license.label}</StatusBadge></div>
          </Card>
        </div>
      </div>

    </div>
  );
}

/** Incomplete documentation from the encounters API: visits without notes, late drafts, billing's questions. */
function DocumentationCard() {
  const [attention, setAttention] = useState<DocumentationAttention | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getDocumentationAttention()
      .then((result) => !cancelled && setAttention(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Documentation status could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  const rows = attention
    ? [
        { label: "Visits without a note", count: attention.undocumentedVisits.length },
        { label: "Drafts unsigned over 24 hours", count: attention.drafts.filter((draft) => draft.late).length },
        { label: "Unsigned drafts", count: attention.drafts.length },
        { label: "Questions from billing", count: attention.openQueries.length },
      ]
    : [];
  const outstanding = rows.some((row) => row.count > 0);

  return (
    <Card title="Documentation" actions={<SeeAll href="/dashboard/encounters">Encounters</SeeAll>}>
      {error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : !attention ? (
        <p className="text-sm text-ink-muted">Loading…</p>
      ) : !outstanding ? (
        <p className="text-sm text-ink-muted">Your documentation is up to date.</p>
      ) : (
        <ul className="space-y-2">
          {rows.filter((row) => row.count > 0).map((row) => (
            <li key={row.label} className="flex items-center justify-between text-sm">
              <span className="text-ink">{row.label}</span>
              <StatusBadge tone="warning">{row.count}</StatusBadge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
