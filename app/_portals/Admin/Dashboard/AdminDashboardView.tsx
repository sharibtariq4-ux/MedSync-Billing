// Admin portal › Dashboard
// Part of this tab: The Admin dashboard: today's appointments by status, items that need attention and recent activity.
"use client";

import Card from "@/app/components/ui/Card";
import StatusBadge from "@/app/components/ui/StatusBadge";
import type { AdminSummary, AppointmentStatus } from "@/app/lib/api-client";
import { APPOINTMENT_STATUS, formatDateTime, humanizeAction, personName } from "@/app/lib/labels";
import { ROLE_LABELS, type ApiRole } from "@/app/lib/roles";
import { DashboardState, SeeAll, Stat, StatGrid, useDashboardSummary } from "@/app/_portals/Shared/components/dashboards/shared";
import SignUpsCard from "@/app/_portals/Shared/components/dashboards/SignUpsCard";

export default function AdminDashboard() {
  const { summary, error, refresh } = useDashboardSummary<AdminSummary>();
  if (!summary) return <DashboardState error={error} loading={!summary} onRetry={() => void refresh()} />;

  const staff = (Object.entries(summary.users.activeByRole) as Array<[ApiRole, number]>).filter(([role]) => role !== "PATIENT");
  const staffTotal = staff.reduce((sum, [, count]) => sum + count, 0);
  const today = summary.appointments.todayByStatus;
  const todayTotal = Object.values(today).reduce((sum, count) => sum + (count ?? 0), 0);

  return (
    <div className="space-y-6">
      <SignUpsCard />
      <StatGrid>
        <Stat label="Active staff" value={staffTotal} hint={staff.map(([role, count]) => `${count} ${ROLE_LABELS[role].toLowerCase()}`).join(" · ") || "No staff yet"} href="/dashboard/admin/users" />
        <Stat label="Active patients" value={summary.patients.active} hint={`${summary.patients.newLast7Days} new this week · ${summary.patients.withPortalAccount} with portal access`} href="/dashboard/patients" />
        <Stat label="Appointments today" value={todayTotal} hint={`${today.COMPLETED ?? 0} completed · ${summary.appointments.upcomingNext7Days} in the next 7 days`} href="/dashboard/appointments" />
        <Stat label="Pending invitations" value={summary.users.pendingInvitations} hint="Waiting to be accepted" href="/dashboard/admin/users" tone="attention" />
      </StatGrid>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="Today by status" className="xl:col-span-1">
          {todayTotal === 0 ? (
            <p className="text-sm text-ink-muted">No appointments today.</p>
          ) : (
            <ul className="space-y-3">
              {(Object.keys(APPOINTMENT_STATUS) as AppointmentStatus[]).filter((status) => today[status]).map((status) => (
                <li key={status}>
                  <div className="flex items-center justify-between text-sm">
                    <StatusBadge tone={APPOINTMENT_STATUS[status].tone}>{APPOINTMENT_STATUS[status].label}</StatusBadge>
                    <span className="font-semibold text-ink">{today[status]}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-muted" aria-hidden="true">
                    <div className="h-full rounded-full bg-brand-blue" style={{ width: `${((today[status] ?? 0) / todayTotal) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Needs attention" className="xl:col-span-1">
          <ul className="space-y-3 text-sm">
            <Attention count={summary.providers.licenseNotVerified} href="/dashboard/providers" label="provider licenses not verified" />
            <Attention count={summary.providers.notLinkedToAccount} href="/dashboard/providers" label="providers without a linked account" />
            <Attention count={summary.users.inactive} href="/dashboard/admin/users" label="deactivated accounts" neutral />
            <Attention count={summary.security.failedSignInsLast24h} href="/dashboard/admin/audit-logs" label="failed sign-ins in the last 24 hours" />
          </ul>
        </Card>

        <Card title="Recent activity" actions={<SeeAll href="/dashboard/admin/audit-logs">Audit log</SeeAll>} className="xl:col-span-1">
          {!summary.recentActivity.length ? (
            <p className="text-sm text-ink-muted">No activity recorded yet.</p>
          ) : (
            <ul className="space-y-3">
              {summary.recentActivity.map((event) => (
                <li key={event.id} className="text-sm">
                  <p className="font-medium text-ink">{humanizeAction(event.action)}</p>
                  <p className="text-xs text-ink-muted">{event.actor ? personName(event.actor) : "System"} · {formatDateTime(event.createdAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function Attention({ count, label, href, neutral }: { count: number; label: string; href: string; neutral?: boolean }) {
  return (
    <li className="flex items-center justify-between gap-3">
      <span className="text-ink"><strong className={count && !neutral ? "text-amber-600 dark:text-amber-400" : ""}>{count}</strong> {label}</span>
      {count > 0 && <SeeAll href={href}>Review</SeeAll>}
    </li>
  );
}
