// Shared by several portals › My Work · route /dashboard/work
// Page: Everything that needs doing in the user's workspace, most urgent first.
"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, RefreshCw } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import EmptyState from "@/app/components/ui/EmptyState";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { getMyWork, type WorkItem, type WorkList, type WorkPriority } from "@/app/lib/api-client";
import { formatMoney } from "@/app/lib/labels";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

type Filter = "all" | "mine" | "high";
const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: "all", label: "Everything" },
  { key: "mine", label: "Assigned to me" },
  { key: "high", label: "High priority" },
];

const PRIORITY: Record<WorkPriority, { label: string; tone: "danger" | "warning" | "neutral" }> = {
  high: { label: "High", tone: "danger" },
  medium: { label: "Medium", tone: "warning" },
  low: { label: "Low", tone: "neutral" },
};

function due(item: WorkItem, timeZone: string): string | null {
  if (!item.dueAt) return null;
  const at = new Date(item.dueAt);
  const days = Math.round((at.getTime() - Date.now()) / 86_400_000);
  const date = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" }).format(at);
  if (days < 0) return `Overdue · ${date}`;
  if (days === 0) return `Due today · ${new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(at)}`;
  return `Due in ${days} day${days === 1 ? "" : "s"} · ${date}`;
}

/** Everything that needs doing in the user's workspace, most urgent first. */
export default function MyWorkPage() {
  const [work, setWork] = useState<WorkList | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [queue, setQueue] = useState<string>("all");
  const [loading, setLoading] = useState(false);

  const fetchWork = useCallback(
    () =>
      getMyWork()
        .then((result) => {
          setWork(result);
          setError("");
        })
        .catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Your work list could not be loaded.")),
    [],
  );

  useEffect(() => {
    void fetchWork();
  }, [fetchWork]);

  const load = () => {
    setLoading(true);
    void fetchWork().finally(() => setLoading(false));
  };

  const queues = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of work?.items ?? []) counts.set(item.queue, (counts.get(item.queue) ?? 0) + 1);
    return [...counts.entries()];
  }, [work]);

  const items = (work?.items ?? []).filter(
    (item) => (filter === "all" || (filter === "mine" ? item.assignedToMe : item.priority === "high")) && (queue === "all" || item.queue === queue),
  );

  return (
    <>
      <PageHeader
        title="My work"
        description="What needs doing in your workspace, most urgent first: by priority, then deadline, then amount. Built live from your records."
        actions={<Button variant="secondary" icon={<RefreshCw className="size-4" />} onClick={load} loading={loading} loadingLabel="Refreshing">Refresh</Button>}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}

      {work && (
        <div className="mb-6 grid gap-3 sm:grid-cols-3">
          {[
            { label: "To do", value: work.counts.total },
            { label: "High priority", value: work.counts.high },
            { label: "Assigned to me", value: work.counts.assignedToMe },
          ].map((stat) => (
            <div key={stat.label} className="medsync-card rounded-2xl border border-line bg-surface p-4 shadow-(--medsync-shadow)">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{stat.label}</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{stat.value}</p>
            </div>
          ))}
        </div>
      )}

      <Card actions={<SegmentedTabs label="Filter work" value={filter} options={FILTERS} onChange={setFilter} />}>
        {queues.length > 1 && (
          <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Work type">
            {[["all", work?.items.length ?? 0] as [string, number], ...queues].map(([name, count]) => (
              <button
                key={name}
                type="button"
                aria-pressed={queue === name}
                onClick={() => setQueue(name)}
                className={`rounded-full border px-3 py-1.5 text-sm transition ${queue === name ? "border-brand-blue bg-brand-blue/10 font-semibold text-ink" : "border-line text-ink-muted hover:text-ink"}`}
              >
                {name === "all" ? "All types" : name} <span className="tabular-nums">({count})</span>
              </button>
            ))}
          </div>
        )}

        {!work ? (
          error ? null : <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading your work" /></div>
        ) : items.length === 0 ? (
          <EmptyState
            title={work.items.length ? "Nothing matches this filter" : "You're all caught up"}
            description={work.items.length ? "Try another filter." : "Nothing in your workspace needs attention right now."}
          />
        ) : (
          <ul className="divide-y divide-line">
            {items.map((item) => {
              const dueLabel = work ? due(item, work.timeZone) : null;
              return (
                <li key={item.id}>
                  <Link href={item.href} className="group flex items-start gap-4 rounded-xl px-2 py-3.5 transition hover:bg-surface-muted/70">
                    <span className="mt-0.5 w-16 shrink-0"><StatusBadge tone={PRIORITY[item.priority].tone}>{PRIORITY[item.priority].label}</StatusBadge></span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-ink group-hover:text-brand-blue">{item.title}</span>
                      <span className="mt-0.5 block text-sm text-ink-muted">{item.detail}</span>
                      <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-muted">
                        <span>{item.queue}</span>
                        {dueLabel && <span className={dueLabel.startsWith("Overdue") ? "font-semibold text-red-600" : ""}>{dueLabel}</span>}
                        {item.amount && <span>{formatMoney(item.amount)}</span>}
                        {item.assignedToMe ? <span className="font-semibold text-brand-blue">Assigned to you</span> : item.assignee ? <span>Assigned to {item.assignee}</span> : null}
                      </span>
                    </span>
                    <ArrowRight className="mt-1 size-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand-blue" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
