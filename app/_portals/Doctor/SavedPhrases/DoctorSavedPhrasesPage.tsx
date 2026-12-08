// Doctor portal › Saved Phrases · route /dashboard/phrases
// Page: Saved phrases: type ;shortcut in a visit note to insert the text.
"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import {
  SMART_FIELDS,
  createNotePhrase,
  deleteNotePhrase,
  listNotePhrases,
  updateNotePhrase,
  type NotePhrase,
  type StarterPhrase,
} from "@/app/lib/clinical-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

type Draft = { id: string | null; shortcut: string; title: string; body: string; shared: boolean };

/** Saved phrases: type ;shortcut in a visit note to insert the text. */
export default function PhrasesPage() {
  const [phrases, setPhrases] = useState<NotePhrase[] | null>(null);
  const [starters, setStarters] = useState<StarterPhrase[]>([]);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listNotePhrases()
      .then((result) => {
        if (cancelled) return;
        setPhrases(result.phrases);
        setStarters(result.starters);
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Phrases could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  return (
    <>
      <PageHeader
        eyebrow="Clinical"
        title="Saved phrases"
        description="Short text you reuse in notes. In any note field, type ; and the shortcut, then a space, to insert it. Smart fields fill in the patient's details."
        actions={
          <Button onClick={() => setEditing({ id: null, shortcut: "", title: "", body: "", shared: false })} icon={<Plus className="size-4" aria-hidden="true" />}>
            New phrase
          </Button>
        }
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!phrases ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>
      ) : (
        <div className="space-y-6">
          <Card title="Your phrases" description="Personal phrases are only yours. Shared phrases are available to every clinician in the practice.">
            {!phrases.length ? (
              <p className="text-sm text-ink-muted">No saved phrases yet. Create one, or copy a starter below.</p>
            ) : (
              <ul className="divide-y divide-line">
                {phrases.map((phrase) => (
                  <li key={phrase.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                    <button type="button" className="min-w-0 text-left" onClick={() => setEditing({ id: phrase.id, shortcut: phrase.shortcut, title: phrase.title, body: phrase.body, shared: phrase.shared })}>
                      <span className="block font-semibold text-ink hover:text-brand-blue">
                        <span className="font-mono text-brand-blue">;{phrase.shortcut}</span> · {phrase.title}
                      </span>
                      <span className="line-clamp-2 whitespace-pre-wrap text-xs text-ink-muted">{phrase.body}</span>
                    </button>
                    <StatusBadge tone={phrase.shared ? "info" : "neutral"}>{phrase.shared ? "Shared" : "Personal"}</StatusBadge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {starters.length > 0 && (
            <Card title="Starter phrases" description="Ready to use as they are. Copy one to make your own version.">
              <ul className="divide-y divide-line">
                {starters.map((starter) => (
                  <li key={starter.shortcut} className="flex items-start justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink"><span className="font-mono text-brand-blue">;{starter.shortcut}</span> · {starter.title}</p>
                      <p className="line-clamp-2 whitespace-pre-wrap text-xs text-ink-muted">{starter.body}</p>
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => setEditing({ id: null, ...starter, shared: false })}>Copy</Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card title="Smart fields" description="Put these in a phrase; they're filled in from the visit when you insert it.">
            <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
              {SMART_FIELDS.map((field) => (
                <div key={field.token} className="flex gap-2">
                  <dt className="font-mono text-brand-blue">{field.token}</dt>
                  <dd className="text-ink-muted">{field.label}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      )}

      {editing && (
        <PhraseDialog
          draft={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setReload((value) => value + 1);
          }}
        />
      )}
    </>
  );
}

function PhraseDialog({ draft, onClose, onSaved }: { draft: Draft; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState(draft);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [error, setError] = useState("");

  async function act(kind: "save" | "delete") {
    setBusy(kind);
    setError("");
    try {
      if (kind === "delete" && form.id) await deleteNotePhrase(form.id);
      else {
        const input = { shortcut: form.shortcut, title: form.title, body: form.body, shared: form.shared };
        if (form.id) await updateNotePhrase(form.id, input);
        else await createNotePhrase(input);
      }
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The phrase could not be saved.");
      setBusy(null);
    }
  }

  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      title={form.id ? "Edit phrase" : "New phrase"}
      footer={
        <>
          {form.id && <Button variant="ghost" loading={busy === "delete"} disabled={busy !== null} onClick={() => void act("delete")}>Delete</Button>}
          <Button variant="secondary" onClick={onClose} disabled={busy !== null}>Cancel</Button>
          <Button loading={busy === "save"} disabled={busy !== null} onClick={() => void act("save")}>Save phrase</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
        <TextField
          label="Shortcut"
          maxLength={30}
          placeholder="normalexam"
          value={form.shortcut}
          onChange={(event) => setForm({ ...form, shortcut: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
          hint={form.shortcut ? `Type ;${form.shortcut} then a space` : "Letters, numbers, hyphens"}
        />
        <TextField label="Name" maxLength={120} placeholder="Normal exam" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
        <div className="sm:col-span-2">
          <label htmlFor="phrase-body" className="mb-1.5 block text-sm font-semibold text-ink">Text</label>
          <textarea id="phrase-body" rows={8} maxLength={10_000} className={fieldControlClass} value={form.body} onChange={(event) => setForm({ ...form, body: event.target.value })} />
          <p className="mt-1 text-xs text-ink-muted">Use *** for anything that must be filled in each time. A note can&apos;t be signed while *** is left in it.</p>
        </div>
        <div className="sm:col-span-2">
          <Toggle checked={form.shared} onChange={(shared) => setForm({ ...form, shared })} label="Share with every clinician" description="Shared phrases can be edited by any clinician in the practice." />
        </div>
      </div>
      {error && <div className="mt-4"><Alert tone="error">{error}</Alert></div>}
    </Dialog>
  );
}
