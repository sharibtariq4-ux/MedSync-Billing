// Shared by several portals › Patients › Detail › Letters · route /dashboard/patients/[id]/letters
// Page: Letters written for this patient: work notes, referrals, medical necessity, and more.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDate } from "@/app/lib/labels";
import {
  createLetter,
  createLetterTemplate,
  deleteLetter,
  deleteLetterTemplate,
  draftLetter,
  listLetters,
  listLetterTemplates,
  shareLetter,
  type LetterTemplate,
  type PatientLetter,
} from "@/app/lib/letters-vitals-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/** Letters written for this patient: work notes, referrals, medical necessity, and more. */
export default function PatientLettersPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const canWrite = can("clinical.write");
  const [letters, setLetters] = useState<PatientLetter[] | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listLetters(id)
      .then((result) => !cancelled && setLetters(result.letters))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Letters could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id, reload]);

  async function act(letterId: string, action: () => Promise<unknown>) {
    setBusy(letterId);
    setError("");
    try {
      await action();
      setReload((value) => value + 1);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "The letter could not be changed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Link href={`/dashboard/patients/${id}`} className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">← Patient record</Link>
      <PageHeader
        eyebrow="Clinical"
        title="Letters"
        description="Write a work or school note, referral, letter of medical necessity or any letter from a template. Letters print on your letterhead and can be shared to the patient's portal."
        actions={canWrite ? <Button icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setWriting(true)}>New letter</Button> : undefined}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      <Card>
        {!letters ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading letters" /></div>
        ) : !letters.length ? (
          <p className="text-sm text-ink-muted">No letters yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {letters.map((letter) => (
              <li key={letter.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <Link href={`/dashboard/letters/${letter.id}`} className="font-semibold text-brand-blue hover:text-teal">{letter.title}</Link>
                  <p className="text-xs text-ink-muted">{formatDate(letter.createdAt)} · {letter.author}</p>
                  <p className="mt-0.5 line-clamp-1 text-sm text-ink-muted">{letter.body}</p>
                </div>
                <div className="flex items-center gap-3">
                  {letter.sharedWithPatient && <StatusBadge tone="info">In patient portal</StatusBadge>}
                  {canWrite && (
                    <>
                      <Toggle
                        label="Share with patient"
                        hideLabel
                        checked={letter.sharedWithPatient}
                        disabled={busy === letter.id}
                        onChange={(shared) => void act(letter.id, () => shareLetter(letter.id, shared))}
                      />
                      <button
                        type="button"
                        aria-label={`Delete ${letter.title}`}
                        disabled={busy === letter.id}
                        className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted hover:text-red-600"
                        onClick={() => window.confirm("Delete this letter from the record?") && void act(letter.id, () => deleteLetter(letter.id))}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {writing && (
        <NewLetterDialog
          patientId={id}
          onClose={() => setWriting(false)}
          onSaved={() => {
            setWriting(false);
            setReload((value) => value + 1);
          }}
        />
      )}
    </>
  );
}

function NewLetterDialog({ patientId, onClose, onSaved }: { patientId: string; onClose: () => void; onSaved: () => void }) {
  const [templates, setTemplates] = useState<LetterTemplate[] | null>(null);
  const [templateId, setTemplateId] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [shared, setShared] = useState(false);
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const blanks = (body.match(/\*\*\*/g) ?? []).length;

  useEffect(() => {
    let cancelled = false;
    listLetterTemplates()
      .then((result) => !cancelled && setTemplates(result.templates))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Templates could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function pick(id: string) {
    setTemplateId(id);
    setError("");
    if (!id) return;
    try {
      const draft = await draftLetter(patientId, id);
      setTitle(draft.title);
      setBody(draft.body);
    } catch (draftError) {
      setError(draftError instanceof Error ? draftError.message : "The template could not be filled in.");
    }
  }

  function nextBlank() {
    const field = document.getElementById("letter-body") as HTMLTextAreaElement | null;
    if (!field) return;
    const from = field.selectionEnd ?? 0;
    let index = body.indexOf("***", from);
    if (index < 0) index = body.indexOf("***");
    if (index < 0) return;
    field.focus();
    field.setSelectionRange(index, index + 3);
  }

  async function save() {
    setError("");
    if (!title.trim() || !body.trim()) return setError("Add a heading and the letter text.");
    if (blanks) return setError(`Fill in the ${blanks} blank${blanks === 1 ? "" : "s"} marked *** first.`);
    setBusy(true);
    try {
      await createLetter(patientId, { title: title.trim(), body: body.trim(), sharedWithPatient: shared });
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The letter could not be saved.");
      setBusy(false);
    }
  }

  async function storeTemplate() {
    setError("");
    if (!templateName.trim()) return setError("Name the template.");
    try {
      await createLetterTemplate({ name: templateName.trim(), title: title.trim(), body: body.trim() });
      setSaveAsTemplate(false);
      setTemplateName("");
      setReload((value) => value + 1);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The template could not be saved.");
    }
  }

  const selected = templates?.find((template) => template.id === templateId);

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="New letter"
      description="Pick a template: the patient's details are filled in for you. Complete each *** blank, then save."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button loading={busy} onClick={() => void save()}>Save letter</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1">
            <label htmlFor="letter-template" className="mb-1.5 block text-sm font-semibold text-ink">Template</label>
            <select id="letter-template" className={fieldControlClass} value={templateId} onChange={(event) => void pick(event.target.value)}>
              <option value="">Start blank…</option>
              {templates?.map((template) => (
                <option key={template.id} value={template.id}>{template.name}{template.builtIn ? "" : " (practice)"}</option>
              ))}
            </select>
          </div>
          {selected && !selected.builtIn && (
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                if (!window.confirm(`Delete the "${selected.name}" template?`)) return;
                await deleteLetterTemplate(selected.id).catch(() => undefined);
                setTemplateId("");
                setReload((value) => value + 1);
              }}
            >
              Delete template
            </Button>
          )}
        </div>
        <TextField label="Heading" maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Work/School Excuse" />
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="letter-body" className="text-sm font-semibold text-ink">Letter</label>
            {blanks > 0 && (
              <button type="button" className="text-xs font-semibold text-amber-700 hover:underline dark:text-amber-300" onClick={nextBlank}>
                {blanks} blank{blanks === 1 ? "" : "s"} (***) to fill · go to next
              </button>
            )}
          </div>
          <textarea id="letter-body" rows={14} maxLength={20_000} className={fieldControlClass} value={body} onChange={(event) => setBody(event.target.value)} />
        </div>
        <Toggle label="Share with the patient" description="They can view and print it from Documents in their portal." checked={shared} onChange={setShared} />
        <div className="rounded-xl bg-surface-muted p-3 text-sm">
          {saveAsTemplate ? (
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1">
                <TextField label="Template name" maxLength={80} value={templateName} onChange={(event) => setTemplateName(event.target.value)} placeholder="Physical therapy referral" />
              </div>
              <Button size="sm" variant="secondary" onClick={() => void storeTemplate()}>Save template</Button>
              <Button size="sm" variant="ghost" onClick={() => setSaveAsTemplate(false)}>Cancel</Button>
            </div>
          ) : (
            <button type="button" className="font-semibold text-brand-blue hover:text-teal" disabled={!body.trim()} onClick={() => setSaveAsTemplate(true)}>
              Save this text as a practice template…
            </button>
          )}
          <p className="mt-1 text-xs text-ink-muted">
            Templates can use {"{patient.name}"}, {"{patient.firstName}"}, {"{patient.dob}"}, {"{patient.allergies}"}, {"{patient.memberId}"}, {"{provider.name}"}, {"{practice.name}"}, {"{practice.phone}"}, {"{today}"} and *** for blanks.
            Saving the text here keeps the filled-in details, so replace them with fields first.
          </p>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    </Dialog>
  );
}
