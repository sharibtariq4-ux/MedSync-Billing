// Admin portal › Data Management
// Part of this tab: Shows what merging two charts would do, then merges them after a clear confirmation.
"use client";

import { useEffect, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import { mergePatients, previewMerge, type MergePreview } from "@/app/lib/health-client";
import { formatDate } from "@/app/lib/labels";

/** Shows what merging two charts would do, then merges them after a clear confirmation. */
export default function MergeDialog({ first, second, onClose, onMerged }: { first: string; second: string; onClose: () => void; onMerged: (moved: number) => void }) {
  const [order, setOrder] = useState<[string, string]>([first, second]);
  const [loaded, setLoaded] = useState<{ key: string; preview: MergePreview } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState("");
  const [keepId, duplicateId] = order;
  const key = order.join();
  // A preview for the other order isn't shown while the new one loads.
  const preview = loaded?.key === key ? loaded.preview : null;

  useEffect(() => {
    let cancelled = false;
    previewMerge(keepId, duplicateId)
      .then((result) => !cancelled && setLoaded({ key: `${keepId},${duplicateId}`, preview: result }))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "These charts couldn't be compared."));
    return () => {
      cancelled = true;
    };
  }, [keepId, duplicateId]);

  async function merge() {
    setMerging(true);
    setError("");
    try {
      onMerged((await mergePatients(keepId, duplicateId)).recordsMoved);
    } catch (mergeError) {
      setError(mergeError instanceof Error ? mergeError.message : "The charts couldn't be merged.");
      setMerging(false);
    }
  }

  return (
    <Dialog
      open
      title="Merge two charts"
      description="Only merge charts for the same person. This can't be undone."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={merging}>Cancel</Button>
          <Button variant="danger" loading={merging} disabled={!preview || preview.blockers.length > 0 || !confirmed} onClick={() => void merge()}>Merge charts</Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        {error && <Alert tone="error">{error}</Alert>}
        {!preview ? !error && <Spinner size="sm" label="Comparing charts" /> : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Chart label="Keep" chart={preview.keep} />
              <Chart label="Merge into it" chart={preview.duplicate} />
            </div>
            <Button
              size="sm"
              variant="secondary"
              icon={<ArrowLeftRight className="size-4" aria-hidden="true" />}
              disabled={merging}
              onClick={() => {
                setOrder([duplicateId, keepId]);
                setConfirmed(false);
              }}
            >
              Swap
            </Button>
            {preview.blockers.map((blocker) => <Alert key={blocker} tone="error">{blocker}</Alert>)}
            <div>
              <p className="font-semibold text-ink">What moves</p>
              {preview.moves.length ? (
                <ul className="mt-1 list-disc pl-5 text-ink-muted">{preview.moves.map((row) => <li key={row.label}>{row.label}: {row.count}</li>)}</ul>
              ) : <p className="text-ink-muted">No records. Only missing details are filled in.</p>}
              {preview.movesPortal && <p className="mt-1 text-ink-muted">The portal account moves too.</p>}
              <p className="mt-2 text-ink-muted">Blank details on the kept chart are filled in. Details it already has stay as they are. Different allergy, medication and history notes are both kept, so ask a clinician to review them.</p>
            </div>
            {!preview.blockers.length && (
              <label className="flex items-start gap-2 text-ink">
                <input type="checkbox" className="mt-1" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
                <span>I&apos;ve checked that both charts are for the same person.</span>
              </label>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

function Chart({ label, chart }: { label: string; chart: MergePreview["keep"] }) {
  return (
    <div className="rounded-xl border border-line p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{label}</p>
      <p className="mt-1 font-semibold text-ink">{chart.name}</p>
      <p className="text-ink-muted">{chart.dateOfBirth ? `Born ${formatDate(chart.dateOfBirth, { utc: true })}` : "No date of birth"}</p>
      <p className="break-all text-ink-muted">{[chart.email, chart.phone].filter(Boolean).join(" · ") || "No contact details"}</p>
      {chart.hasPortal && <p className="text-ink-muted">Has a portal account</p>}
    </div>
  );
}
