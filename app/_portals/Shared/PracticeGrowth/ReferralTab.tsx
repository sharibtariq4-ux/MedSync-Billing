// Shared by several portals › Practice Growth
// Part of this tab: New patients in the period by how they heard about the practice.
"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { getReferralReport, getReferralSources, saveReferralSources, type ReferralReport, type ReferralSources } from "@/app/lib/business-client";
import { formatMoney } from "@/app/lib/labels";
import { currencyRow } from "@/app/lib/money";
import { downloadCsv, Stat } from "@/app/_portals/Shared/PracticeGrowth/shared";

/** New patients in the period by how they heard about the practice. */
export default function ReferralTab({ from, to, canEditSources }: { from: string; to: string; canEditSources: boolean }) {
  const [report, setReport] = useState<ReferralReport | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getReferralReport(from, to)
      .then((result) => {
        if (cancelled) return;
        setReport(result);
        setError("");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The report could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [from, to]);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!report) return <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>;

  const recordedShare = report.totalNewPatients ? Math.round((report.recorded / report.totalNewPatients) * 100) : 0;
  const best = report.showRevenue
    ? [...report.rows].filter((row) => row.source !== "Not recorded" && row.patients >= 1).sort((a, b) => Number(b.revenuePerPatient) - Number(a.revenuePerPatient))[0]
    : null;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="New patients" value={report.totalNewPatients} hint="Records created in the period" />
        <Stat label="Source recorded" value={`${recordedShare}%`} hint={`${report.recorded} of ${report.totalNewPatients}`} />
        {report.rows[0] && report.rows[0].source !== "Not recorded" ? (
          <Stat label="Top source" value={report.rows[0].source} hint={`${report.rows[0].patients} new patient${report.rows[0].patients === 1 ? "" : "s"}`} />
        ) : (
          <Stat label="Top source" value="—" hint="No sources recorded yet" />
        )}
      </div>

      {!report.rows.length ? (
        <EmptyState title="No new patients in this period" description="Try a wider date range." />
      ) : (
        <Card
          title="New patients by source"
          actions={
            <Button
              size="sm"
              variant="ghost"
              icon={<Download className="size-4" aria-hidden="true" />}
              onClick={() =>
                downloadCsv(
                  `referral-sources-${from}-to-${to}.csv`,
                  ["Source", "New patients", "Share %", "Seen", ...(report.showRevenue ? ["Revenue", "Revenue per patient"] : [])],
                  [...report.rows.map((row) => [row.source, row.patients, row.share, row.seen, ...(report.showRevenue ? [row.revenue, row.revenuePerPatient] : [])]), ...(report.showRevenue ? [[], currencyRow()] : [])],
                )
              }
            >
              CSV
            </Button>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-ink-muted">
                  <th scope="col" className="py-2 pr-3 font-semibold">Source</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">New patients</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Share</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Seen</th>
                  {report.showRevenue && <th scope="col" className="px-3 py-2 text-right font-semibold">Revenue</th>}
                  {report.showRevenue && <th scope="col" className="py-2 pl-3 text-right font-semibold">Per patient</th>}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => (
                  <tr key={row.source} className="border-b border-line">
                    <th scope="row" className={`py-2 pr-3 text-left font-semibold ${row.source === "Not recorded" ? "text-ink-muted" : "text-ink"}`}>{row.source}</th>
                    <td className="px-3 py-2 text-right text-ink">{row.patients}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-24 overflow-hidden rounded-full bg-surface-muted" aria-hidden="true">
                          <div className="h-full rounded-full bg-brand-blue" style={{ width: `${row.share}%` }} />
                        </div>
                        <span className="text-ink-muted">{row.share}%</span>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right text-ink">{row.seen}</td>
                    {report.showRevenue && <td className="px-3 py-2 text-right text-ink">{formatMoney(row.revenue)}</td>}
                    {report.showRevenue && <td className="py-2 pl-3 text-right text-ink">{formatMoney(row.revenuePerPatient)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-ink-muted">
            Seen = had at least one completed visit.
            {report.showRevenue && " Revenue = payments applied to their claims plus desk sales (excluding tips), to date."}
            {best && Number(best.revenuePerPatient) > 0 && ` ${best.source} brings in the most per patient.`}
          </p>
        </Card>
      )}

      {report.topReferrers.length > 0 && (
        <Card title="Top referrers" description='From the "Referred by" field on patient records.'>
          <ul className="divide-y divide-line">
            {report.topReferrers.map((referrer) => (
              <li key={`${referrer.source}-${referrer.name}`} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="text-ink">
                  <span className="font-semibold">{referrer.name}</span>
                  <span className="text-ink-muted"> · {referrer.source}</span>
                </span>
                <span className="font-semibold text-ink">{referrer.patients}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {canEditSources && (
        <div>
          <Button variant="secondary" onClick={() => setEditing(true)}>Edit referral source list</Button>
          <p className="mt-1.5 text-xs text-ink-muted">These are the choices staff see under &quot;How they heard about us&quot; on the patient form.</p>
        </div>
      )}
      {editing && <SourcesDialog onClose={() => setEditing(false)} />}
    </div>
  );
}

function SourcesDialog({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState<ReferralSources | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getReferralSources()
      .then((result) => {
        if (cancelled) return;
        setCurrent(result);
        setText(result.sources.join("\n"));
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The list could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  async function save(sources: string[]) {
    setBusy(true);
    setError("");
    try {
      const result = await saveReferralSources(sources);
      setCurrent(result);
      setText(result.sources.join("\n"));
      setSaved(true);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The list could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Referral sources"
      description="One per line, in the order staff should see them. Existing patient records keep their source even if you remove it here."
      footer={
        <>
          {current?.custom && (
            <Button variant="ghost" disabled={busy} onClick={() => void save([])}>Reset to defaults</Button>
          )}
          <Button variant="ghost" onClick={onClose} disabled={busy}>Close</Button>
          <Button loading={busy} onClick={() => void save(text.split("\n"))}>Save list</Button>
        </>
      }
    >
      {!current ? (
        <div className="flex justify-center py-8 text-brand-blue"><Spinner label="Loading" /></div>
      ) : (
        <>
          <label htmlFor="referral-sources" className="sr-only">Referral sources</label>
          <textarea
            id="referral-sources"
            rows={12}
            className={fieldControlClass}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setSaved(false);
            }}
          />
          {!current.custom && <p className="mt-2 text-xs text-ink-muted">You&apos;re using the built-in list. Saving makes it your own.</p>}
        </>
      )}
      {saved && <div className="mt-3"><Alert tone="success">Saved.</Alert></div>}
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
    </Dialog>
  );
}
