// Doctor portal › Encounters
// Part of this tab: Note-writing helpers: saved phrases with ;shortcuts and copying a previous note.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import { getPreviousNotes, type PreviousNote } from "@/app/lib/api-client";
import { listNotePhrases, type StarterPhrase } from "@/app/lib/clinical-client";
import { VISIT_TYPE_LABEL, formatDate } from "@/app/lib/labels";

export type Phrase = StarterPhrase & { key: string; starter: boolean };

/** Saved phrases plus starters, loaded once for the note editor. */
export function usePhrases(): Phrase[] {
  const [phrases, setPhrases] = useState<Phrase[]>([]);
  useEffect(() => {
    let cancelled = false;
    listNotePhrases()
      .then((result) => {
        if (cancelled) return;
        setPhrases([
          ...result.phrases.map((phrase) => ({ key: phrase.id, shortcut: phrase.shortcut, title: phrase.title, body: phrase.body, starter: false })),
          ...result.starters.map((starter) => ({ key: `starter-${starter.shortcut}`, ...starter, starter: true })),
        ]);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return phrases;
}

/** The ";shortcut" just before the cursor, if it names a phrase. */
export function shortcutBeforeCursor(value: string, cursor: number, phrases: Phrase[]): { start: number; phrase: Phrase } | null {
  const match = /(^|\s);([a-z0-9][a-z0-9-]{1,29})$/.exec(value.slice(0, cursor));
  if (!match) return null;
  const phrase = phrases.find((item) => item.shortcut === match[2]);
  return phrase ? { start: cursor - match[2].length - 1, phrase } : null;
}

export function PhrasePicker({ phrases, onPick }: { phrases: Phrase[]; onPick: (phrase: Phrase) => void }) {
  if (!phrases.length) return null;
  return (
    <select
      aria-label="Insert a saved phrase"
      title="Inserts at the cursor. Tip: type ;shortcut and a space in any field."
      className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink"
      value=""
      onChange={(event) => {
        const picked = phrases.find((phrase) => phrase.key === event.target.value);
        if (picked) onPick(picked);
      }}
    >
      <option value="">Insert phrase…</option>
      {phrases.map((phrase) => (
        <option key={phrase.key} value={phrase.key}>;{phrase.shortcut} · {phrase.title}{phrase.starter ? " (starter)" : ""}</option>
      ))}
    </select>
  );
}

/** Pick one of the patient's earlier signed notes to copy into this draft. */
export function CopyPreviousDialog({
  encounterId,
  canCopyDiagnoses,
  onClose,
  onCopy,
}: {
  encounterId: string;
  canCopyDiagnoses: boolean;
  onClose: () => void;
  onCopy: (note: PreviousNote, includeDiagnoses: boolean) => Promise<void>;
}) {
  const [notes, setNotes] = useState<PreviousNote[] | null>(null);
  const [error, setError] = useState("");
  const [pickedId, setPickedId] = useState("");
  const [withCodes, setWithCodes] = useState(canCopyDiagnoses);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getPreviousNotes(encounterId)
      .then((result) => {
        if (cancelled) return;
        setNotes(result);
        setPickedId(result[0]?.id ?? "");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Earlier notes could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [encounterId]);

  const picked = notes?.find((note) => note.id === pickedId) ?? null;
  const sections: Array<[string, string | null]> = picked
    ? [["Chief complaint", picked.chiefComplaint], ["History & examination", picked.clinicalNote], ["Assessment", picked.assessment], ["Plan", picked.plan]]
    : [];

  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      title="Copy a previous note"
      description="Copies the text into your draft (added below anything already written). Review and update it: copied text must describe today's visit before you sign."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            disabled={!picked}
            loading={busy}
            onClick={async () => {
              if (!picked) return;
              setBusy(true);
              setError("");
              try {
                await onCopy(picked, canCopyDiagnoses && withCodes);
              } catch (copyError) {
                setError(copyError instanceof Error ? copyError.message : "The note could not be copied.");
                setBusy(false);
              }
            }}
          >
            Copy into draft
          </Button>
        </>
      }
    >
      {error && <div className="mb-3"><Alert tone="error">{error}</Alert></div>}
      {!notes && !error && <div className="flex justify-center py-8 text-brand-blue"><Spinner label="Loading earlier notes" /></div>}
      {notes && !notes.length && <p className="text-sm text-ink-muted">This patient has no earlier signed notes.</p>}
      {notes && notes.length > 0 && (
        <div className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
          <ul className="space-y-1.5" role="radiogroup" aria-label="Earlier notes">
            {notes.map((note) => (
              <li key={note.id}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={note.id === pickedId}
                  onClick={() => setPickedId(note.id)}
                  className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${note.id === pickedId ? "border-brand-blue bg-brand-blue/5" : "border-line hover:bg-surface-muted"}`}
                >
                  <span className="block font-semibold text-ink">{formatDate(note.serviceAt)}</span>
                  <span className="block text-xs text-ink-muted">{note.provider}{note.visitType ? ` · ${VISIT_TYPE_LABEL[note.visitType]}` : ""}</span>
                </button>
              </li>
            ))}
          </ul>
          {picked && (
            <div className="max-h-[50vh] space-y-3 overflow-y-auto rounded-lg border border-line p-3">
              {sections.map(([label, text]) => (
                <div key={label}>
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{label}</p>
                  <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">{text || <span className="text-ink-muted">Not recorded</span>}</p>
                </div>
              ))}
              {picked.diagnoses.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Diagnoses</p>
                  <ul className="mt-0.5 text-sm text-ink">
                    {picked.diagnoses.map((diagnosis) => <li key={diagnosis.code}><span className="font-mono">{diagnosis.display}</span> {diagnosis.description}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {picked && picked.diagnoses.length > 0 && canCopyDiagnoses && (
        <label className="mt-4 flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={withCodes} onChange={(event) => setWithCodes(event.target.checked)} />
          Also copy the {picked.diagnoses.length} diagnosis code{picked.diagnoses.length === 1 ? "" : "s"}
        </label>
      )}
    </Dialog>
  );
}

export function ManagePhrasesLink() {
  return (
    <Link href="/dashboard/phrases" className="text-xs font-semibold text-brand-blue hover:text-teal">
      Manage phrases
    </Link>
  );
}
