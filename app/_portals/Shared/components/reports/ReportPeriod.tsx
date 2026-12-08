// Shared by several portals › shared parts › reports
// Part of this tab: The report period picker (30 days, 90 days, year to date or custom) and the rate cell used in reports.
"use client";

import { useState, type ReactNode } from "react";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import { inlineFieldClass } from "@/app/components/ui/TextField";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { addDays, todayIn } from "@/app/lib/zoned-time";

export type Preset = "30" | "90" | "ytd" | "custom";
export type Period = { from: string; to: string };

function rangeFor(preset: Preset, today: string): Period {
  if (preset === "ytd") return { from: `${today.slice(0, 4)}-01-01`, to: today };
  return { from: addDays(today, preset === "90" ? -89 : -29), to: today };
}

/** The period every report shares: last 30 or 90 days, year to date, or custom dates. */
export function useReportPeriod(initial: Preset = "90") {
  const { user } = useAuth();
  const today = todayIn(user.organization.timezone);
  const [preset, setPreset] = useState<Preset>(initial);
  const [period, setPeriod] = useState<Period>(() => rangeFor(initial, today));
  const choose = (next: Preset) => {
    setPreset(next);
    if (next !== "custom") setPeriod(rangeFor(next, today));
  };
  return { today, preset, period, choose, setPeriod };
}

export function ReportPeriodPicker({ state, actions }: { state: ReturnType<typeof useReportPeriod>; actions?: ReactNode }) {
  const { today, preset, period, choose, setPeriod } = state;
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
      <div className="flex flex-wrap items-end gap-3">
        <SegmentedTabs
          label="Report period"
          value={preset}
          options={[{ key: "30", label: "Last 30 days" }, { key: "90", label: "Last 90 days" }, { key: "ytd", label: "Year to date" }, { key: "custom", label: "Custom" }]}
          onChange={choose}
        />
        {preset === "custom" && (
          <div className="flex items-center gap-2 text-sm">
            <input aria-label="From" type="date" max={period.to} className={`${inlineFieldClass} py-2`} value={period.from} onChange={(event) => event.target.value && setPeriod({ ...period, from: event.target.value })} />
            <span className="text-ink-muted">to</span>
            <input aria-label="To" type="date" min={period.from} max={today} className={`${inlineFieldClass} py-2`} value={period.to} onChange={(event) => event.target.value && setPeriod({ ...period, to: event.target.value })} />
          </div>
        )}
      </div>
      {actions}
    </div>
  );
}

/** A rate (percent, one decimal) with its counts; a dash when there is nothing to divide by. */
export function RateCell({ value, of, minimum = 5 }: { value: number | null; of: number; minimum?: number }) {
  if (value === null) return <span className="text-ink-muted">—</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <span className="tabular-nums text-ink">{value.toFixed(1)}%</span>
      {of < minimum && <span className="text-xs text-ink-muted" title={`Based on fewer than ${minimum}`}>(few)</span>}
    </span>
  );
}
