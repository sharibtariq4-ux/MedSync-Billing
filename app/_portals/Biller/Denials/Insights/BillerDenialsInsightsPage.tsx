// Biller portal › Denials › Insights · route /dashboard/billing/denials/insights
// Page: Where denials come from, what they cost, and how appeals go.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Card from "@/app/components/ui/Card";
import EmptyState from "@/app/components/ui/EmptyState";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { inlineFieldClass } from "@/app/components/ui/TextField";
import { getDenialInsights, type DenialInsights, type DenialRateRow } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatMoney } from "@/app/lib/labels";
import { todayIn } from "@/app/lib/zoned-time";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import { CategoryBars, percent, TrendChart } from "@/app/_portals/Biller/Denials/Insights/InsightsCharts";

type Preset = "3" | "6" | "12" | "custom";
const PRESETS: Array<{ key: Preset; label: string }> = [
  { key: "3", label: "3 months" },
  { key: "6", label: "6 months" },
  { key: "12", label: "12 months" },
  { key: "custom", label: "Custom" },
];

type Breakdown = "payer" | "code" | "clinician";
const BREAKDOWNS: Array<{ key: Breakdown; label: string }> = [
  { key: "payer", label: "By payer" },
  { key: "code", label: "By service code" },
  { key: "clinician", label: "By clinician" },
];

/** A rate over fewer claims than this is shown as a count only. */
const MIN_FOR_RATE = 5;

function monthsBefore(date: string, months: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCMonth(value.getUTCMonth() - months);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

function Tile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="medsync-card rounded-2xl border border-line bg-surface p-4 shadow-(--medsync-shadow)">
      <p className="text-sm text-ink-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-ink">{value}</p>
      {detail && <p className="mt-0.5 text-xs text-ink-muted">{detail}</p>}
    </div>
  );
}

function RateTable({ rows, keyLabel }: { rows: DenialRateRow[]; keyLabel: string }) {
  if (!rows.length) return <p className="text-sm text-ink-muted">No claims were submitted in this period.</p>;
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table className="w-full min-w-[480px] text-left text-sm">
        <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
          <tr>
            <th scope="col" className="px-5 py-2 font-semibold sm:px-6">{keyLabel}</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Claims submitted</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">With a denial</th>
            <th scope="col" className="px-5 py-2 text-right font-semibold sm:px-6">Denial rate</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={row.key}>
              <td className="px-5 py-2.5 text-ink sm:px-6">{row.key}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-ink">{row.submitted}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-ink">{row.denied}</td>
              <td className="px-5 py-2.5 text-right tabular-nums text-ink sm:px-6">
                {row.submitted >= MIN_FOR_RATE ? percent(row.rate, 1) : <span className="text-ink-muted" title={`Fewer than ${MIN_FOR_RATE} claims`}>—</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 px-5 text-xs text-ink-muted sm:px-6">Rates appear once at least {MIN_FOR_RATE} claims were submitted.</p>
    </div>
  );
}

/** Where denials come from, what they cost, and how appeals go. */
export default function DenialInsightsPage() {
  const { user } = useAuth();
  const today = todayIn(user.organization.timezone);
  const [preset, setPreset] = useState<Preset>("12");
  const [custom, setCustom] = useState({ from: monthsBefore(today, 12), to: today });
  const [breakdown, setBreakdown] = useState<Breakdown>("payer");
  const [data, setData] = useState<DenialInsights | null>(null);
  const [error, setError] = useState("");

  const period = preset === "custom" ? custom : { from: monthsBefore(today, Number(preset)), to: today };

  useEffect(() => {
    let cancelled = false;
    getDenialInsights(period.from, period.to)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError("");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Denial insights could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [period.from, period.to]);

  return (
    <>
      <Link href="/dashboard/billing/denials" className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">← Denials</Link>
      <PageHeader
        eyebrow="Revenue Cycle"
        title="Denial insights"
        description="Built from payer responses and appeal outcomes recorded in MedSync. Rates count claims submitted in the period that drew at least one denial."
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <SegmentedTabs label="Period" value={preset} options={PRESETS} onChange={setPreset} />
        {preset === "custom" && (
          <span className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
            <input type="date" aria-label="From" className={`${inlineFieldClass} py-1.5`} value={custom.from} max={custom.to} onChange={(event) => event.target.value && setCustom((value) => ({ ...value, from: event.target.value }))} />
            to
            <input type="date" aria-label="To" className={`${inlineFieldClass} py-1.5`} value={custom.to} min={custom.from} max={today} onChange={(event) => event.target.value && setCustom((value) => ({ ...value, to: event.target.value }))} />
          </span>
        )}
      </div>

      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!data ? (
        error ? null : <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading denial insights" /></div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Tile label="Denial rate" value={percent(data.claims.rate, 1)} detail={`${data.claims.denied} of ${data.claims.submitted} claims submitted`} />
            <Tile label="Denials recorded" value={String(data.denials.count)} detail={`${formatMoney(data.denials.amount)} denied`} />
            <Tile label="Open, at risk" value={formatMoney(data.openAtRisk.amount)} detail={`${data.openAtRisk.count} open denial${data.openAtRisk.count === 1 ? "" : "s"}${data.openAtRisk.appealsOverdue ? ` · ${data.openAtRisk.appealsOverdue} past the appeal deadline` : ""}`} />
            <Tile
              label="Appeal success"
              value={percent(data.appeals.successRate)}
              detail={data.appeals.decided ? `${data.appeals.won + data.appeals.partlyWon} of ${data.appeals.decided} decided appeals · ${formatMoney(data.appeals.recovered)} recovered` : "No appeals decided in this period"}
            />
          </div>

          <Card title="Denial rate by month submitted" description="Hover or focus a month for its counts.">
            {data.claims.submitted ? <TrendChart trend={data.trend} /> : <EmptyState title="No claims submitted in this period" />}
          </Card>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card title="Denials by category" description="Categories come from the reason code unless someone set one by hand.">
              {data.byCategory.length ? <CategoryBars rows={data.byCategory} /> : <p className="text-sm text-ink-muted">No denials recorded in this period.</p>}
            </Card>
            <Card title="Top reason codes">
              {data.topReasons.length ? (
                <div className="-mx-5 overflow-x-auto sm:-mx-6">
                  <table className="w-full min-w-[420px] text-left text-sm">
                    <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                      <tr>
                        <th scope="col" className="px-5 py-2 font-semibold sm:px-6">Code</th>
                        <th scope="col" className="px-3 py-2 font-semibold">Reason</th>
                        <th scope="col" className="px-3 py-2 text-right font-semibold">Denials</th>
                        <th scope="col" className="px-5 py-2 text-right font-semibold sm:px-6">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {data.topReasons.map((reason) => (
                        <tr key={reason.code}>
                          <td className="px-5 py-2.5 font-mono font-semibold text-ink sm:px-6">{reason.code}</td>
                          <td className="px-3 py-2.5 text-ink">
                            {reason.label ?? <span className="text-ink-muted">Not in the reason-code list</span>}
                            <span className="ml-2"><StatusBadge tone="pending">{reason.categoryLabel}</StatusBadge></span>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-ink">{reason.count}</td>
                          <td className="px-5 py-2.5 text-right tabular-nums text-ink sm:px-6">{formatMoney(reason.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-ink-muted">No denials recorded in this period.</p>
              )}
            </Card>
          </div>

          <Card title="Where denials happen" actions={<SegmentedTabs label="Breakdown" value={breakdown} options={BREAKDOWNS} onChange={setBreakdown} />}>
            {breakdown === "payer" && <RateTable rows={data.byPayer} keyLabel="Payer" />}
            {breakdown === "code" && <RateTable rows={data.byServiceCode} keyLabel="Service code" />}
            {breakdown === "clinician" && <RateTable rows={data.byProvider} keyLabel="Clinician" />}
          </Card>

          <Card title="Appeals and resolution">
            <dl className="grid gap-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-ink-muted">Decided appeals</dt>
                <dd className="mt-0.5 text-ink">{data.appeals.won} won · {data.appeals.partlyWon} partly won · {data.appeals.lost} upheld</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Recovered / written off</dt>
                <dd className="mt-0.5 text-ink">{formatMoney(data.appeals.recovered)} / {formatMoney(data.appeals.writtenOff)}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Average time to resolve</dt>
                <dd className="mt-0.5 text-ink">{data.averageDaysToResolve === null ? "—" : `${data.averageDaysToResolve} days`}</dd>
              </div>
            </dl>
          </Card>
        </div>
      )}
    </>
  );
}
