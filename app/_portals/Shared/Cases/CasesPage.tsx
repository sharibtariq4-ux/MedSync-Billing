// Shared by several portals › Cases · route /dashboard/cases
// Page: The "Cases" page. Multi-step work for a patient such as care management, appeals and grievances.
"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Plus, Workflow } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import EmptyState from "@/app/components/ui/EmptyState";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { inlineFieldClass } from "@/app/components/ui/TextField";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { getCaseOptions, listCases, type CaseOptions, type CaseSummary } from "@/app/lib/cases-client";
import { formatDate } from "@/app/lib/labels";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import { CASE_PRIORITY, CASE_STATUS, NewCaseDialog, WorkflowsDialog } from "@/app/_portals/Shared/Cases/parts";

const Loading = () => <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading cases" /></div>;

export default function CasesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Cases />
    </Suspense>
  );
}

/** Cases the practice is working. With ?patient=, only that patient's. */
function Cases() {
  const router = useRouter();
  const { user } = useAuth();
  const patientId = useSearchParams().get("patient") ?? undefined;
  const [options, setOptions] = useState<CaseOptions | null>(null);
  const [status, setStatus] = useState<"ACTIVE" | "CLOSED" | "ALL">("ACTIVE");
  const [whose, setWhose] = useState<"all" | "mine">("all");
  const [type, setType] = useState("");
  const [rows, setRows] = useState<CaseSummary[] | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<"new" | "workflows" | null>(null);
  const query = { status, mine: whose === "mine", type: type || undefined, patientId };

  useEffect(() => {
    let cancelled = false;
    getCaseOptions()
      .then((result) => !cancelled && setOptions(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Cases could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    listCases({ status, mine: whose === "mine", type: type || undefined, patientId })
      .then((result) => {
        if (cancelled) return;
        setRows(result);
        setError("");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Cases could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [status, whose, type, patientId]);

  return (
    <>
      {patientId && <Link href={`/dashboard/patients/${patientId}`} className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">← Patient record</Link>}
      <PageHeader
        eyebrow="Workspace"
        title={patientId ? "This patient's cases" : "Cases"}
        description="Care management, appeals, grievances and other work that takes several steps. Only staff with clinical access can see clinical cases."
        actions={
          <div className="flex flex-wrap gap-2">
            {options?.canManageWorkflows && <Button variant="secondary" icon={<Workflow className="size-4" aria-hidden="true" />} onClick={() => setDialog("workflows")}>Workflows</Button>}
            <Button icon={<Plus className="size-4" aria-hidden="true" />} disabled={!options} onClick={() => setDialog("new")}>New case</Button>
          </div>
        }
      />
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SegmentedTabs label="Whose cases" value={whose} options={[{ key: "all", label: "All" }, { key: "mine", label: "Mine" }]} onChange={(next) => { setRows(null); setWhose(next); }} />
        <SegmentedTabs label="Status" value={status} options={[{ key: "ACTIVE", label: "Open" }, { key: "CLOSED", label: "Closed" }, { key: "ALL", label: "All" }]} onChange={(next) => { setRows(null); setStatus(next); }} />
        <select aria-label="Kind of case" className={`${inlineFieldClass} py-2`} value={type} onChange={(event) => { setRows(null); setType(event.target.value); }}>
          <option value="">Every kind</option>
          {options?.types.map((row) => <option key={row.key} value={row.key}>{row.label}</option>)}
        </select>
      </div>
      <Card>
        {!rows ? !error && <Loading /> : !rows.length ? (
          <EmptyState title="No cases here" description="Open one to track work for a patient." />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <Link href={`/dashboard/cases/${row.id}`} className="font-semibold text-ink hover:text-brand-blue"><span className="font-mono">{row.number}</span> · {row.title}</Link>
                  <p className="text-xs text-ink-muted">
                    {row.patient.firstName} {row.patient.lastName} · {row.typeLabel} · {row.owner.name}
                    {row.dueDate ? ` · due ${formatDate(row.dueDate, { utc: true })}` : ""}
                    {row.stepsTotal ? ` · ${row.stepsDone} of ${row.stepsTotal} steps finished` : ""}
                  </p>
                  {row.nextStep && row.status !== "CLOSED" && <p className="text-xs text-ink">Next: {row.nextStep.title}{row.nextStep.dueDate ? `, due ${formatDate(row.nextStep.dueDate, { utc: true })}` : ""}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {row.overdue && <StatusBadge tone="danger">Late</StatusBadge>}
                  {row.priority !== "NORMAL" && <StatusBadge tone={CASE_PRIORITY[row.priority].tone}>{CASE_PRIORITY[row.priority].label}</StatusBadge>}
                  <StatusBadge tone={CASE_STATUS[row.status].tone}>{CASE_STATUS[row.status].label}</StatusBadge>
                </div>
              </li>
            ))}
          </ul>
        )}
        {rows && <LoadOlder key={JSON.stringify(query)} rows={rows} load={(after) => listCases({ ...query, after })} onLoaded={setRows} />}
      </Card>
      {options && dialog === "new" && (
        <NewCaseDialog options={options} userId={user.id} patientId={patientId} onClose={() => setDialog(null)} onCreated={(created) => router.push(`/dashboard/cases/${created.id}`)} />
      )}
      {options && dialog === "workflows" && <WorkflowsDialog options={options} onClose={() => setDialog(null)} onSaved={setOptions} />}
    </>
  );
}
