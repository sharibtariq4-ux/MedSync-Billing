"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Alert from "../../components/ui/Alert";
import Card from "../../components/ui/Card";
import Spinner from "../../components/ui/Spinner";
import { formatDate } from "../../lib/labels";
import { getReviewSummary, type ReviewSummary } from "../../lib/practice-client";
import { PageHeader } from "../components/WorkspacePage";

const stars = (rating: number | null) => (rating ? `${"★".repeat(Math.round(rating))}${"☆".repeat(5 - Math.round(rating))}` : "—");

/** Private patient ratings: overall, by provider, and recent comments. */
export default function ReviewsPage() {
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
        description={<>Private 1–5 star ratings of completed visits. Turn requests on in <Link href="/dashboard/admin/organization" className="font-semibold text-brand-blue">Organization Settings</Link> and Automations.</>}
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
          <Card title="Recent comments">
            {!summary.recent.length ? <p className="text-sm text-ink-muted">No comments yet.</p> : (
              <ul className="divide-y divide-line">
                {summary.recent.map((row) => (
                  <li key={row.id} className="py-2.5 text-sm">
                    <span className="text-amber-500">{stars(row.rating)}</span>
                    <span className="ml-2 text-xs text-ink-muted">{row.provider} · {formatDate(row.completedAt)}</span>
                    <p className="text-ink">“{row.comment}”</p>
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
