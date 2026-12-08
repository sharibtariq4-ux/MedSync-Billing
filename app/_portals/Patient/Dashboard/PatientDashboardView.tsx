// Patient portal › Dashboard
// Part of this tab: The Patient dashboard: next visit, profile checklist, insurance and a link to the patient's record.
"use client";

import Link from "next/link";
import { CalendarPlus, CheckCircle2, Circle, MapPin } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Card from "@/app/components/ui/Card";
import StatusBadge from "@/app/components/ui/StatusBadge";
import type { PatientSummary } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { APPOINTMENT_STATUS, ELIGIBILITY, formatDate, VISIT_TYPE_LABEL } from "@/app/lib/labels";
import { formatDateTimeIn } from "@/app/lib/zoned-time";
import { DashboardState, SeeAll, useDashboardSummary } from "@/app/_portals/Shared/components/dashboards/shared";

export default function PatientDashboard() {
  const { user } = useAuth();
  const { summary, error, refresh } = useDashboardSummary<PatientSummary>();
  const timeZone = user.organization.timezone;
  if (!summary) return <DashboardState error={error} loading={!summary} onRetry={() => void refresh()} />;

  if (!summary.patient) {
    return (
      <Alert tone="warning" title="Your portal account isn't linked to a patient record yet">
        Contact {user.organization.name} so the front desk can link your account. Then your visits and records will appear here.
      </Alert>
    );
  }

  const [next, ...later] = summary.upcoming ?? [];
  const checklist = summary.profileChecklist ?? [];
  const done = checklist.filter((item) => item.done).length;

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="space-y-6 xl:col-span-2">
        <Card title="Your next visit" actions={<SeeAll href="/dashboard/appointments">All appointments</SeeAll>}>
          {next ? (
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xl font-bold text-ink">{formatDateTimeIn(next.startsAt, timeZone)}</p>
                <p className="mt-1 text-sm text-ink-muted">{next.provider.fullName} · {next.provider.specialty} · {VISIT_TYPE_LABEL[next.visitType]}</p>
                {next.location && <p className="mt-1 flex items-center gap-1 text-sm text-ink-muted"><MapPin className="size-4" aria-hidden="true" /> {next.location}</p>}
              </div>
              <StatusBadge tone={APPOINTMENT_STATUS[next.status].tone}>{APPOINTMENT_STATUS[next.status].label}</StatusBadge>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-sm text-ink-muted">You have no upcoming visits.</p>
              <Link href="/dashboard/appointments" className="inline-flex items-center gap-2 rounded-xl bg-navy px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-deep">
                <CalendarPlus className="size-4" aria-hidden="true" /> Book an appointment
              </Link>
            </div>
          )}
          {later.length > 0 && (
            <ul className="mt-5 divide-y divide-line border-t border-line">
              {later.map((appointment) => (
                <li key={appointment.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <span className="text-ink">{formatDateTimeIn(appointment.startsAt, timeZone)} · {appointment.provider.fullName}</span>
                  <StatusBadge tone={APPOINTMENT_STATUS[appointment.status].tone}>{APPOINTMENT_STATUS[appointment.status].label}</StatusBadge>
                </li>
              ))}
            </ul>
          )}
          {summary.lastVisit && (
            <p className="mt-4 text-xs text-ink-muted">Last visit: {formatDate(summary.lastVisit.startsAt)} with {summary.lastVisit.provider.fullName}</p>
          )}
        </Card>

        <Alert tone="warning" title="In a medical emergency, call 911">
          This portal isn&apos;t monitored for urgent needs. For symptoms that worry you, contact your care team or go to the nearest emergency room.
        </Alert>
      </div>

      <div className="space-y-6">
        <Card title="Complete your profile" description={`${done} of ${checklist.length} done`} actions={<SeeAll href="/dashboard/profile">Update</SeeAll>}>
          <div className="mb-4 h-2 overflow-hidden rounded-full bg-surface-muted" aria-hidden="true">
            <div className="h-full rounded-full bg-linear-to-r from-teal to-brand-blue" style={{ width: `${checklist.length ? (done / checklist.length) * 100 : 0}%` }} />
          </div>
          <ul className="space-y-2 text-sm">
            {checklist.map((item) => (
              <li key={item.key} className="flex items-center gap-2">
                {item.done
                  ? <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />
                  : <Circle className="size-4 text-ink-muted" aria-hidden="true" />}
                <span className={item.done ? "text-ink-muted line-through" : "text-ink"}>{item.label}</span>
                <span className="sr-only">{item.done ? "(done)" : "(missing)"}</span>
              </li>
            ))}
          </ul>
          {checklist.some((item) => item.key === "insurance" && !item.done) && (
            <p className="mt-3 text-xs text-ink-muted">To add insurance, bring your card to your visit or contact the front desk.</p>
          )}
        </Card>

        <Card title="Insurance">
          {summary.insurance ? (
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-ink">{summary.insurance.payerName}</span>
              <StatusBadge tone={ELIGIBILITY[summary.insurance.eligibilityStatus].tone}>{ELIGIBILITY[summary.insurance.eligibilityStatus].label}</StatusBadge>
            </div>
          ) : (
            <p className="text-sm text-ink-muted">No insurance on file.</p>
          )}
        </Card>

        <Card title="Your record" actions={<SeeAll href={`/dashboard/patients/${summary.patient.id}`}>Open</SeeAll>}>
          <p className="text-sm text-ink-muted">
            {summary.unreadNotifications
              ? `You have ${summary.unreadNotifications} unread ${summary.unreadNotifications === 1 ? "notification" : "notifications"}.`
              : "You're all caught up on notifications."}
          </p>
        </Card>
      </div>
    </div>
  );
}
