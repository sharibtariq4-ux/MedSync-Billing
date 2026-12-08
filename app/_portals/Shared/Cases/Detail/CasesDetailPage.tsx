// Shared by several portals › Cases › Detail · route /dashboard/cases/[id]
// Page: One case: its steps, notes and history, details and closing.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Labelled } from "@/app/components/clinical/HealthItems";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { addCaseNote, addCaseStep, getCase, getCaseOptions, setCaseStep, updateCase, type CaseDetail, type CaseOptions } from "@/app/lib/cases-client";
import { formatDate, formatDateTime } from "@/app/lib/labels";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import { CASE_PRIORITY, CASE_STATUS } from "@/app/_portals/Shared/Cases/parts";

const Loading = () => <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading case" /></div>;

export default function CasePage() {
  return (
    <Suspense fallback={<Loading />}>
      <CaseView />
    </Suspense>
  );
}

function CaseView() {
  const { id } = useParams<{ id: string }>();
  const [row, setRow] = useState<CaseDetail | null>(null);
  const [options, setOptions] = useState<CaseOptions | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [dialog, setDialog] = useState<"edit" | "close" | null>(null);
  const [outcome, setOutcome] = useState("");
  const [note, setNote] = useState("");
  const [step, setStep] = useState({ title: "", dueDate: "" });

  useEffect(() => {
    let cancelled = false;
    Promise.all([getCase(id), getCaseOptions()])
      .then(([found, choices]) => {
        if (cancelled) return;
        setRow(found);
        setOptions(choices);
      })
      .catch((failure: unknown) => !cancelled && setLoadError(failure instanceof Error ? failure.message : "The case could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function run(name: string, work: () => Promise<CaseDetail>, then?: () => void) {
    setBusy(name);
    setError("");
    try {
      setRow(await work());
      then?.();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "That couldn't be saved.");
    } finally {
      setBusy("");
    }
  }

  if (loadError) return <Alert tone="error" title="Case unavailable">{loadError}</Alert>;
  if (!row || !options) return <Loading />;
  const active = row.status !== "CLOSED";

  return (
    <>
      <Link href="/dashboard/cases" className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">← Cases</Link>
      <PageHeader
        eyebrow={`${row.number} · ${row.typeLabel}`}
        title={row.title}
        description={<>For <Link href={`/dashboard/patients/${row.patient.id}`} className="font-semibold text-brand-blue hover:text-teal">{row.patient.firstName} {row.patient.lastName}</Link>. Opened by {row.createdBy} on {formatDate(row.createdAt)}.</>}
        actions={
          <div className="flex flex-wrap gap-2">
            {active && <Button variant="secondary" onClick={() => setDialog("edit")}>Edit</Button>}
            {active && (
              <Button variant="secondary" loading={busy === "hold"} onClick={() => void run("hold", () => updateCase(id, { status: row.status === "OPEN" ? "ON_HOLD" : "OPEN" }))}>
                {row.status === "OPEN" ? "Put on hold" : "Take off hold"}
              </Button>
            )}
            {active
              ? <Button onClick={() => setDialog("close")}>Close case</Button>
              : <Button variant="secondary" loading={busy === "reopen"} onClick={() => void run("reopen", () => updateCase(id, { status: "OPEN" }))}>Reopen</Button>}
          </div>
        }
      />
      {error && !dialog && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          <Card title="Steps">
            {!row.steps.length ? <p className="text-sm text-ink-muted">No steps yet.</p> : (
              <ol className="divide-y divide-line">
                {row.steps.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <div>
                      <p className={item.status === "OPEN" ? "font-semibold text-ink" : "text-ink-muted line-through"}>{item.title}</p>
                      <p className="text-xs text-ink-muted">
                        {[item.dueDate && `Due ${formatDate(item.dueDate, { utc: true })}`, item.completedAt && `${item.status === "DONE" ? "Done" : "Skipped"} ${formatDate(item.completedAt)} by ${item.completedBy}`].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {item.overdue && <StatusBadge tone="danger">Late</StatusBadge>}
                      {active && item.status === "OPEN" && (
                        <>
                          <Button size="sm" aria-label={`Mark done: ${item.title}`} loading={busy === item.id} onClick={() => void run(item.id, () => setCaseStep(id, item.id, "DONE"))}>Done</Button>
                          <Button size="sm" variant="ghost" aria-label={`Skip: ${item.title}`} disabled={busy !== ""} onClick={() => void run(item.id, () => setCaseStep(id, item.id, "SKIPPED"))}>Skip</Button>
                        </>
                      )}
                      {active && item.status !== "OPEN" && (
                        <Button size="sm" variant="ghost" aria-label={`Undo: ${item.title}`} disabled={busy !== ""} onClick={() => void run(item.id, () => setCaseStep(id, item.id, "OPEN"))}>Undo</Button>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {active && (
              <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4">
                <TextField className="min-w-48 flex-1" label="New step" maxLength={200} value={step.title} onChange={(event) => setStep({ ...step, title: event.target.value })} />
                <TextField label="Step due date" type="date" value={step.dueDate} onChange={(event) => setStep({ ...step, dueDate: event.target.value })} />
                <Button variant="secondary" loading={busy === "step"} disabled={!step.title.trim()} onClick={() => void run("step", () => addCaseStep(id, step), () => setStep({ title: "", dueDate: "" }))}>Add step</Button>
              </div>
            )}
          </Card>
          <Card title="Notes and history" description="Notes can't be changed or deleted. Add another note to correct one.">
            <div className="space-y-2">
              <textarea aria-label="New note" className={fieldControlClass} rows={3} maxLength={5000} value={note} onChange={(event) => setNote(event.target.value)} />
              <Button size="sm" loading={busy === "note"} disabled={!note.trim()} onClick={() => void run("note", () => addCaseNote(id, note), () => setNote(""))}>Add note</Button>
            </div>
            <ul className="mt-4 divide-y divide-line border-t border-line">
              {row.notes.map((item) => (
                <li key={item.id} className="py-3 text-sm">
                  <p className="text-xs text-ink-muted">{item.author} · {formatDateTime(item.createdAt)}{item.kind === "CHANGE" ? " · change" : ""}</p>
                  <p className={`mt-1 whitespace-pre-wrap wrap-break-word ${item.kind === "CHANGE" ? "text-ink-muted" : "text-ink"}`}>{item.body}</p>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <aside>
          <Card title="Details">
            <div className="mb-4 flex flex-wrap gap-2">
              <StatusBadge tone={CASE_STATUS[row.status].tone}>{CASE_STATUS[row.status].label}</StatusBadge>
              <StatusBadge tone={CASE_PRIORITY[row.priority].tone}>{CASE_PRIORITY[row.priority].label} priority</StatusBadge>
            </div>
            <dl className="space-y-3 text-sm">
              <div><dt className="text-xs text-ink-muted">Owner</dt><dd className="text-ink">{row.owner.name}</dd></div>
              <div><dt className="text-xs text-ink-muted">Due</dt><dd className="text-ink">{row.dueDate ? formatDate(row.dueDate, { utc: true }) : "No due date"}</dd></div>
              <div><dt className="text-xs text-ink-muted">Summary</dt><dd className="whitespace-pre-wrap text-ink">{row.summary || "None"}</dd></div>
              {row.outcome && <div><dt className="text-xs text-ink-muted">Outcome{row.closedAt ? ` · ${formatDate(row.closedAt)}` : ""}</dt><dd className="whitespace-pre-wrap text-ink">{row.outcome}</dd></div>}
            </dl>
          </Card>
        </aside>
      </div>
      {dialog === "close" && (
        <Dialog
          open
          size="sm"
          title="Close this case"
          description={row.steps.some((item) => item.status === "OPEN") ? "Some steps aren't finished. They'll stay open in the record." : undefined}
          onClose={() => setDialog(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setDialog(null)}>Cancel</Button>
              <Button loading={busy === "close"} disabled={!outcome.trim()} onClick={() => void run("close", () => updateCase(id, { status: "CLOSED", outcome }), () => { setDialog(null); setOutcome(""); })}>Save and close</Button>
            </>
          }
        >
          {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
          <Labelled label="Outcome">
            <textarea data-autofocus className={fieldControlClass} rows={4} maxLength={2000} value={outcome} onChange={(event) => setOutcome(event.target.value)} />
          </Labelled>
        </Dialog>
      )}
      {dialog === "edit" && (
        <EditDialog
          row={row}
          options={options}
          error={error}
          saving={busy === "edit"}
          onClose={() => setDialog(null)}
          onSave={(input) => void run("edit", () => updateCase(id, input), () => setDialog(null))}
        />
      )}
    </>
  );
}

function EditDialog({ row, options, error, saving, onClose, onSave }: { row: CaseDetail; options: CaseOptions; error: string; saving: boolean; onClose: () => void; onSave: (input: Parameters<typeof updateCase>[1]) => void }) {
  const [form, setForm] = useState({ title: row.title, summary: row.summary ?? "", priority: row.priority as string, ownerId: row.owner.id, dueDate: row.dueDate ?? "" });
  const clinical = options.types.find((type) => type.key === row.type)?.clinical ?? false;
  const owners = options.staff.filter((person) => !clinical || person.clinical);
  return (
    <Dialog
      open
      title="Edit case"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          {/* An owner who has left is sent only if it was changed. */}
          <Button loading={saving} disabled={!form.title.trim()} onClick={() => onSave({ ...form, ownerId: form.ownerId === row.owner.id ? undefined : form.ownerId })}>Save</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {error && <div className="sm:col-span-2"><Alert tone="error">{error}</Alert></div>}
        <TextField className="sm:col-span-2" label="Title" required maxLength={200} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
        <Labelled label="Summary" className="sm:col-span-2">
          <textarea className={fieldControlClass} rows={4} maxLength={5000} value={form.summary} onChange={(event) => setForm({ ...form, summary: event.target.value })} />
        </Labelled>
        <Labelled label="Owner">
          <select className={fieldControlClass} value={form.ownerId} onChange={(event) => setForm({ ...form, ownerId: event.target.value })}>
            {!owners.some((person) => person.id === row.owner.id) && <option value={row.owner.id}>{row.owner.name} (can&apos;t own it any more)</option>}
            {owners.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select>
        </Labelled>
        <Labelled label="Priority">
          <select className={fieldControlClass} value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>
            {Object.entries(CASE_PRIORITY).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
          </select>
        </Labelled>
        <TextField label="Due date" type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} />
      </div>
    </Dialog>
  );
}
