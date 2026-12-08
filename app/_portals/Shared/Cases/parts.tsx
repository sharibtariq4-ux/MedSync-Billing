// Shared by several portals › Cases
// Part of this tab: Case status and priority labels, the new case dialog and the case workflows dialog.
"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Labelled } from "@/app/components/clinical/HealthItems";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import type { StatusTone } from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import { listPatientsFromApi, type ApiPatientRecord } from "@/app/lib/api-client";
import { createCase, saveCaseWorkflow, type CaseDetail, type CaseOptions, type CasePriority, type CaseStatus, type CaseWorkflow } from "@/app/lib/cases-client";

export const CASE_STATUS: Record<CaseStatus, { label: string; tone: StatusTone }> = {
  OPEN: { label: "Open", tone: "info" },
  ON_HOLD: { label: "On hold", tone: "warning" },
  CLOSED: { label: "Closed", tone: "neutral" },
};
export const CASE_PRIORITY: Record<CasePriority, { label: string; tone: StatusTone }> = {
  LOW: { label: "Low", tone: "neutral" },
  NORMAL: { label: "Normal", tone: "neutral" },
  HIGH: { label: "High", tone: "warning" },
  URGENT: { label: "Urgent", tone: "danger" },
};

const message = (error: unknown) => (error instanceof Error ? error.message : "This couldn't be saved.");

/** Opens a case. With `patient`, it's for that patient. */
export function NewCaseDialog({ options, userId, patientId, onClose, onCreated }: { options: CaseOptions; userId: string; patientId?: string; onClose: () => void; onCreated: (created: CaseDetail) => void }) {
  const [patients, setPatients] = useState<ApiPatientRecord[] | null>(null);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState({ patientId: patientId ?? "", type: options.types[0]?.key ?? "", title: "", summary: "", priority: "NORMAL", ownerId: userId, dueDate: "", workflowId: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));

  useEffect(() => {
    let cancelled = false;
    listPatientsFromApi()
      .then((rows) => !cancelled && setPatients(rows.filter((row) => row.status === "ACTIVE" || row.id === patientId)))
      .catch((loadError: unknown) => !cancelled && setError(message(loadError)));
    return () => {
      cancelled = true;
    };
  }, [patientId]);

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (patients ?? []).filter((row) => row.id === form.patientId || !term || `${row.firstName} ${row.lastName}`.toLowerCase().includes(term)).slice(0, 100);
  }, [patients, search, form.patientId]);
  const clinical = options.types.find((type) => type.key === form.type)?.clinical ?? false;
  const owners = options.staff.filter((person) => !clinical || person.clinical);
  const workflows = options.workflows.filter((row) => row.active && row.type === form.type);
  const ownerId = owners.some((person) => person.id === form.ownerId) ? form.ownerId : "";

  async function save() {
    setSaving(true);
    setError("");
    try {
      onCreated(await createCase({ ...form, ownerId, workflowId: form.workflowId || undefined }));
    } catch (saveError) {
      setError(message(saveError));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title="New case"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={saving} disabled={!form.patientId || !form.title.trim() || !ownerId} onClick={() => void save()}>Open case</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {error && <div className="sm:col-span-2"><Alert tone="error">{error}</Alert></div>}
        {!patientId && <TextField label="Find a patient" placeholder="Name" value={search} onChange={(event) => setSearch(event.target.value)} />}
        <Labelled label="Patient">
          <select className={fieldControlClass} disabled={Boolean(patientId)} value={form.patientId} onChange={(event) => set({ patientId: event.target.value })}>
            <option value="">{patients ? "Choose a patient" : "Loading…"}</option>
            {matches.map((row) => <option key={row.id} value={row.id}>{row.lastName}, {row.firstName}{row.dateOfBirth ? ` · born ${row.dateOfBirth.slice(0, 10)}` : ""}</option>)}
          </select>
        </Labelled>
        <Labelled label="Kind of case">
          <select className={fieldControlClass} value={form.type} onChange={(event) => set({ type: event.target.value, workflowId: "" })}>
            {options.types.map((type) => <option key={type.key} value={type.key}>{type.label}{type.clinical ? " (clinical)" : ""}</option>)}
          </select>
        </Labelled>
        <Labelled label="Workflow">
          <select className={fieldControlClass} value={form.workflowId} onChange={(event) => set({ workflowId: event.target.value })}>
            <option value="">None</option>
            {workflows.map((row) => <option key={row.id} value={row.id}>{row.name} ({row.steps.length} step{row.steps.length === 1 ? "" : "s"})</option>)}
          </select>
        </Labelled>
        <TextField className="sm:col-span-2" label="Title" required maxLength={200} value={form.title} onChange={(event) => set({ title: event.target.value })} />
        <Labelled label="Summary" className="sm:col-span-2">
          <textarea className={fieldControlClass} rows={3} maxLength={5000} value={form.summary} onChange={(event) => set({ summary: event.target.value })} />
        </Labelled>
        <Labelled label="Owner">
          <select className={fieldControlClass} value={ownerId} onChange={(event) => set({ ownerId: event.target.value })}>
            <option value="">Choose who owns it</option>
            {owners.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select>
        </Labelled>
        <Labelled label="Priority">
          <select className={fieldControlClass} value={form.priority} onChange={(event) => set({ priority: event.target.value })}>
            {Object.entries(CASE_PRIORITY).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
          </select>
        </Labelled>
        <TextField label="Due date" type="date" value={form.dueDate} onChange={(event) => set({ dueDate: event.target.value })} />
        {!clinical && <p className="text-xs text-ink-muted sm:col-span-2">Staff without access to clinical records can see this kind of case, so don&apos;t include clinical details.</p>}
      </div>
    </Dialog>
  );
}

const NEW_WORKFLOW: Omit<CaseWorkflow, "id"> = { name: "", type: "APPEAL", active: true, steps: [{ title: "", dueDays: 0 }] };

/** Administrators: the practice's own steps for each kind of case. */
export function WorkflowsDialog({ options, onClose, onSaved }: { options: CaseOptions; onClose: () => void; onSaved: (options: CaseOptions) => void }) {
  const [editing, setEditing] = useState<{ id: string | null; form: Omit<CaseWorkflow, "id"> } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const typeLabel = (key: string) => options.allTypes.find((type) => type.key === key)?.label ?? key;
  const form = editing?.form;
  const set = (patch: Partial<Omit<CaseWorkflow, "id">>) => setEditing((current) => (current ? { ...current, form: { ...current.form, ...patch } } : current));
  const setStep = (index: number, patch: Partial<CaseWorkflow["steps"][number]>) => form && set({ steps: form.steps.map((step, at) => (at === index ? { ...step, ...patch } : step)) });

  async function save() {
    if (!editing) return;
    setSaving(true);
    setError("");
    try {
      onSaved(await saveCaseWorkflow(editing.id, { ...editing.form, steps: editing.form.steps.filter((step) => step.title.trim()) }));
      setEditing(null);
    } catch (saveError) {
      setError(message(saveError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      size="lg"
      title={editing ? (editing.id ? "Edit workflow" : "New workflow") : "Case workflows"}
      description={editing ? "Cases that are already open keep the steps they started with." : "A workflow adds its steps and due dates to a new case."}
      onClose={onClose}
      footer={editing ? (
        <>
          <Button variant="ghost" onClick={() => setEditing(null)}>Back</Button>
          <Button loading={saving} disabled={!form?.name.trim() || !form.steps.some((step) => step.title.trim())} onClick={() => void save()}>Save workflow</Button>
        </>
      ) : (
        <Button icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setEditing({ id: null, form: NEW_WORKFLOW })}>New workflow</Button>
      )}
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      {!form ? (
        !options.workflows.length ? <p className="text-sm text-ink-muted">No workflows yet.</p> : (
          <ul className="divide-y divide-line">
            {options.workflows.map(({ id, ...row }) => (
              <li key={id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="font-semibold text-ink">{row.name}{row.active ? "" : " (off)"}</p>
                  <p className="text-xs text-ink-muted">{typeLabel(row.type)} · {row.steps.map((step) => step.title).join(" → ")}</p>
                </div>
                <Button size="sm" variant="secondary" aria-label={`Edit ${row.name}`} onClick={() => setEditing({ id, form: row })}>Edit</Button>
              </li>
            ))}
          </ul>
        )
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Workflow name" required maxLength={120} value={form.name} onChange={(event) => set({ name: event.target.value })} />
            <Labelled label="Kind of case">
              <select className={fieldControlClass} value={form.type} onChange={(event) => set({ type: event.target.value })}>
                {options.allTypes.map((type) => <option key={type.key} value={type.key}>{type.label}</option>)}
              </select>
            </Labelled>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-ink">Steps, and how many days after opening each is due</legend>
            {form.steps.map((step, index) => (
              <div key={index} className="flex items-center gap-2">
                <input aria-label={`Step ${index + 1}`} placeholder="Step" maxLength={200} className={`${fieldControlClass} min-w-0 flex-1`} value={step.title} onChange={(event) => setStep(index, { title: event.target.value })} />
                <input
                  aria-label={`Step ${index + 1} due after days`}
                  type="number"
                  min={0}
                  max={730}
                  className={`${fieldControlClass} max-w-24`}
                  value={step.dueDays}
                  onChange={(event) => setStep(index, { dueDays: Math.max(0, Math.min(730, Math.trunc(Number(event.target.value) || 0))) })}
                />
                <button type="button" aria-label={`Remove step ${index + 1}`} disabled={form.steps.length === 1} className="rounded-lg p-2 text-ink-muted hover:text-red-600 disabled:opacity-40" onClick={() => set({ steps: form.steps.filter((_, at) => at !== index) })}>
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </div>
            ))}
            <Button size="sm" variant="secondary" disabled={form.steps.length >= 50} onClick={() => set({ steps: [...form.steps, { title: "", dueDays: form.steps.at(-1)?.dueDays ?? 0 }] })}>Add step</Button>
          </fieldset>
          <Toggle checked={form.active} onChange={(active) => set({ active })} label="Available for new cases" />
          <p className="text-xs text-ink-muted">Check payer and legal deadlines yourself, especially for appeals and grievances. MedSync only uses the days you enter.</p>
        </div>
      )}
    </Dialog>
  );
}
