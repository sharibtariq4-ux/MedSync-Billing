// Shared by several portals › Patients › Detail
// Part of this tab: Staff tasks about this patient: open ones first, then recently finished.
"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import { listPatientTasks, type StaffTask } from "@/app/lib/business-client";
import { TaskDialog, TaskRow } from "@/app/_portals/Shared/Tasks/TaskParts";

/** Staff tasks about this patient: open ones first, then recently finished. */
export default function PatientTasksCard({ patientId, patientName }: { patientId: string; patientName: string }) {
  const [tasks, setTasks] = useState<StaffTask[] | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<StaffTask | null | "new">(null);
  const [showDone, setShowDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listPatientTasks(patientId)
      .then((result) => !cancelled && setTasks(result.tasks))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Tasks could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [patientId, reload]);

  const refresh = () => setReload((value) => value + 1);
  const open = tasks?.filter((task) => task.status === "OPEN") ?? [];
  const done = tasks?.filter((task) => task.status === "DONE") ?? [];

  return (
    <Card
      title="Tasks"
      description="Follow-up jobs for the team about this patient."
      actions={<Button size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setEditing("new")}>Add task</Button>}
    >
      {error && <div className="mb-3"><Alert tone="error">{error}</Alert></div>}
      {tasks && !open.length && <p className="text-sm text-ink-muted">No open tasks.</p>}
      {open.length > 0 && (
        <ul className="divide-y divide-line">
          {open.map((task) => <TaskRow key={task.id} task={task} onChanged={refresh} onEdit={setEditing} showPatient={false} />)}
        </ul>
      )}
      {done.length > 0 && (
        <div className="mt-3">
          <button type="button" className="text-sm font-semibold text-brand-blue hover:text-teal" onClick={() => setShowDone((value) => !value)} aria-expanded={showDone}>
            {showDone ? "Hide" : "Show"} {done.length} finished task{done.length === 1 ? "" : "s"}
          </button>
          {showDone && (
            <ul className="mt-1 divide-y divide-line">
              {done.map((task) => <TaskRow key={task.id} task={task} onChanged={refresh} onEdit={setEditing} showPatient={false} />)}
            </ul>
          )}
        </div>
      )}
      {editing && (
        <TaskDialog
          task={editing === "new" ? null : editing}
          patient={{ id: patientId, name: patientName }}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
    </Card>
  );
}
