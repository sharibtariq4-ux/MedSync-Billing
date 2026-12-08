// Shared by several portals › Tasks
// Part of this tab: A staff task row and the new or edit task dialog.
"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Check, Pencil, RotateCcw, Trash2 } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { listPatientsFromApi, type ApiPatientRecord } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import {
  createTask,
  deleteTask,
  listTaskAssignees,
  PRIORITY_LABELS,
  setTaskStatus,
  updateTask,
  type StaffTask,
  type TaskAssignee,
  type TaskPriority,
} from "@/app/lib/business-client";
import { formatDate } from "@/app/lib/labels";

/** One task in a list, with complete / reopen / edit / delete controls. */
export function TaskRow({ task, onChanged, onEdit, showPatient = true }: { task: StaffTask; onChanged: () => void; onEdit: (task: StaffTask) => void; showPatient?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const done = task.status === "DONE";

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      onChanged();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "The task could not be changed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex items-start gap-3 py-3">
      <button
        type="button"
        disabled={!task.can.complete || busy}
        onClick={() => void run(() => setTaskStatus(task.id, done ? "OPEN" : "DONE"))}
        aria-label={done ? `Reopen: ${task.title}` : `Mark done: ${task.title}`}
        title={done ? "Reopen" : "Mark done"}
        className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition disabled:cursor-not-allowed disabled:opacity-50 ${
          done ? "border-emerald-600 bg-emerald-600 text-white" : "border-line text-transparent hover:border-emerald-600 hover:text-emerald-600"
        }`}
      >
        <Check className="size-3.5" aria-hidden="true" />
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className={`font-semibold ${done ? "text-ink-muted line-through" : "text-ink"}`}>{task.title}</p>
          {task.priority !== "NORMAL" && !done && <StatusBadge tone={task.priority === "HIGH" ? "danger" : "neutral"}>{PRIORITY_LABELS[task.priority]} priority</StatusBadge>}
          {task.overdue && <StatusBadge tone="warning">Overdue</StatusBadge>}
        </div>
        {task.details && <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink-muted">{task.details}</p>}
        <p className="mt-1 text-xs text-ink-muted">
          {task.dueDate && <span className={task.overdue ? "font-semibold text-amber-700 dark:text-amber-300" : ""}>Due {formatDate(task.dueDate, { utc: true })} · </span>}
          For {task.assignee.name} · set by {task.createdBy.name}
          {showPatient && task.patient && (
            <>
              {" · "}
              <Link href={`/dashboard/patients/${task.patient.id}`} className="font-semibold text-brand-blue hover:text-teal">{task.patient.name}</Link>
            </>
          )}
          {done && task.completedAt && <> · done {formatDate(task.completedAt)}</>}
        </p>
        {error && <div className="mt-2"><Alert tone="error">{error}</Alert></div>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {done && task.can.complete && (
          <button type="button" className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink" aria-label="Reopen task" disabled={busy} onClick={() => void run(() => setTaskStatus(task.id, "OPEN"))}>
            <RotateCcw className="size-4" aria-hidden="true" />
          </button>
        )}
        {task.can.edit && !done && (
          <button type="button" className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink" aria-label="Edit task" onClick={() => onEdit(task)}>
            <Pencil className="size-4" aria-hidden="true" />
          </button>
        )}
        {task.can.delete && (
          <button
            type="button"
            className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted hover:text-red-600"
            aria-label="Delete task"
            disabled={busy}
            onClick={() => {
              if (window.confirm("Delete this task?")) void run(() => deleteTask(task.id));
            }}
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </li>
  );
}

/** Create or edit a task. Pass `patient` to fix the task to one patient. */
export function TaskDialog({
  task,
  patient,
  onClose,
  onSaved,
}: {
  task?: StaffTask | null;
  patient?: { id: string; name: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const { user } = useAuth();
  const [assignees, setAssignees] = useState<TaskAssignee[] | null>(null);
  const [title, setTitle] = useState(task?.title ?? "");
  const [details, setDetails] = useState(task?.details ?? "");
  const [assigneeId, setAssigneeId] = useState(task?.assignee.id ?? user?.id ?? "");
  const [dueDate, setDueDate] = useState(task?.dueDate ?? "");
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? "NORMAL");
  const [linked, setLinked] = useState<{ id: string; name: string } | null>(patient ?? task?.patient ?? null);
  const [patients, setPatients] = useState<ApiPatientRecord[] | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listTaskAssignees()
      .then((rows) => !cancelled && setAssignees(rows))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Staff could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  const searching = !patient && !linked && query.trim().length > 0;
  useEffect(() => {
    if (!searching || patients) return;
    let cancelled = false;
    listPatientsFromApi()
      .then((rows) => !cancelled && setPatients(rows))
      .catch(() => !cancelled && setPatients([]));
    return () => {
      cancelled = true;
    };
  }, [searching, patients]);

  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    return (patients ?? []).filter((row) => `${row.firstName} ${row.lastName}`.toLowerCase().includes(term)).slice(0, 8);
  }, [patients, query]);

  async function submit() {
    setError("");
    if (!title.trim()) return setError("Give the task a title.");
    if (!assigneeId) return setError("Choose who should do it.");
    setBusy(true);
    const input = {
      title: title.trim(),
      details: details.trim() || null,
      assigneeId,
      dueDate: dueDate || null,
      priority,
      patientId: linked?.id ?? null,
    };
    try {
      if (task) await updateTask(task.id, input);
      else await createTask(input);
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The task could not be saved.");
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={task ? "Edit task" : "New task"}
      description="The person you choose sees it in My Work and gets a notification."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button loading={busy} onClick={() => void submit()}>{task ? "Save" : "Add task"}</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <TextField label="Task" maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Call back about lab results" required />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="task-details" className="mb-1.5 block text-sm font-semibold text-ink">Details <span className="font-normal text-ink-muted">(optional)</span></label>
          <textarea id="task-details" rows={3} maxLength={4000} className={fieldControlClass} value={details} onChange={(event) => setDetails(event.target.value)} />
        </div>
        <div>
          <label htmlFor="task-assignee" className="mb-1.5 block text-sm font-semibold text-ink">Who does it</label>
          <select id="task-assignee" className={fieldControlClass} value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)}>
            {!assignees && <option value={assigneeId}>Loading…</option>}
            {assignees?.map((row) => (
              <option key={row.id} value={row.id}>{row.id === user?.id ? `Me (${row.name})` : row.name}</option>
            ))}
          </select>
        </div>
        <TextField label="Due date" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
        <div>
          <label htmlFor="task-priority" className="mb-1.5 block text-sm font-semibold text-ink">Priority</label>
          <select id="task-priority" className={fieldControlClass} value={priority} onChange={(event) => setPriority(event.target.value as TaskPriority)}>
            <option value="HIGH">High</option>
            <option value="NORMAL">Normal</option>
            <option value="LOW">Low</option>
          </select>
        </div>
        <div>
          {linked ? (
            <div>
              <p className="mb-1.5 text-sm font-semibold text-ink">Patient</p>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 text-sm">
                <span className="truncate text-ink">{linked.name}</span>
                {!patient && <button type="button" className="text-xs font-semibold text-brand-blue hover:text-teal" onClick={() => setLinked(null)}>Remove</button>}
              </div>
            </div>
          ) : (
            <div className="relative">
              <TextField label="Patient (optional)" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name" />
              {searching && (
                <ul className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-line bg-surface shadow-lg" role="listbox" aria-label="Patients">
                  {!patients && <li className="px-3 py-2 text-sm text-ink-muted">Loading…</li>}
                  {patients && !matches.length && <li className="px-3 py-2 text-sm text-ink-muted">No matching patients.</li>}
                  {matches.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={false}
                        className="w-full px-3 py-2 text-left text-sm text-ink hover:bg-surface-muted"
                        onClick={() => {
                          setLinked({ id: row.id, name: `${row.firstName} ${row.lastName}` });
                          setQuery("");
                        }}
                      >
                        {row.firstName} {row.lastName}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
      {error && <div className="mt-4"><Alert tone="error">{error}</Alert></div>}
    </Dialog>
  );
}
