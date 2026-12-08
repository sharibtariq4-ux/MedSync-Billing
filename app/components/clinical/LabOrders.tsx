// Website › shared component (components › clinical)
// What it does: Lab orders and their results on the health record.
"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import Card from "../ui/Card";
import Dialog from "../ui/Dialog";
import StatusBadge, { type StatusTone } from "../ui/StatusBadge";
import TextField, { fieldControlClass } from "../ui/TextField";
import Toggle from "../ui/Toggle";
import {
  cancelLab, collectLab, createLab, reviewLab, saveLabResults, shareLab, type LabFlag, type LabOrder, type LabResult,
} from "../../lib/health-client";
import { formatDate } from "../../lib/labels";
import { Labelled } from "./HealthItems";

const STATUS: Record<LabOrder["status"], { label: string; tone: StatusTone }> = {
  ORDERED: { label: "Ordered", tone: "info" },
  COLLECTED: { label: "Collected", tone: "info" },
  RESULTED: { label: "Needs review", tone: "warning" },
  REVIEWED: { label: "Reviewed", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};
const FLAG: Record<LabFlag, string> = { NORMAL: "Normal", LOW: "Low", HIGH: "High", ABNORMAL: "Abnormal" };
const BLANK: LabResult = { name: "", value: "", unit: "", range: "", flag: "NORMAL" };

type Action = { type: "new" } | { type: "results" | "review" | "cancel"; lab: LabOrder };

/** Lab orders and results. Pass patientId and onChanged to let a clinician manage them. */
export default function LabOrders({ labs, patientId, onChanged }: { labs: LabOrder[]; patientId?: string; onChanged?: () => Promise<void> }) {
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const canEdit = Boolean(patientId && onChanged);

  async function run(lab: LabOrder, work: () => Promise<unknown>) {
    setBusy(lab.id);
    setError("");
    try {
      await work();
      await onChanged?.();
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "The order couldn't be updated.");
    } finally {
      setBusy("");
    }
  }

  return (
    <Card
      title={canEdit ? "Lab orders and results" : "Test results"}
      description={canEdit ? "MedSync isn't connected to a lab: send the order yourself, then enter the results here." : "Results your care team has reviewed and shared with you. Ask them if you have questions."}
      actions={canEdit ? <Button size="sm" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setAction({ type: "new" })}>New order</Button> : undefined}
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      {!labs.length ? <p className="text-sm text-ink-muted">{canEdit ? "No lab orders yet." : "No shared results yet."}</p> : (
        <ul className="space-y-4">
          {labs.map((lab) => (
            <li key={lab.id} className="rounded-xl border border-line p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-ink">{lab.tests.join(", ")}</p>
                  <p className="text-xs text-ink-muted">
                    {[`Ordered ${formatDate(lab.createdAt)}`, lab.labName, lab.diagnosisCodes.join(", "), lab.resultedAt && `results ${formatDate(lab.resultedAt)}`].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {canEdit && lab.sharedWithPatient && <StatusBadge tone="neutral">Shared</StatusBadge>}
                  <StatusBadge tone={STATUS[lab.status].tone}>{STATUS[lab.status].label}</StatusBadge>
                </div>
              </div>
              {lab.instructions && <p className="mt-2 whitespace-pre-wrap text-ink-muted">{lab.instructions}</p>}
              {lab.results.length > 0 && <Results results={lab.results} />}
              {lab.reviewNote && <p className="mt-3 whitespace-pre-wrap text-ink"><strong>Note:</strong> {lab.reviewNote}</p>}
              {lab.cancelReason && <p className="mt-2 text-ink-muted">Cancelled: {lab.cancelReason}</p>}
              {canEdit && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {lab.status === "ORDERED" && <Button size="sm" variant="secondary" loading={busy === lab.id} onClick={() => void run(lab, () => collectLab(lab.id))}>Mark collected</Button>}
                  {["ORDERED", "COLLECTED", "RESULTED"].includes(lab.status) && (
                    <Button size="sm" variant="secondary" onClick={() => setAction({ type: "results", lab })}>{lab.status === "RESULTED" ? "Edit results" : "Enter results"}</Button>
                  )}
                  {lab.status === "RESULTED" && <Button size="sm" onClick={() => setAction({ type: "review", lab })}>Review</Button>}
                  {lab.status === "REVIEWED" && (
                    <Button size="sm" variant="secondary" loading={busy === lab.id} onClick={() => void run(lab, () => shareLab(lab.id, !lab.sharedWithPatient))}>
                      {lab.sharedWithPatient ? "Stop sharing" : "Share with patient"}
                    </Button>
                  )}
                  {["ORDERED", "COLLECTED"].includes(lab.status) && <Button size="sm" variant="ghost" onClick={() => setAction({ type: "cancel", lab })}>Cancel order</Button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {action && patientId && onChanged && (
        <ActionDialog
          action={action}
          patientId={patientId}
          onClose={() => setAction(null)}
          onDone={async () => {
            setAction(null);
            await onChanged().catch(() => setError("Saved, but the list couldn't be refreshed. Reload the page."));
          }}
        />
      )}
    </Card>
  );
}

function Results({ results }: { results: LabResult[] }) {
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-105 text-left text-sm">
        <thead className="border-b border-line text-xs text-ink-muted">
          <tr>
            <th scope="col" className="py-1.5 pr-3 font-semibold">Test</th>
            <th scope="col" className="px-3 py-1.5 font-semibold">Result</th>
            <th scope="col" className="px-3 py-1.5 font-semibold">Normal range</th>
            <th scope="col" className="py-1.5 pl-3 font-semibold">Flag</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {results.map((result, index) => (
            <tr key={`${result.name}-${index}`}>
              <td className="py-1.5 pr-3 text-ink">{result.name}</td>
              <td className={`px-3 py-1.5 ${result.flag === "NORMAL" ? "text-ink" : "font-semibold text-red-700 dark:text-red-300"}`}>{result.value} {result.unit}</td>
              <td className="px-3 py-1.5 text-ink-muted">{result.range || "—"}</td>
              <td className="py-1.5 pl-3 text-ink">{FLAG[result.flag]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const TITLE = { new: "New lab order", results: "Lab results", review: "Review results", cancel: "Cancel lab order" };

function ActionDialog({ action, patientId, onClose, onDone }: { action: Action; patientId: string; onClose: () => void; onDone: () => Promise<void> }) {
  const lab = action.type === "new" ? null : action.lab;
  const [form, setForm] = useState({ tests: "", labName: "", codes: "", instructions: "", note: "", reason: "" });
  const [share, setShare] = useState(false);
  const [results, setResults] = useState<LabResult[]>(() => (lab?.results.length ? lab.results : lab?.tests.map((name) => ({ ...BLANK, name })) ?? []));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const lines = (value: string) => value.split(/[\n,]/).map((part) => part.trim()).filter(Boolean);
  const setResult = (index: number, patch: Partial<LabResult>) => setResults((rows) => rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  const ready = action.type === "new"
    ? lines(form.tests).length > 0
    : action.type === "results"
      ? results.some((row) => row.name.trim() && row.value.trim())
      : action.type === "cancel" ? form.reason.trim().length >= 3 : true;

  async function save() {
    setSaving(true);
    setError("");
    try {
      if (action.type === "new") {
        await createLab(patientId, { tests: lines(form.tests), labName: form.labName, diagnosisCodes: lines(form.codes), instructions: form.instructions });
      } else if (action.type === "results") {
        await saveLabResults(action.lab.id, results.filter((row) => row.name.trim() && row.value.trim()));
      } else if (action.type === "review") {
        await reviewLab(action.lab.id, { note: form.note, share });
      } else {
        await cancelLab(action.lab.id, form.reason);
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "This couldn't be saved.");
      setSaving(false);
      return;
    }
    await onDone();
  }

  return (
    <Dialog
      open
      size={action.type === "results" ? "lg" : "md"}
      title={TITLE[action.type]}
      description={lab?.tests.join(", ")}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <Button variant={action.type === "cancel" ? "danger" : "primary"} loading={saving} disabled={!ready} onClick={() => void save()}>
            {action.type === "cancel" ? "Cancel order" : action.type === "review" ? "Mark reviewed" : "Save"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        {action.type === "new" && (
          <>
            <Labelled label="Tests (one per line)">
              <textarea data-autofocus className={fieldControlClass} rows={3} value={form.tests} onChange={(event) => setForm({ ...form, tests: event.target.value })} />
            </Labelled>
            <TextField label="Lab" maxLength={120} value={form.labName} onChange={(event) => setForm({ ...form, labName: event.target.value })} />
            <TextField label="Diagnosis codes" hint="ICD-10, separated by commas" value={form.codes} onChange={(event) => setForm({ ...form, codes: event.target.value })} />
            <Labelled label="Instructions">
              <textarea className={fieldControlClass} rows={2} maxLength={1000} value={form.instructions} onChange={(event) => setForm({ ...form, instructions: event.target.value })} />
            </Labelled>
          </>
        )}
        {action.type === "results" && (
          <>
            {results.map((row, index) => (
              <div key={index} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]">
                <input aria-label={`Test ${index + 1}`} placeholder="Test" maxLength={120} className={fieldControlClass} value={row.name} onChange={(event) => setResult(index, { name: event.target.value })} />
                <input aria-label={`Result ${index + 1}`} placeholder="Result" maxLength={120} className={fieldControlClass} value={row.value} onChange={(event) => setResult(index, { value: event.target.value })} />
                <input aria-label={`Unit ${index + 1}`} placeholder="Unit" maxLength={40} className={fieldControlClass} value={row.unit} onChange={(event) => setResult(index, { unit: event.target.value })} />
                <input aria-label={`Normal range ${index + 1}`} placeholder="Range" maxLength={80} className={fieldControlClass} value={row.range} onChange={(event) => setResult(index, { range: event.target.value })} />
                <select aria-label={`Flag ${index + 1}`} className={fieldControlClass} value={row.flag} onChange={(event) => setResult(index, { flag: event.target.value as LabFlag })}>
                  {(Object.keys(FLAG) as LabFlag[]).map((flag) => <option key={flag} value={flag}>{FLAG[flag]}</option>)}
                </select>
                <button type="button" aria-label={`Remove result ${index + 1}`} className="rounded-lg p-2 text-ink-muted hover:text-red-600" onClick={() => setResults((rows) => rows.filter((_, at) => at !== index))}>
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </div>
            ))}
            <Button size="sm" variant="secondary" disabled={results.length >= 100} onClick={() => setResults((rows) => [...rows, BLANK])}>Add a result</Button>
            <p className="text-xs text-ink-muted">Choose each flag from the lab&apos;s own report. MedSync doesn&apos;t work it out.</p>
          </>
        )}
        {action.type === "review" && lab && (
          <>
            <Results results={lab.results} />
            <Labelled label="Note (the patient sees it if you share the results)">
              <textarea className={fieldControlClass} rows={3} maxLength={2000} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} />
            </Labelled>
            <Toggle checked={share} onChange={setShare} label="Share these results with the patient" />
          </>
        )}
        {action.type === "cancel" && <TextField data-autofocus label="Reason" required maxLength={500} value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} />}
      </div>
    </Dialog>
  );
}
