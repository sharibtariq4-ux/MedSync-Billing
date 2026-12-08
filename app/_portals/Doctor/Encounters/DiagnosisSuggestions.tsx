// Doctor portal › Encounters
// Part of this tab: Codes worth considering, from the patient's problem list and earlier visits.
"use client";

import { useState } from "react";
import { Lightbulb, Plus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { getDiagnosisSuggestions, type DiagnosisSuggestion } from "@/app/lib/frontdesk-client";

/**
 * Codes worth considering, from the patient's problem list and earlier visits. Nothing is added
 * by itself: the coder reads the note, picks what the documentation supports, and saves.
 */
export default function DiagnosisSuggestions({ encounterId, exclude, onAdd }: { encounterId: string; exclude: string[]; onAdd: (suggestion: DiagnosisSuggestion) => void }) {
  const [data, setData] = useState<{ suggestions: DiagnosisSuggestion[]; hasNote: boolean; notice: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    setBusy(true);
    setError("");
    try {
      setData(await getDiagnosisSuggestions(encounterId));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Suggestions couldn't be loaded.");
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <div className="mt-3">
        <Button size="sm" variant="secondary" loading={busy} icon={<Lightbulb className="size-4" aria-hidden="true" />} onClick={() => void load()}>Suggested codes to review</Button>
        {error && <div className="mt-2"><Alert tone="error">{error}</Alert></div>}
      </div>
    );
  }
  const shown = data.suggestions.filter((row) => !exclude.includes(row.code));
  return (
    <div className="mt-4 rounded-xl border border-dashed border-line p-3 text-sm" data-diagnosis-suggestions>
      <p className="flex items-center gap-2 font-semibold text-ink"><Lightbulb className="size-4 text-amber-500" aria-hidden="true" /> Suggested codes to review</p>
      <p className="mt-1 text-xs text-ink-muted">{data.notice}</p>
      {!shown.length ? (
        <p className="mt-2 text-ink-muted">No suggestions for this visit. Search above instead.</p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {shown.map((row) => (
            <li key={row.code} className="flex items-start justify-between gap-3 py-2">
              <div className="min-w-0">
                <p><span className="font-mono font-semibold text-ink">{row.display}</span> <span className="text-ink-muted">{row.description}</span></p>
                <p className="text-xs text-ink-muted">{row.reasons.join(" · ")}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {row.mentionedInNote.length > 0 && <StatusBadge tone="success">Note mentions: {row.mentionedInNote.join(", ")}</StatusBadge>}
                  {!row.billable && <StatusBadge tone="warning">Not billable: pick a more specific code</StatusBadge>}
                  {row.terminated && <StatusBadge tone="danger">No longer valid</StatusBadge>}
                </div>
              </div>
              <Button size="sm" variant="ghost" icon={<Plus className="size-4" aria-hidden="true" />} disabled={!row.billable || row.terminated} onClick={() => onAdd(row)}>Add</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
