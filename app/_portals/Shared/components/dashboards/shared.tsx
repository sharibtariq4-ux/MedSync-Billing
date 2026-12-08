// Shared by several portals › shared parts › dashboards
// Part of this tab: Building blocks for every portal dashboard: summary loading, stat tiles, "View all" links and today's schedule.
"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { getDashboardSummary, listAppointments, type Appointment, type DashboardSummary } from "@/app/lib/api-client";
import { APPOINTMENT_STATUS, VISIT_TYPE_LABEL } from "@/app/lib/labels";
import { formatTime, todayIn, zonedDayRange } from "@/app/lib/zoned-time";
import { StatusActions } from "@/app/_portals/Shared/Appointments/AppointmentDetails";

/** Loads the role summary and refreshes it every minute while the tab is visible. */
export function useDashboardSummary<T extends DashboardSummary>() {
  const [summary, setSummary] = useState<T | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      setSummary(await getDashboardSummary<T>());
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Your dashboard could not be loaded.");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      getDashboardSummary<T>()
        .then((result) => {
          if (!cancelled) {
            setSummary(result);
            setError("");
          }
        })
        .catch((loadError: unknown) => {
          if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Your dashboard could not be loaded.");
        });
    };
    tick();
    const timer = window.setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  return { summary, error, refresh };
}

export function DashboardState({ error, loading, onRetry }: { error: string; loading: boolean; onRetry: () => void }) {
  if (error) {
    return <Alert tone="error" title="Dashboard unavailable" action={<Button size="sm" variant="secondary" onClick={onRetry}>Retry</Button>}>{error}</Alert>;
  }
  if (loading) return <p role="status" className="flex items-center gap-2 text-sm text-ink-muted"><Spinner size="sm" /> Loading your dashboard…</p>;
  return null;
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{children}</div>;
}

export function Stat({
  label,
  value,
  hint,
  href,
  tone = "default",
}: {
  label: string;
  value: number | string;
  hint?: string;
  href?: string;
  tone?: "default" | "attention";
}) {
  const body = (
    <>
      <p className="text-sm font-medium text-ink-muted">{label}</p>
      <p className={`mt-2 text-3xl font-bold tracking-tight ${tone === "attention" && Number(value) > 0 ? "text-amber-600 dark:text-amber-400" : "text-ink"}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-muted">{hint}</p>}
    </>
  );
  const className = "block rounded-2xl border border-line bg-surface p-5 shadow-(--medsync-shadow)";
  return href ? (
    <Link href={href} className={`${className} transition hover:-translate-y-0.5 hover:border-brand-blue/30`}>{body}</Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

export function SeeAll({ href, children = "View all" }: { href: string; children?: ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-blue hover:text-teal">
      {children} <ArrowRight className="size-3.5" aria-hidden="true" />
    </Link>
  );
}

/**
 * Today's appointments with the caller's allowed actions inline. Uses the
 * appointments API (not the summary) so actions reflect server permissions.
 */
export function TodaySchedule({
  timeZone,
  title = "Today's schedule",
  onChanged,
  showProvider = true,
  emptyHint,
}: {
  timeZone: string;
  title?: string;
  onChanged?: () => void;
  showProvider?: boolean;
  emptyHint?: string;
}) {
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const { start, end } = zonedDayRange(todayIn(timeZone), timeZone);
    listAppointments({ from: start.toISOString(), to: end.toISOString() })
      .then((list) => {
        if (!cancelled) setItems(list);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Today's schedule could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [timeZone]);

  return (
    <Card title={title} actions={<SeeAll href="/dashboard/appointments">Open schedule</SeeAll>}>
      {error && <Alert tone="error">{error}</Alert>}
      {!items && !error && <p role="status" className="flex items-center gap-2 text-sm text-ink-muted"><Spinner size="sm" /> Loading…</p>}
      {items && !items.length && <EmptyState title="Nothing scheduled today" description={emptyHint} />}
      {items && items.length > 0 && (
        <ul className="divide-y divide-line">
          {items.map((appointment) => {
            const status = APPOINTMENT_STATUS[appointment.status];
            return (
              <li key={appointment.id} className="flex flex-col gap-2 py-3 md:flex-row md:items-center">
                <span className="w-20 shrink-0 text-sm font-semibold text-ink">{formatTime(appointment.startsAt, timeZone)}</span>
                <div className="min-w-0 flex-1">
                  <Link href={`/dashboard/patients/${appointment.patient.id}`} className="font-semibold text-ink hover:text-brand-blue">
                    {appointment.patient.firstName} {appointment.patient.lastName}
                  </Link>
                  <p className="truncate text-xs text-ink-muted">
                    {VISIT_TYPE_LABEL[appointment.visitType]}{showProvider ? ` · ${appointment.provider.fullName}` : ""}{appointment.reason ? ` · ${appointment.reason}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                  <StatusActions
                    appointment={appointment}
                    compact
                    onChanged={(updated) => {
                      setItems((current) => current?.map((item) => (item.id === updated.id ? updated : item)) ?? null);
                      onChanged?.();
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
