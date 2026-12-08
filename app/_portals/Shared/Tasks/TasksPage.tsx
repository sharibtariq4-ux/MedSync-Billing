// Shared by several portals › Tasks · route /dashboard/tasks
// Page: Tasks staff give each other (or themselves), optionally about a patient.
"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import EmptyState from "@/app/components/ui/EmptyState";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import Spinner from "@/app/components/ui/Spinner";
import { listTasks, type StaffTask } from "@/app/lib/business-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import { TaskDialog, TaskRow } from "@/app/_portals/Shared/Tasks/TaskParts";

type Scope = "mine" | "created" | "all";
type Status = "OPEN" | "DONE";

/** Tasks staff give each other (or themselves), optionally about a patient. */
export default function TasksPage() {
  const [scope, setScope] = useState<Scope>("mine");
  const [status, setStatus] = useState<Status>("OPEN");
  const [tasks, setTasks] = useState<StaffTask[] | null>(null);
  const [canSeeAll, setCanSeeAll] = useState(false);
  const [openCount, setOpenCount] = useState(0);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<StaffTask | null | "new">(null);

  useEffect(() => {
    let cancelled = false;
    listTasks(scope, status)
      .then((result) => {
        if (cancelled) return;
        setTasks(result.tasks);
        setCanSeeAll(result.canSeeAll);
        setOpenCount(result.openAssignedToMe);
        setError("");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Tasks could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [scope, status, reload]);

  const refresh = () => setReload((value) => value + 1);
  const scopes: Array<{ key: Scope; label: string; count?: number }> = [
    { key: "mine", label: "Assigned to me", count: openCount || undefined },
    { key: "created", label: "I set" },
    ...(canSeeAll ? [{ key: "all" as const, label: "Everyone" }] : []),
  ];

  return (
    <>
      <PageHeader
        eyebrow="Workspace"
        title="Tasks"
        description="Give a colleague something to do — call a patient back, chase a form, order supplies — and see it through. Open tasks assigned to you also appear in My Work."
        actions={<Button icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setEditing("new")}>New task</Button>}
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs label="Whose tasks" value={scope} options={scopes} onChange={(value) => { setScope(value); setTasks(null); }} />
        <SegmentedTabs label="Status" value={status} options={[{ key: "OPEN", label: "Open" }, { key: "DONE", label: "Done" }]} onChange={(value) => { setStatus(value); setTasks(null); }} />
      </div>
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      {!tasks ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading tasks" /></div>
      ) : !tasks.length ? (
        <EmptyState
          title={status === "OPEN" ? "Nothing to do here" : "No finished tasks yet"}
          description={status === "OPEN" ? (scope === "mine" ? "No one has given you a task. Add one for yourself or a colleague." : "No open tasks.") : "Tasks you finish show up here."}
        />
      ) : (
        <Card>
          <ul className="divide-y divide-line">
            {tasks.map((task) => (
              <TaskRow key={task.id} task={task} onChanged={refresh} onEdit={setEditing} />
            ))}
          </ul>
        </Card>
      )}
      {editing && (
        <TaskDialog
          task={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
    </>
  );
}
