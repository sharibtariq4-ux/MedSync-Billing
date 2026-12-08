// Biller portal › Denials › Insights
// Part of this tab: The charts on the denial insights page: the denial trend and denials by category.
"use client";

import { useState } from "react";
import type { DenialInsights } from "@/app/lib/api-client";
import { formatMoney } from "@/app/lib/labels";

export const percent = (value: number | null, digits = 0) => (value === null ? "—" : `${(value * 100).toFixed(digits)}%`);

function monthLabel(month: string, style: "short" | "long" = "short") {
  const [year, index] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { month: style, year: style === "long" ? "numeric" : "2-digit", timeZone: "UTC" }).format(new Date(Date.UTC(year, index - 1, 1)));
}

/**
 * Monthly denial rate as columns: one series, one axis. Submitted and denied
 * counts live in the tooltip and the table view, never on a second scale.
 */
export function TrendChart({ trend }: { trend: DenialInsights["trend"] }) {
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const peak = Math.max(0, ...trend.map((month) => month.rate ?? 0));
  // Round the top of the scale up to the next 10%, at least 10%.
  const top = Math.max(0.1, Math.ceil(peak * 10) / 10);
  const ticks = [0, top / 2, top];
  const peakIndex = trend.findIndex((month) => month.rate !== null && month.rate === peak && peak > 0);
  const height = 180;

  return (
    <div>
      <div className="mb-3 flex justify-end">
        <button type="button" onClick={() => setAsTable((value) => !value)} className="text-sm font-semibold text-brand-blue hover:text-teal">
          {asTable ? "Show chart" : "Show as table"}
        </button>
      </div>
      {asTable ? (
        <div className="-mx-5 overflow-x-auto sm:-mx-6">
          <table className="w-full min-w-[420px] text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                <th scope="col" className="px-5 py-2 font-semibold sm:px-6">Month submitted</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Submitted</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Denied</th>
                <th scope="col" className="px-5 py-2 text-right font-semibold sm:px-6">Denial rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {trend.map((month) => (
                <tr key={month.month}>
                  <td className="px-5 py-2 text-ink sm:px-6">{monthLabel(month.month, "long")}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">{month.submitted}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">{month.denied}</td>
                  <td className="px-5 py-2 text-right tabular-nums text-ink sm:px-6">{percent(month.rate, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex gap-3">
          {/* Y axis labels */}
          <div className="relative w-10 shrink-0 text-right text-xs tabular-nums text-ink-muted" style={{ height }} aria-hidden="true">
            {ticks.map((tick) => (
              <span key={tick} className="absolute right-0 -translate-y-1/2" style={{ top: height - (tick / top) * height }}>
                {percent(tick)}
              </span>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="relative" style={{ height }} role="list" aria-label="Denial rate by month submitted">
              {ticks.map((tick) => (
                <div key={tick} className="absolute inset-x-0 border-t border-line" style={{ top: height - (tick / top) * height }} aria-hidden="true" />
              ))}
              <div className="absolute inset-0 flex items-end">
                {trend.map((month, index) => {
                  const barHeight = month.rate ? Math.max(2, (month.rate / top) * height) : 0;
                  const description = month.submitted
                    ? `${monthLabel(month.month, "long")}: ${percent(month.rate, 1)} denied (${month.denied} of ${month.submitted} claims)`
                    : `${monthLabel(month.month, "long")}: no claims submitted`;
                  return (
                    <div
                      key={month.month}
                      role="listitem"
                      tabIndex={0}
                      aria-label={description}
                      onPointerEnter={() => setActive(index)}
                      onPointerLeave={() => setActive((current) => (current === index ? null : current))}
                      onFocus={() => setActive(index)}
                      onBlur={() => setActive((current) => (current === index ? null : current))}
                      className="relative flex h-full flex-1 items-end justify-center outline-none focus-visible:bg-surface-muted"
                    >
                      {index === peakIndex && (
                        <span className="absolute text-xs font-semibold tabular-nums text-ink" style={{ bottom: barHeight + 4 }}>
                          {percent(month.rate)}
                        </span>
                      )}
                      <span
                        className="block w-full max-w-6 rounded-t-[4px] transition-opacity"
                        style={{
                          height: barHeight,
                          marginInline: 1,
                          background: "var(--medsync-action)",
                          opacity: active === null || active === index ? 1 : 0.55,
                        }}
                      />
                      {active === index && (
                        <span
                          role="tooltip"
                          className="pointer-events-none absolute z-10 w-max max-w-48 -translate-x-1/2 rounded-lg border border-line bg-surface px-3 py-2 text-left text-xs shadow-lg"
                          style={{ bottom: Math.min(height - 40, barHeight + 8), left: "50%" }}
                        >
                          <span className="block text-sm font-semibold tabular-nums text-ink">{month.submitted ? percent(month.rate, 1) : "No claims"}</span>
                          <span className="block text-ink-muted">{monthLabel(month.month, "long")}</span>
                          {month.submitted > 0 && <span className="block text-ink-muted">{month.denied} denied of {month.submitted} submitted</span>}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="mt-2 flex text-[11px] text-ink-muted" aria-hidden="true">
              {trend.map((month, index) => (
                <span key={month.month} className="flex-1 truncate text-center">
                  {trend.length <= 12 || index % 2 === 0 ? monthLabel(month.month) : ""}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Horizontal bars, one hue: identity is the row label, magnitude the length. */
export function CategoryBars({ rows }: { rows: DenialInsights["byCategory"] }) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li key={row.category} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] items-center gap-3 text-sm sm:grid-cols-[11rem_minmax(0,1fr)]">
          <span className="truncate text-ink">{row.label}</span>
          <span className="flex min-w-0 items-center gap-2" title={`${row.label}: ${row.count} denial${row.count === 1 ? "" : "s"}, ${formatMoney(row.amount)}`}>
            <span className="h-3 rounded-r-[4px]" style={{ width: `${(row.count / max) * 100}%`, minWidth: 2, background: "var(--medsync-action)" }} aria-hidden="true" />
            <span className="shrink-0 tabular-nums text-ink">{row.count}</span>
            <span className="shrink-0 tabular-nums text-ink-muted">{formatMoney(row.amount)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
