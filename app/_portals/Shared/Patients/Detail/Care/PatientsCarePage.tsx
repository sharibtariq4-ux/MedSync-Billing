// Shared by several portals › Patients › Detail › Care · route /dashboard/patients/[id]/care
// Page: The "Care plan" page. Treatment plans with goals, how often the patient is seen and progress so far, and scored questionnaires over time.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import { listBookableProviders, type BookableProvider } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDate } from "@/app/lib/labels";
import { getFormScores, listTreatmentPlans, saveTreatmentPlan, type Goal, type ScoreSeries, type TreatmentPlan } from "@/app/lib/practice-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

export default function PatientCarePage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>}>
      <Care />
    </Suspense>
  );
}

const PLAN_STATUS = { ACTIVE: { label: "Active", tone: "info" }, COMPLETED: { label: "Completed", tone: "success" }, CANCELLED: { label: "Cancelled", tone: "neutral" } } as const;
const GOAL_STATUS: Record<Goal["status"], string> = { OPEN: "Working on it", MET: "Met", DROPPED: "Dropped" };

/** Clinicians: treatment plans with goals and progress, and questionnaire scores over time. */
function Care() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const canWrite = can("clinical.write");
  const [plans, setPlans] = useState<TreatmentPlan[] | null>(null);
  const [scores, setScores] = useState<ScoreSeries[]>([]);
  const [providers, setProviders] = useState<BookableProvider[]>([]);
  const [editing, setEditing] = useState<TreatmentPlan | "new" | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listTreatmentPlans(id), getFormScores(id), listBookableProviders()])
      .then(([planList, scoreList, providerList]) => {
        if (cancelled) return;
        setPlans(planList);
        setScores(scoreList);
        setProviders(providerList);
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The care plan could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id, reload]);

  async function setGoal(plan: TreatmentPlan, goal: Goal, status: Goal["status"]) {
    try {
      await saveTreatmentPlan(plan.id, { goals: plan.goals.map((item) => (item.id === goal.id ? { ...item, status } : item)) });
      setReload((value) => value + 1);
    } catch (goalError) {
      setError(goalError instanceof Error ? goalError.message : "The goal couldn't be updated.");
    }
  }

  return (
    <>
      <Link href={`/dashboard/patients/${id}`} className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">← Patient record</Link>
      <PageHeader
        eyebrow="Clinical"
        title="Care plan"
        description="Treatment plans with goals, how often the patient is seen and progress so far, and scored questionnaires over time."
        actions={canWrite ? <Button onClick={() => setEditing("new")} icon={<Plus className="size-4" aria-hidden="true" />}>New treatment plan</Button> : undefined}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!plans ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>
      ) : (
        <div className="space-y-6">
          {!plans.length && <Card><p className="text-sm text-ink-muted">No treatment plans yet.</p></Card>}
          {plans.map((plan) => (
            <Card
              key={plan.id}
              title={plan.title}
              description={`${plan.provider?.fullName ?? "Any provider"} · from ${formatDate(plan.startDate, { utc: true })}${plan.endDate ? ` to ${formatDate(plan.endDate, { utc: true })}` : ""}${plan.frequency ? ` · ${plan.frequency}` : ""}${plan.sharedWithPatient ? " · shared with patient" : ""}`}
              actions={
                <div className="flex items-center gap-2">
                  <StatusBadge tone={PLAN_STATUS[plan.status].tone}>{PLAN_STATUS[plan.status].label}</StatusBadge>
                  {canWrite && <Button size="sm" variant="secondary" onClick={() => setEditing(plan)}>Edit</Button>}
                </div>
              }
            >
              <div className="grid gap-4 text-sm md:grid-cols-[1fr_220px]">
                <ul className="space-y-2">
                  {plan.goals.map((goal) => (
                    <li key={goal.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2">
                      <span className={goal.status === "DROPPED" ? "text-ink-muted line-through" : "text-ink"}>{goal.text}</span>
                      {canWrite ? (
                        <select className="rounded-lg border border-line bg-surface px-2 py-1 text-xs text-ink" aria-label={`Status of ${goal.text}`} value={goal.status} onChange={(event) => void setGoal(plan, goal, event.target.value as Goal["status"])}>
                          {(Object.keys(GOAL_STATUS) as Goal["status"][]).map((status) => <option key={status} value={status}>{GOAL_STATUS[status]}</option>)}
                        </select>
                      ) : (
                        <StatusBadge tone={goal.status === "MET" ? "success" : "neutral"}>{GOAL_STATUS[goal.status]}</StatusBadge>
                      )}
                    </li>
                  ))}
                  {!plan.goals.length && <li className="text-ink-muted">No goals set.</li>}
                </ul>
                <dl className="space-y-2 rounded-xl bg-surface-muted p-3">
                  <div><dt className="text-xs text-ink-muted">Visits</dt><dd className="font-semibold text-ink">{plan.visitsDone}{plan.plannedVisits ? ` of ${plan.plannedVisits}` : ""} completed</dd></div>
                  {plan.plannedVisits ? (
                    <div className="h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
                      <div className="h-full bg-teal" style={{ width: `${Math.min(100, (plan.visitsDone / plan.plannedVisits) * 100)}%` }} />
                    </div>
                  ) : null}
                  <div><dt className="text-xs text-ink-muted">Goals met</dt><dd className="font-semibold text-ink">{plan.goalsMet} of {plan.goals.filter((goal) => goal.status !== "DROPPED").length}</dd></div>
                  {plan.checkIns.length > 0 && (
                    <div>
                      <dt className="text-xs text-ink-muted">Patient check-ins</dt>
                      <dd>
                        <ul className="mt-1 space-y-1.5">
                          {plan.checkIns.slice(0, 5).map((row) => (
                            <li key={row.id} className="text-ink"><strong>{row.progress}/10</strong> <span className="text-xs text-ink-muted">{formatDate(row.createdAt)}</span>{row.note && <span className="block text-xs">{row.note}</span>}</li>
                          ))}
                        </ul>
                      </dd>
                    </div>
                  )}
                  {plan.notes && <div><dt className="text-xs text-ink-muted">Notes</dt><dd className="whitespace-pre-wrap text-ink">{plan.notes}</dd></div>}
                </dl>
              </div>
            </Card>
          ))}

          <Card title="Questionnaire scores" description="Scored questionnaires (PHQ-9, GAD-7…) completed by the patient, oldest to newest.">
            {!scores.length ? (
              <p className="text-sm text-ink-muted">No scored questionnaires yet. Send one from the patient&apos;s Forms page.</p>
            ) : (
              <div className="grid gap-6 md:grid-cols-2">
                {scores.map((series) => <ScoreChart key={series.templateId} series={series} />)}
              </div>
            )}
          </Card>
        </div>
      )}
      {editing && (
        <PlanDialog
          patientId={id}
          plan={editing === "new" ? null : editing}
          providers={providers}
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

/** A small line chart of scores (no chart library): higher is worse on PHQ-9/GAD-7. */
function ScoreChart({ series }: { series: ScoreSeries }) {
  const max = Math.max(27, ...series.results.map((row) => row.score));
  const width = 320;
  const height = 120;
  const points = series.results.map((row, index) => {
    const x = series.results.length === 1 ? width / 2 : 16 + (index * (width - 32)) / (series.results.length - 1);
    const y = height - 12 - (row.score / max) * (height - 24);
    return { x, y, row };
  });
  const last = series.results[series.results.length - 1];
  return (
    <div>
      <p className="font-semibold text-ink">{series.name}</p>
      <p className="text-xs text-ink-muted">Latest {last.score}{last.label ? ` · ${last.label}` : ""} · {formatDate(last.date)}</p>
      <svg viewBox={`0 0 ${width} ${height}`} className="mt-2 w-full text-brand-blue" role="img" aria-label={`${series.name} scores: ${series.results.map((row) => row.score).join(", ")}`}>
        <line x1="0" x2={width} y1={height - 12} y2={height - 12} className="stroke-line" strokeWidth="1" />
        <polyline fill="none" stroke="currentColor" strokeWidth="2" points={points.map((point) => `${point.x},${point.y}`).join(" ")} />
        {points.map((point) => (
          <g key={point.row.id}>
            <circle cx={point.x} cy={point.y} r="4" fill="currentColor" />
            <text x={point.x} y={point.y - 8} textAnchor="middle" className="fill-ink text-[10px]">{point.row.score}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function PlanDialog({ patientId, plan, providers, onClose, onSaved }: { patientId: string; plan: TreatmentPlan | null; providers: BookableProvider[]; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(plan?.title ?? "");
  const [providerId, setProviderId] = useState(plan?.providerId ?? "");
  const [goals, setGoals] = useState<Array<{ id?: string; text: string; status?: Goal["status"] }>>(plan?.goals ?? [{ text: "" }]);
  const [plannedVisits, setPlannedVisits] = useState(plan?.plannedVisits?.toString() ?? "");
  const [frequency, setFrequency] = useState(plan?.frequency ?? "");
  const [startDate, setStartDate] = useState(plan?.startDate.slice(0, 10) ?? new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(plan?.endDate?.slice(0, 10) ?? "");
  const [status, setStatus] = useState<TreatmentPlan["status"]>(plan?.status ?? "ACTIVE");
  const [notes, setNotes] = useState(plan?.notes ?? "");
  const [shared, setShared] = useState(plan?.sharedWithPatient ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setSaving(true);
    setError("");
    try {
      await saveTreatmentPlan(plan?.id ?? null, {
        patientId: plan ? undefined : patientId,
        title: title.trim(),
        providerId: providerId || null,
        goals: goals.filter((goal) => goal.text.trim()),
        plannedVisits: plannedVisits ? Number(plannedVisits) : null,
        frequency: frequency.trim() || null,
        startDate,
        endDate: endDate || null,
        status,
        notes: notes.trim() || null,
        sharedWithPatient: shared,
      });
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The plan could not be saved.");
      setSaving(false);
    }
  }

  return (
    <Dialog open size="lg" title={plan ? "Edit treatment plan" : "New treatment plan"} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving} disabled={!title.trim()}>Save plan</Button></>}>
      <div className="space-y-4 text-sm">
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Title" placeholder="e.g. Low back pain rehabilitation" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block font-semibold text-ink">Provider</span>
            <select className={fieldControlClass} value={providerId} onChange={(event) => setProviderId(event.target.value)}>
              <option value="">Any provider</option>
              {providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.fullName}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block font-semibold text-ink">Status</span>
            <select className={fieldControlClass} value={status} onChange={(event) => setStatus(event.target.value as TreatmentPlan["status"])}>
              <option value="ACTIVE">Active</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </label>
          <TextField label="Planned visits" type="number" min={1} max={500} value={plannedVisits} onChange={(event) => setPlannedVisits(event.target.value)} />
          <TextField label="How often" placeholder="Weekly, twice a week…" value={frequency} maxLength={100} onChange={(event) => setFrequency(event.target.value)} />
          <TextField label="Start" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
          <TextField label="End (optional)" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold text-ink">Goals</p>
          <ul className="space-y-2">
            {goals.map((goal, index) => (
              <li key={goal.id ?? index} className="flex gap-2">
                <input className={fieldControlClass} aria-label={`Goal ${index + 1}`} value={goal.text} maxLength={500} onChange={(event) => setGoals((current) => current.map((item, i) => (i === index ? { ...item, text: event.target.value } : item)))} />
                <Button variant="ghost" size="sm" aria-label="Remove goal" onClick={() => setGoals((current) => current.filter((_, i) => i !== index))}>×</Button>
              </li>
            ))}
          </ul>
          <Button className="mt-2" size="sm" variant="secondary" onClick={() => setGoals((current) => [...current, { text: "" }])}>Add goal</Button>
        </div>
        <label className="block">
          <span className="mb-1.5 block font-semibold text-ink">Notes</span>
          <textarea className={`${fieldControlClass} resize-y`} rows={3} maxLength={5000} value={notes} onChange={(event) => setNotes(event.target.value)} />
        </label>
        <Toggle label="Show to the patient in their portal" checked={shared} onChange={setShared} />
      </div>
    </Dialog>
  );
}
