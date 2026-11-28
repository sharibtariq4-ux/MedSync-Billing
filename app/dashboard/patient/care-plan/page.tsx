"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Circle } from "lucide-react";
import Alert from "../../../components/ui/Alert";
import Card from "../../../components/ui/Card";
import Spinner from "../../../components/ui/Spinner";
import { formatDate } from "../../../lib/labels";
import { listMyPlans, type TreatmentPlan } from "../../../lib/practice-client";
import { PageHeader } from "../../components/WorkspacePage";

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
      <PageHeader eyebrow="My care" title="Care plan" description="Your treatment goals and how you're progressing." />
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
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
