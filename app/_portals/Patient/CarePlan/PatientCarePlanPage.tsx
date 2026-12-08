// Patient portal › Care Plan · route /dashboard/patient/care-plan
// Page: The treatment plans the practice shared: goals and progress.
"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Circle } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { formatDate } from "@/app/lib/labels";
import { addPlanCheckIn, listMyPlans, type TreatmentPlan } from "@/app/lib/practice-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/** The treatment plans the practice shared: goals and progress. */
export default function MyCarePlanPage() {
  const [plans, setPlans] = useState<TreatmentPlan[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listMyPlans()
      .then((result) => !cancelled && setPlans(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Your care plan could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <PageHeader eyebrow="My care" title="Care plan" description="Your treatment goals and how you're progressing. Add a check-in to tell your care team how it's going." />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!plans ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>
      ) : !plans.length ? (
        <Card><p className="text-sm text-ink-muted">Your care team hasn&apos;t shared a treatment plan with you yet.</p></Card>
      ) : (
        <div className="space-y-6">
          {plans.map((plan) => (
            <Card key={plan.id} title={plan.title} description={`${plan.provider?.fullName ?? "Your care team"} · started ${formatDate(plan.startDate, { utc: true })}${plan.frequency ? ` · ${plan.frequency}` : ""}`}>
              <ul className="space-y-2 text-sm">
                {plan.goals.filter((goal) => goal.status !== "DROPPED").map((goal) => (
                  <li key={goal.id} className="flex items-center gap-2">
                    {goal.status === "MET" ? <CheckCircle2 className="size-5 text-emerald-600" aria-label="Met" /> : <Circle className="size-5 text-ink-muted" aria-label="In progress" />}
                    <span className="text-ink">{goal.text}</span>
                  </li>
                ))}
              </ul>
              {plan.plannedVisits ? (
                <div className="mt-4">
                  <p className="text-sm text-ink-muted">{plan.visitsDone} of {plan.plannedVisits} visits completed</p>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
                    <div className="h-full bg-teal" style={{ width: `${Math.min(100, (plan.visitsDone / plan.plannedVisits) * 100)}%` }} />
                  </div>
                </div>
              ) : null}
              {plan.status === "ACTIVE" && <CheckIn planId={plan.id} onSaved={setPlans} />}
              {plan.checkIns.length > 0 && (
                <ul className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
                  {plan.checkIns.map((row) => (
                    <li key={row.id} className="text-ink"><strong>{row.progress}/10</strong> <span className="text-xs text-ink-muted">{formatDate(row.createdAt)}</span>{row.note && <p className="text-ink-muted">{row.note}</p>}</li>
                  ))}
                </ul>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function CheckIn({ planId, onSaved }: { planId: string; onSaved: (plans: TreatmentPlan[]) => void }) {
  const [progress, setProgress] = useState(5);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setSaving(true);
    setError("");
    try {
      onSaved(await addPlanCheckIn(planId, { progress, note }));
      setNote("");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Your check-in couldn't be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-4 space-y-3 rounded-xl bg-surface-muted p-4 text-sm">
      {error && <Alert tone="error">{error}</Alert>}
      <label className="block font-semibold text-ink">
        How close are you to your goals? {progress} out of 10
        <input type="range" min={0} max={10} step={1} className="mt-2 w-full accent-brand-blue" value={progress} onChange={(event) => setProgress(Number(event.target.value))} />
      </label>
      <textarea aria-label="Note for your care team" placeholder="Anything to add? (optional)" className={fieldControlClass} rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
      <p className="text-xs text-ink-muted">Check-ins aren&apos;t watched around the clock. In an emergency, call 911.</p>
      <Button size="sm" loading={saving} onClick={() => void save()}>Save check-in</Button>
    </div>
  );
}
