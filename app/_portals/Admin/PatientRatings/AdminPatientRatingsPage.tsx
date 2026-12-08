// Admin portal › Patient Ratings · route /dashboard/reviews
// Page: Private patient ratings: overall, by provider, and recent comments.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDate } from "@/app/lib/labels";
import { getReviewSummary, respondToReview, type ReviewSummary } from "@/app/lib/practice-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const stars = (rating: number | null) => (rating ? `${"★".repeat(Math.round(rating))}${"☆".repeat(5 - Math.round(rating))}` : "—");

/** Private patient ratings: overall, by provider, and recent comments. */
export default function ReviewsPage() {
  const { can } = useAuth();
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getReviewSummary()
      .then((result) => !cancelled && setSummary(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Ratings could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <PageHeader
        eyebrow="Practice"
        title="Patient ratings"
        description={<>Private 1–5 star ratings of completed visits. Turn requests on in <Link href="/dashboard/admin/organization" className="font-semibold text-brand-blue">Hospital Settings</Link> and Automations.</>}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!summary ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-line bg-surface p-5"><p className="text-xs text-ink-muted">Average</p><p className="mt-1 text-3xl font-bold text-ink">{summary.average ?? "—"}</p><p className="text-amber-500">{stars(summary.average)}</p></div>
            <div className="rounded-2xl border border-line bg-surface p-5"><p className="text-xs text-ink-muted">Ratings</p><p className="mt-1 text-3xl font-bold text-ink">{summary.count}</p></div>
            <div className="rounded-2xl border border-line bg-surface p-5"><p className="text-xs text-ink-muted">Response rate</p><p className="mt-1 text-3xl font-bold text-ink">{summary.responseRate === null ? "—" : `${summary.responseRate}%`}</p></div>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="By provider">
              {!summary.byProvider.length ? <p className="text-sm text-ink-muted">No ratings yet.</p> : (
                <ul className="divide-y divide-line">
                  {summary.byProvider.map((row) => (
                    <li key={row.providerId} className="flex justify-between py-2 text-sm">
                      <span className="text-ink">{row.name}</span>
                      <span className="text-ink-muted"><span className="text-amber-500">{stars(row.average)}</span> {row.average} · {row.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Distribution">
              <ul className="space-y-1.5 text-sm">
                {summary.distribution.map((row) => (
                  <li key={row.stars} className="flex items-center gap-2">
                    <span className="w-12 text-ink-muted">{row.stars} ★</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-line"><span className="block h-full bg-amber-400" style={{ width: `${summary.count ? (row.count / summary.count) * 100 : 0}%` }} /></span>
                    <span className="w-8 text-right text-ink">{row.count}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
          {summary.needsAttention > 0 && (
            <Alert tone="warning">{summary.needsAttention} rating{summary.needsAttention === 1 ? "" : "s"} of 1 or 2 stars {summary.needsAttention === 1 ? "needs" : "need"} attention.</Alert>
          )}
          <Card title="Comments and low ratings" description="Patients see your replies in their portal.">
            {!summary.recent.length ? <p className="text-sm text-ink-muted">Nothing here yet.</p> : (
              <ul className="divide-y divide-line">
                {summary.recent.map((row) => (
                  <li key={row.id} className="py-2.5 text-sm">
                    <span className="text-amber-500">{stars(row.rating)}</span>
                    <span className="ml-2 text-xs text-ink-muted">{row.provider} · {formatDate(row.completedAt)}</span>
                    {row.handledAt && <span className="ml-2"><StatusBadge tone="success">Handled</StatusBadge></span>}
                    {row.comment && <p className="text-ink">“{row.comment}”</p>}
                    {row.staffReply && <p className="mt-1 text-ink-muted"><strong>Your reply:</strong> {row.staffReply}</p>}
                    {can("organization.manage") && <Respond row={row} onSaved={setSummary} />}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

function Respond({ row, onSaved }: { row: ReviewSummary["recent"][number]; onSaved: (summary: ReviewSummary) => void }) {
  const [writing, setWriting] = useState(false);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(input: { reply?: string; handled?: boolean }) {
    setBusy(true);
    setError("");
    try {
      onSaved(await respondToReview(row.id, input));
      setWriting(false);
      setReply("");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "This couldn't be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 space-y-2">
      {error && <Alert tone="error">{error}</Alert>}
      {writing ? (
        <>
          <textarea aria-label="Reply to the patient" className={fieldControlClass} rows={3} maxLength={2000} value={reply} onChange={(event) => setReply(event.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" loading={busy} disabled={!reply.trim()} onClick={() => void save({ reply })}>Send reply</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setWriting(false)}>Cancel</Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          {!row.staffReply && <Button size="sm" variant="secondary" onClick={() => setWriting(true)}>Reply</Button>}
          <Button size="sm" variant="ghost" loading={busy} onClick={() => void save({ handled: !row.handledAt })}>{row.handledAt ? "Reopen" : "Mark handled"}</Button>
          <Link href={`/dashboard/patients/${row.patientId}`} className="self-center text-sm font-semibold text-brand-blue hover:text-teal">Patient</Link>
        </div>
      )}
    </div>
  );
}
