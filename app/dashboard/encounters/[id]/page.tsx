"use client";

import Link from "next/link";
import AskMedBot from "../../../components/ai/AskMedBot";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, CircleAlert } from "lucide-react";
import Alert from "../../../components/ui/Alert";
import Button from "../../../components/ui/Button";
import Card from "../../../components/ui/Card";
import Dialog from "../../../components/ui/Dialog";
import Spinner from "../../../components/ui/Spinner";
import StatusBadge from "../../../components/ui/StatusBadge";
import { fieldControlClass } from "../../../components/ui/TextField";
import {
  amendEncounter,
  answerCodingQuery,
  askCodingQuery,
  completeCoding,
  createFollowUp,
  getEncounter,
  reopenCoding,
  signEncounter,
  startCoding,
  updateEncounterNote,
  type Encounter,
} from "../../../lib/api-client";
import { useAuth } from "../../../lib/auth/AuthProvider";
import { celebrate } from "../../../lib/effects";
import { CODING_STATUS, ENCOUNTER_STATUS, FOLLOW_UP_STATUS, VISIT_TYPE_LABEL, formatDate } from "../../../lib/labels";
import { addDays, formatDateTimeIn, todayIn } from "../../../lib/zoned-time";
import { PageHeader } from "../../components/WorkspacePage";
import { DiagnosesCard, ProceduresCard } from "../CodesEditor";

type NoteKey = "chiefComplaint" | "clinicalNote" | "assessment" | "plan";
const NOTE_FIELDS: Array<{ key: NoteKey; label: string; rows: number; hint?: string }> = [
  { key: "chiefComplaint", label: "Chief complaint", rows: 1 },
  { key: "clinicalNote", label: "History & examination", rows: 8, hint: "Subjective history, review of systems and exam findings." },
  { key: "assessment", label: "Assessment", rows: 3 },
  { key: "plan", label: "Plan", rows: 4, hint: "Treatment, orders, education and follow-up." },
];

type Note = Record<NoteKey, string>;
const noteOf = (encounter: Encounter): Note => ({
  chiefComplaint: encounter.chiefComplaint ?? "",
  clinicalNote: encounter.clinicalNote ?? "",
  assessment: encounter.assessment ?? "",
  plan: encounter.plan ?? "",
});

export default function EncounterPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading encounter" /></div>}>
      <EncounterLoader />
    </Suspense>
  );
}

function EncounterLoader() {
  const { id } = useParams<{ id: string }>();
  const [encounter, setEncounter] = useState<Encounter | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getEncounter(id)
      .then((result) => !cancelled && setEncounter(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The encounter could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error) return <Alert tone="error" title="Encounter unavailable">{error}</Alert>;
  if (!encounter) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading encounter" /></div>;
  return <EncounterView encounter={encounter} onChange={setEncounter} />;
}

function EncounterView({ encounter, onChange }: { encounter: Encounter; onChange: (encounter: Encounter) => void }) {
  const { user } = useAuth();
  const timeZone = user.organization.timezone;
  const status = ENCOUNTER_STATUS[encounter.status];
  const coding = CODING_STATUS[encounter.codingStatus];
  const patientName = `${encounter.patient.firstName} ${encounter.patient.lastName}`;
  const isDoctor = user.role === "DOCTOR";
  const backHref = isDoctor ? "/dashboard/encounters" : "/dashboard/coding";

  return (
    <>
      <Link href={backHref} className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">
        ← {isDoctor ? "Encounters" : "Coding queue"}
      </Link>
      <PageHeader
        eyebrow="Encounter"
        title={patientName}
        description={
          <>
            {formatDateTimeIn(encounter.serviceAt, timeZone)} · {encounter.provider.fullName}
            {encounter.appointment ? ` · ${VISIT_TYPE_LABEL[encounter.appointment.visitType]}` : " · Unscheduled encounter"}
            {encounter.patient.dateOfBirth ? ` · DOB ${formatDate(encounter.patient.dateOfBirth, { utc: true })}` : ""}
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <AskMedBot
              question={
                isDoctor
                  ? `Check the codes on visit note ${encounter.id} against what the note documents, and suggest anything missing or more specific.`
                  : `Review the coding on visit note ${encounter.id}: do the diagnosis and procedure codes fit the documentation?`
              }
            />
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
            {encounter.codingStatus !== "NOT_READY" && <StatusBadge tone={coding.tone}>{coding.label}</StatusBadge>}
          </div>
        }
      />

      {isDoctor && encounter.patient.allergies && (
        <div className="mb-6">
          <Alert tone="warning" title="Allergies on file">{encounter.patient.allergies}</Alert>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <NoteCard encounter={encounter} onSaved={onChange} />
          <DiagnosesCard key={`dx-${encounter.diagnoses.map((item) => item.code).join()}-${encounter.can.editCodes}`} encounter={encounter} onSaved={onChange} />
          <ProceduresCard
            key={`px-${encounter.diagnoses.map((item) => item.code).join()}-${JSON.stringify(encounter.procedures)}-${encounter.can.editCodes}`}
            encounter={encounter}
            onSaved={onChange}
          />
          <AmendmentsCard encounter={encounter} timeZone={timeZone} />
        </div>

        <aside className="space-y-6">
          <ChecksCard encounter={encounter} />
          <ActionsCard encounter={encounter} onChange={onChange} />
          <QueriesCard encounter={encounter} timeZone={timeZone} onChange={onChange} />
          <FollowUpsCard encounter={encounter} timeZone={timeZone} onChange={onChange} />
          <Card title="Patient">
            <p className="text-sm text-ink">{patientName}</p>
            {isDoctor && (
              <Link href={`/dashboard/patients/${encounter.patient.id}`} className="mt-2 inline-block text-sm font-semibold text-brand-blue hover:text-teal">
                Open patient record →
              </Link>
            )}
          </Card>
        </aside>
      </div>
    </>
  );
}

function NoteCard({ encounter, onSaved }: { encounter: Encounter; onSaved: (encounter: Encounter) => void }) {
  const [note, setNote] = useState<Note>(() => noteOf(encounter));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const saved = noteOf(encounter);
  const dirty = NOTE_FIELDS.some(({ key }) => note[key] !== saved[key]);

  // Warn before leaving with unsaved clinical text.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save() {
    setSaving(true);
    setError("");
    try {
      const result = await updateEncounterNote(encounter.id, note);
      onSaved(result);
      setNote(noteOf(result));
      setSavedAt(Date.now());
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The note could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  if (!encounter.can.editNote) {
    return (
      <Card title="Clinical note" description={encounter.signedAt ? `Signed by ${encounter.signedBy ?? "the clinician"}` : undefined}>
        <dl className="space-y-5">
          {NOTE_FIELDS.map(({ key, label }) => (
            <div key={key}>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{label}</dt>
              <dd className="mt-1 whitespace-pre-wrap text-sm leading-6 text-ink">{saved[key] || <span className="text-ink-muted">Not recorded</span>}</dd>
            </div>
          ))}
        </dl>
      </Card>
    );
  }

  return (
    <Card
      title="Clinical note"
      description="Draft. Only you can see and edit it until you sign."
      actions={
        <div className="flex items-center gap-3">
          {!dirty && savedAt && <span className="text-xs text-ink-muted">Saved</span>}
          <Button size="sm" loading={saving} disabled={!dirty} onClick={() => void save()}>Save draft</Button>
        </div>
      }
    >
      <div className="space-y-5">
        {NOTE_FIELDS.map(({ key, label, rows, hint }) => (
          <div key={key}>
            <label htmlFor={`note-${key}`} className="mb-1.5 block text-sm font-semibold text-ink">{label}</label>
            {rows === 1 ? (
              <input id={`note-${key}`} className={fieldControlClass} maxLength={500} value={note[key]} onChange={(event) => setNote({ ...note, [key]: event.target.value })} />
            ) : (
              <textarea id={`note-${key}`} rows={rows} maxLength={20_000} className={fieldControlClass} value={note[key]} onChange={(event) => setNote({ ...note, [key]: event.target.value })} />
            )}
            {hint && <p className="mt-1 text-xs text-ink-muted">{hint}</p>}
          </div>
        ))}
      </div>
      {dirty && <p className="mt-4 text-xs font-medium text-amber-700 dark:text-amber-300">Unsaved changes. Save before signing.</p>}
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
    </Card>
  );
}

function ChecksCard({ encounter }: { encounter: Encounter }) {
  const draft = encounter.status === "OPEN";
  if (encounter.codingStatus === "CODED" && !encounter.checks.length) {
    return (
      <Card title="Coding complete">
        <p className="flex items-start gap-2 text-sm text-ink">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-emerald-600" />
          Coded by {encounter.codedBy ?? "billing"}{encounter.codedAt ? ` on ${formatDate(encounter.codedAt)}` : ""}. Ready for charge entry.
        </p>
      </Card>
    );
  }
  return (
    <Card title={draft ? "Before signing" : "Before approving codes"} description="Checked by MedSync from this encounter's data.">
      {encounter.checks.length ? (
        <ul className="space-y-2.5">
          {encounter.checks.map((check) => (
            <li key={check.message} className="flex items-start gap-2 text-sm">
              {check.level === "error" ? (
                <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-red-600" />
              ) : (
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-600" />
              )}
              <span className="text-ink">
                <span className="sr-only">{check.level === "error" ? "Required: " : "Review: "}</span>
                {check.message}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-start gap-2 text-sm text-ink">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-emerald-600" />
          Nothing missing.
        </p>
      )}
    </Card>
  );
}

function ActionsCard({ encounter, onChange }: { encounter: Encounter; onChange: (encounter: Encounter) => void }) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<"sign" | "amend" | "query" | null>(null);
  const can = encounter.can;
  const blocking = encounter.checks.some((check) => check.level === "error");

  async function run(label: string, action: () => Promise<Encounter>) {
    setPending(label);
    setError("");
    try {
      onChange(await action());
      setDialog(null);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "The action could not be completed.");
    } finally {
      setPending(null);
    }
  }

  const anyAction = can.sign || can.amend || can.startCoding || can.askQuery || can.completeCoding || can.reopenCoding;
  if (!anyAction) return null;

  return (
    <Card title="Actions">
      <div className="flex flex-col gap-2">
        {can.sign && (
          <Button fullWidth disabled={blocking || pending !== null} onClick={() => setDialog("sign")}>Sign encounter</Button>
        )}
        {can.amend && <Button fullWidth variant="secondary" onClick={() => setDialog("amend")}>Amend note</Button>}
        {can.startCoding && (
          <Button fullWidth variant="secondary" loading={pending === "start"} disabled={pending !== null} onClick={() => void run("start", () => startCoding(encounter.id))}>
            Start coding review
          </Button>
        )}
        {can.completeCoding && (
          <Button fullWidth loading={pending === "complete"} disabled={blocking || pending !== null} onClick={() => void run("complete", () => completeCoding(encounter.id))}>
            Approve coding
          </Button>
        )}
        {can.askQuery && <Button fullWidth variant="secondary" disabled={pending !== null} onClick={() => setDialog("query")}>Ask the clinician</Button>}
        {can.reopenCoding && (
          <Button fullWidth variant="secondary" loading={pending === "reopen"} disabled={pending !== null} onClick={() => void run("reopen", () => reopenCoding(encounter.id))}>
            Reopen coding
          </Button>
        )}
      </div>
      {blocking && (can.sign || can.completeCoding) && <p className="mt-3 text-xs text-ink-muted">Resolve the required items above first.</p>}
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}

      <Dialog
        open={dialog === "sign"}
        onClose={() => setDialog(null)}
        size="sm"
        title="Sign this encounter?"
        description="Signing adds it to the patient's record and sends it to billing for coding. After that, changes are made as amendments that keep the original text."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)} disabled={pending !== null}>Not yet</Button>
            <Button loading={pending === "sign"} onClick={() => void run("sign", () => signEncounter(encounter.id).then((result) => (celebrate(), result)))}>Sign</Button>
          </>
        }
      >
        {encounter.checks.filter((check) => check.level === "warning").length > 0 && (
          <Alert tone="warning" title="Worth a second look">
            <ul className="list-disc pl-4">
              {encounter.checks.filter((check) => check.level === "warning").map((check) => <li key={check.message}>{check.message}</li>)}
            </ul>
          </Alert>
        )}
      </Dialog>

      {dialog === "amend" && (
        <AmendDialog encounter={encounter} pending={pending === "amend"} onClose={() => setDialog(null)} onSubmit={(input) => void run("amend", () => amendEncounter(encounter.id, input))} />
      )}
      {dialog === "query" && (
        <TextDialog
          title="Ask the clinician"
          description="Your question goes to the clinician's notifications. Coding pauses until they answer."
          label="Question"
          submitLabel="Send question"
          minLength={5}
          pending={pending === "query"}
          onClose={() => setDialog(null)}
          onSubmit={(text) => void run("query", () => askCodingQuery(encounter.id, text))}
        />
      )}
    </Card>
  );
}

function AmendDialog({
  encounter,
  pending,
  onClose,
  onSubmit,
}: {
  encounter: Encounter;
  pending: boolean;
  onClose: () => void;
  onSubmit: (input: Partial<Note> & { reason: string }) => void;
}) {
  const original = noteOf(encounter);
  const [note, setNote] = useState<Note>(original);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  function submit() {
    const changed = Object.fromEntries(NOTE_FIELDS.filter(({ key }) => note[key] !== original[key]).map(({ key }) => [key, note[key]]));
    if (!Object.keys(changed).length) return setError("Change the note before saving the amendment.");
    if (reason.trim().length < 5) return setError("Explain why you're amending the note.");
    onSubmit({ ...changed, reason: reason.trim() });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="Amend signed note"
      description="The original wording is kept in the amendment history."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={submit}>Save amendment</Button>
        </>
      }
    >
      <div className="space-y-4">
        {NOTE_FIELDS.map(({ key, label, rows }) => (
          <div key={key}>
            <label htmlFor={`amend-${key}`} className="mb-1.5 block text-sm font-semibold text-ink">{label}</label>
            <textarea id={`amend-${key}`} rows={Math.max(rows, 2)} maxLength={20_000} className={fieldControlClass} value={note[key]} onChange={(event) => setNote({ ...note, [key]: event.target.value })} />
          </div>
        ))}
        <div>
          <label htmlFor="amend-reason" className="mb-1.5 block text-sm font-semibold text-ink">Reason for amendment</label>
          <input id="amend-reason" className={fieldControlClass} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Added medication instructions" />
        </div>
        {encounter.codingStatus === "CODED" && (
          <Alert tone="info">Coding for this visit is approved. Amending sends it back to billing for review.</Alert>
        )}
        {error && <p role="alert" className="text-sm font-medium text-red-600">{error}</p>}
      </div>
    </Dialog>
  );
}

function TextDialog({
  title,
  description,
  label,
  submitLabel,
  minLength,
  pending,
  onClose,
  onSubmit,
}: {
  title: string;
  description: string;
  label: string;
  submitLabel: string;
  minLength: number;
  pending: boolean;
  onClose: () => void;
  onSubmit: (text: string) => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button
            loading={pending}
            onClick={() => {
              if (text.trim().length < minLength) return setError(`Write at least ${minLength} characters.`);
              onSubmit(text.trim());
            }}
          >
            {submitLabel}
          </Button>
        </>
      }
    >
      <label htmlFor="dialog-text" className="mb-1.5 block text-sm font-semibold text-ink">{label}</label>
      <textarea id="dialog-text" data-autofocus rows={4} maxLength={2000} className={fieldControlClass} value={text} onChange={(event) => setText(event.target.value)} />
      {error && <p role="alert" className="mt-2 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}

function QueriesCard({ encounter, timeZone, onChange }: { encounter: Encounter; timeZone: string; onChange: (encounter: Encounter) => void }) {
  const [answering, setAnswering] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  if (!encounter.codingQueries.length) return null;

  async function answer(queryId: string, text: string) {
    setPending(true);
    setError("");
    try {
      onChange(await answerCodingQuery(encounter.id, queryId, text));
      setAnswering(null);
    } catch (answerError) {
      setError(answerError instanceof Error ? answerError.message : "The answer could not be sent.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card title="Coding questions">
      <ul className="space-y-4">
        {encounter.codingQueries.map((query) => (
          <li key={query.id} className="text-sm">
            <p className="text-xs text-ink-muted">{query.askedBy ?? "Billing"} · {formatDateTimeIn(query.createdAt, timeZone)}</p>
            <p className="mt-1 whitespace-pre-wrap text-ink">{query.question}</p>
            {query.answer ? (
              <div className="mt-2 rounded-xl bg-surface-muted p-3">
                <p className="text-xs text-ink-muted">{query.answeredBy ?? "Clinician"} · {query.answeredAt ? formatDateTimeIn(query.answeredAt, timeZone) : ""}</p>
                <p className="mt-1 whitespace-pre-wrap text-ink">{query.answer}</p>
              </div>
            ) : encounter.can.answerQueries ? (
              <Button size="sm" className="mt-2" onClick={() => setAnswering(query.id)}>Answer</Button>
            ) : (
              <p className="mt-2"><StatusBadge tone="warning">Waiting for the clinician</StatusBadge></p>
            )}
          </li>
        ))}
      </ul>
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
      {answering && (
        <TextDialog
          title="Answer billing's question"
          description="If the note itself needs to change, amend it as well. Your answer is saved with the encounter."
          label="Answer"
          submitLabel="Send answer"
          minLength={2}
          pending={pending}
          onClose={() => setAnswering(null)}
          onSubmit={(text) => void answer(answering, text)}
        />
      )}
    </Card>
  );
}

function FollowUpsCard({ encounter, timeZone, onChange }: { encounter: Encounter; timeZone: string; onChange: (encounter: Encounter) => void }) {
  const today = todayIn(timeZone);
  const [open, setOpen] = useState(false);
  const [dueDate, setDueDate] = useState(addDays(today, 14));
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  if (!encounter.followUps.length && !encounter.can.addFollowUp) return null;

  async function submit() {
    if (reason.trim().length < 3) return setError("Add a short reason.");
    setPending(true);
    setError("");
    try {
      await createFollowUp({ encounterId: encounter.id, dueDate, reason: reason.trim() });
      onChange(await getEncounter(encounter.id));
      setOpen(false);
      setReason("");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The follow-up could not be saved.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card
      title="Follow-up"
      description="The front desk is notified to book it."
      actions={encounter.can.addFollowUp && !open ? <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Request</Button> : undefined}
    >
      {encounter.followUps.length > 0 && (
        <ul className="space-y-2">
          {encounter.followUps.map((followUp) => (
            <li key={followUp.id} className="flex items-start justify-between gap-3 text-sm">
              <span className="text-ink">Due {formatDate(followUp.dueDate, { utc: true })} · {followUp.reason}</span>
              <StatusBadge tone={FOLLOW_UP_STATUS[followUp.status].tone}>{FOLLOW_UP_STATUS[followUp.status].label}</StatusBadge>
            </li>
          ))}
        </ul>
      )}
      {!encounter.followUps.length && !open && <p className="text-sm text-ink-muted">No follow-up requested.</p>}
      {open && (
        <div className="mt-3 space-y-3">
          <label className="block text-sm font-semibold text-ink">
            Due by
            <input type="date" min={today} className={`${fieldControlClass} mt-1.5`} value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {[["2 weeks", 14], ["1 month", 30], ["3 months", 90], ["6 months", 182]].map(([label, days]) => (
              <button key={label} type="button" className="rounded-lg px-2.5 py-1 text-xs font-semibold text-ink ring-1 ring-inset ring-line hover:ring-brand-blue/50" onClick={() => setDueDate(addDays(today, Number(days)))}>
                {label}
              </button>
            ))}
          </div>
          <label className="block text-sm font-semibold text-ink">
            Reason
            <input className={`${fieldControlClass} mt-1.5`} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Recheck blood pressure" />
          </label>
          {error && <p role="alert" className="text-sm font-medium text-red-600">{error}</p>}
          <div className="flex gap-2">
            <Button size="sm" loading={pending} onClick={() => void submit()}>Save follow-up</Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

function AmendmentsCard({ encounter, timeZone }: { encounter: Encounter; timeZone: string }) {
  if (!encounter.amendments.length) return null;
  return (
    <Card title="Amendment history" description="Each amendment keeps the text it replaced.">
      <ol className="space-y-4">
        {encounter.amendments.map((amendment) => (
          <li key={amendment.id} className="rounded-xl border border-line p-4 text-sm">
            <p className="font-semibold text-ink">{amendment.reason}</p>
            <p className="text-xs text-ink-muted">{amendment.author ?? "Clinician"} · {formatDateTimeIn(amendment.createdAt, timeZone)}</p>
            <details className="mt-2">
              <summary className="cursor-pointer text-xs font-semibold text-brand-blue">Show previous text</summary>
              <dl className="mt-2 space-y-2">
                {NOTE_FIELDS.map(({ key, label }) => (
                  <div key={key}>
                    <dt className="text-xs text-ink-muted">{label}</dt>
                    <dd className="whitespace-pre-wrap text-ink">{amendment.previous[key] || "—"}</dd>
                  </div>
                ))}
              </dl>
            </details>
          </li>
        ))}
      </ol>
    </Card>
  );
}
