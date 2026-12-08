// Biller portal › Payment Plans · route /dashboard/billing/payment-plans
// Page: Every patient payment plan, with who's behind.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge, { type StatusTone } from "@/app/components/ui/StatusBadge";
import { listPaymentPlans, setPaymentPlanStatus, type PaymentPlan } from "@/app/lib/billing-edi-client";
import { formatDate, formatMoney } from "@/app/lib/labels";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const message = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);
const PLAN_STATUS: Record<PaymentPlan["status"], { label: string; tone: StatusTone }> = {
  ACTIVE: { label: "Active", tone: "info" },
  COMPLETED: { label: "Paid off", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
  DEFAULTED: { label: "Defaulted", tone: "danger" },
};
const FREQUENCY: Record<PaymentPlan["frequency"], string> = { WEEKLY: "weekly", BIWEEKLY: "every two weeks", MONTHLY: "monthly" };

/** Every patient payment plan, with who's behind. Plans are set up from a patient's ledger. */
export default function PaymentPlansPage() {
  const [plans, setPlans] = useState<PaymentPlan[] | null>(null);
  const [filter, setFilter] = useState<"ACTIVE" | "">("ACTIVE");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listPaymentPlans(filter ? { status: filter } : {})
      .then((result) => !cancelled && setPlans(result))
      .catch((loadError: unknown) => !cancelled && setError(message(loadError, "Payment plans could not be loaded.")));
    return () => {
      cancelled = true;
    };
  }, [filter, reload]);

  async function change(plan: PaymentPlan, status: "CANCELLED" | "DEFAULTED") {
    try {
      await setPaymentPlanStatus(plan.id, status);
      setReload((value) => value + 1);
    } catch (changeError) {
      setError(message(changeError, "The plan could not be changed."));
    }
  }

  const overdue = plans?.filter((plan) => plan.overdue).length ?? 0;

  return (
    <>
      <PageHeader
        eyebrow="Patient balances"
        title="Payment plans"
        description="Instalment agreements for patient balances. Patient payments count toward the plan automatically. Set up a plan from the patient's ledger."
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button size="sm" variant={filter === "ACTIVE" ? "primary" : "secondary"} onClick={() => setFilter("ACTIVE")}>Active</Button>
        <Button size="sm" variant={filter === "" ? "primary" : "secondary"} onClick={() => setFilter("")}>All</Button>
        {overdue > 0 && <span className="text-sm font-semibold text-amber-700 dark:text-amber-300">{overdue} behind on payments</span>}
      </div>
      <Card>
        {!plans ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div>
        ) : !plans.length ? (
          <p className="text-sm text-ink-muted">No payment plans{filter ? " are active" : ""}.</p>
        ) : (
          <ul className="divide-y divide-line">
            {plans.map((plan) => (
              <li key={plan.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <Link href={`/dashboard/patients/${plan.patient.id}/ledger`} className="font-semibold text-ink hover:text-brand-blue">
                    {plan.patient.firstName} {plan.patient.lastName}
                  </Link>
                  <p className="text-xs text-ink-muted">
                    {formatMoney(plan.installmentAmount)} {FREQUENCY[plan.frequency]} from {formatDate(plan.startDate, { utc: true })} · {formatMoney(plan.paid)} of {formatMoney(plan.totalAmount)} paid
                    {plan.nextDue ? ` · next ${formatMoney(plan.nextDue.amount)} on ${formatDate(plan.nextDue.date, { utc: true })}` : ""}
                  </p>
                  {plan.overdue && <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">{formatMoney(plan.behind)} behind</p>}
                </div>
                <div className="flex items-center gap-2">
                  {plan.status === "ACTIVE" && plan.autopayCardId && <StatusBadge tone="info">Autopay on</StatusBadge>}
                  <StatusBadge tone={PLAN_STATUS[plan.status].tone}>{PLAN_STATUS[plan.status].label}</StatusBadge>
                  {plan.status === "ACTIVE" && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => change(plan, "DEFAULTED")}>Mark defaulted</Button>
                      <Button size="sm" variant="ghost" onClick={() => change(plan, "CANCELLED")}>Cancel</Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
