// Patient portal › Rate Visits · route /dashboard/patient/reviews
// Page: Patients rate completed visits: 1–5 stars and an optional comment.
"use client";

import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { formatDate } from "@/app/lib/labels";
import { listMyReviews, submitReview, type MyReview } from "@/app/lib/practice-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/** Patients rate completed visits: 1–5 stars and an optional comment. */
export default function MyReviewsPage() {
  const [reviews, setReviews] = useState<MyReview[] | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listMyReviews()
      .then((result) => !cancelled && setReviews(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Your visits could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const waiting = reviews?.filter((review) => review.status === "REQUESTED") ?? [];
  const done = reviews?.filter((review) => review.status === "COMPLETED") ?? [];

  return (
    <>
      <PageHeader eyebrow="My care" title="Rate your visits" description="Your feedback goes to the practice and helps them improve. It stays private." />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!reviews ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>
      ) : (
        <div className="space-y-6">
          {!waiting.length && <Card><p className="text-sm text-ink-muted">No visits waiting for a rating.</p></Card>}
          {waiting.map((review) => <RateCard key={review.id} review={review} onDone={() => setReload((value) => value + 1)} />)}
          {done.length > 0 && (
            <Card title="Your ratings">
              <ul className="divide-y divide-line">
                {done.map((review) => (
                  <li key={review.id} className="py-2.5 text-sm">
                    <span className="font-semibold text-ink">{review.providerName}</span>
                    <span className="ml-2 text-amber-500" aria-label={`${review.rating} stars`}>{"★".repeat(review.rating ?? 0)}{"☆".repeat(5 - (review.rating ?? 0))}</span>
                    <span className="ml-2 text-xs text-ink-muted">{formatDate(review.visitAt)}</span>
                    {review.comment && <p className="text-ink-muted">“{review.comment}”</p>}
                    {review.staffReply && <p className="mt-1 text-ink"><strong>The practice replied:</strong> {review.staffReply}</p>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </>
  );
}

function RateCard({ review, onDone }: { review: MyReview; onDone: () => void }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [publicUrl, setPublicUrl] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function send() {
    setSaving(true);
    setError("");
    try {
      const result = await submitReview(review.id, rating, comment.trim() || undefined);
      setSent(true);
      setPublicUrl(result.publicReviewUrl);
      if (!result.publicReviewUrl) onDone();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Your rating couldn't be sent.");
    } finally {
      setSaving(false);
    }
  }

  if (sent) {
    return (
      <Card>
        <p className="font-semibold text-ink">Thank you for your feedback!</p>
        {publicUrl && (
          <p className="mt-2 text-sm text-ink-muted">
            Glad it went well. Would you share your experience publicly too?{" "}
            <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-blue">Leave a public review</a>
          </p>
        )}
      </Card>
    );
  }

  return (
    <Card title={`Your visit with ${review.providerName ?? "the practice"}`} description={formatDate(review.visitAt)}>
      <div className="space-y-3">
        {error && <Alert tone="error">{error}</Alert>}
        <div role="radiogroup" aria-label="Rating" className="flex gap-1">
          {[1, 2, 3, 4, 5].map((value) => (
            <button key={value} type="button" role="radio" aria-checked={rating === value} aria-label={`${value} star${value === 1 ? "" : "s"}`} onClick={() => setRating(value)} className="rounded p-1">
              <Star className={`size-8 ${value <= rating ? "fill-amber-400 text-amber-400" : "text-line"}`} aria-hidden="true" />
            </button>
          ))}
        </div>
        <textarea className={`${fieldControlClass} resize-y`} rows={3} maxLength={2000} placeholder="Anything you'd like to tell us? (optional)" value={comment} onChange={(event) => setComment(event.target.value)} />
        <Button onClick={send} loading={saving} disabled={!rating}>Send rating</Button>
      </div>
    </Card>
  );
}
