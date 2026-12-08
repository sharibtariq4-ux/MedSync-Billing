// Shared by several portals › Practice Growth
// Part of this tab: Pay plans and the commission payout report.
"use client";

import { useEffect, useState } from "react";
import { Download, Pencil } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import {
  getEarningsReport,
  listCompensationPlans,
  removeCompensationPlan,
  saveCompensationPlan,
  type CompensationPlan,
  type EarningsReport,
  type StaffPlan,
} from "@/app/lib/business-client";
import { formatMoney } from "@/app/lib/labels";
import { currencyRow, moneyUnit } from "@/app/lib/money";
import { ROLE_LABELS } from "@/app/lib/roles";
import { downloadCsv, Stat } from "@/app/_portals/Shared/PracticeGrowth/shared";

/** Summary of a plan in words, e.g. "40% of collections + $10/visit · 10% products". */
export function describePlan(plan: CompensationPlan | null) {
  if (!plan) return "No plan";
  const parts: string[] = [];
  const service = [
    plan.servicePercent ? `${plan.servicePercent}% of ${plan.serviceBasis === "BILLED" ? "billed charges" : "collections"}` : "",
    Number(plan.perVisitAmount) ? `${formatMoney(plan.perVisitAmount)}/visit` : "",
  ].filter(Boolean).join(" + ");
  if (service) parts.push(service);
  if (plan.productPercent) parts.push(`${plan.productPercent}% of products`);
  if (plan.packagePercent) parts.push(`${plan.packagePercent}% of packages`);
  return parts.join(" · ") || "Tips only";
}

/** Pay plans and the commission payout report. */
export default function CommissionsTab({ from, to }: { from: string; to: string }) {
  const [report, setReport] = useState<EarningsReport | null>(null);
  const [staff, setStaff] = useState<StaffPlan[] | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<StaffPlan | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getEarningsReport(from, to), listCompensationPlans()])
      .then(([earnings, plans]) => {
        if (cancelled) return;
        setReport(earnings);
        setStaff(plans.staff);
        setError("");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Commissions could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [from, to, reload]);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!report || !staff) return <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Total payout" value={formatMoney(report.totals.total)} hint={`${report.rows.length} staff member${report.rows.length === 1 ? "" : "s"}`} />
        <Stat label="Services" value={formatMoney(Number(report.totals.serviceCommission) + Number(report.totals.visitPay))} hint="Commission plus per-visit pay" />
        <Stat label="Sales" value={formatMoney(Number(report.totals.productCommission) + Number(report.totals.packageCommission))} hint="Products and packages" />
        <Stat label="Tips" value={formatMoney(report.totals.tips)} hint="Passed on in full" />
      </div>

      <Card
        title="Payout"
        description="Collections count payments posted in the period on the provider's claims; billed counts primary claims for visits in the period. Sales are before tax and after discounts; voided sales are left out."
        actions={
          report.rows.length > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              icon={<Download className="size-4" aria-hidden="true" />}
              onClick={() =>
                downloadCsv(
                  `commissions-${from}-to-${to}.csv`,
                  ["Staff member", "Plan", "Signed visits", "Billed", "Collected", "Service commission", "Per-visit pay", "Product sales", "Product commission", "Package sales", "Package commission", "Tips", "Total"],
                  [...report.rows.map((row) => [row.name, describePlan(row.plan), row.visits, row.billed, row.collected, row.serviceCommission, row.visitPay, row.productSales, row.productCommission, row.packageSales, row.packageCommission, row.tips, row.total]), [], currencyRow()],
                )
              }
            >
              CSV
            </Button>
          ) : undefined
        }
      >
        {!report.rows.length ? (
          <p className="text-sm text-ink-muted">Nobody has a pay plan or tips in this period. Set up plans below.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-ink-muted">
                  <th scope="col" className="py-2 pr-3 font-semibold">Staff member</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Visits</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Collected</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Billed</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Services pay</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Sales</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Sales pay</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Tips</th>
                  <th scope="col" className="py-2 pl-3 text-right font-semibold">Total</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => (
                  <tr key={row.userId} className="border-b border-line align-top">
                    <th scope="row" className="py-2 pr-3 text-left">
                      <span className="font-semibold text-ink">{row.name}</span>
                      <span className="block text-xs font-normal text-ink-muted">{describePlan(row.plan)}</span>
                    </th>
                    <td className="px-3 py-2 text-right text-ink">{row.visits}</td>
                    <td className="px-3 py-2 text-right text-ink">{formatMoney(row.collected)}</td>
                    <td className="px-3 py-2 text-right text-ink">{formatMoney(row.billed)}</td>
                    <td className="px-3 py-2 text-right text-ink">{formatMoney(Number(row.serviceCommission) + Number(row.visitPay))}</td>
                    <td className="px-3 py-2 text-right text-ink">{formatMoney(Number(row.productSales) + Number(row.packageSales))}</td>
                    <td className="px-3 py-2 text-right text-ink">{formatMoney(Number(row.productCommission) + Number(row.packageCommission))}</td>
                    <td className="px-3 py-2 text-right text-ink">{formatMoney(row.tips)}</td>
                    <td className="py-2 pl-3 text-right font-semibold text-ink">{formatMoney(row.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Pay plans" description="Set how each staff member earns commission. Staff can see their own earnings on their Timesheet page.">
        <ul className="divide-y divide-line">
          {staff.map((member) => (
            <li key={member.userId} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
              <div>
                <p className="font-semibold text-ink">
                  {member.name}
                  {!member.active && <span className="font-normal text-ink-muted"> · inactive</span>}
                </p>
                <p className="text-xs text-ink-muted">{ROLE_LABELS[member.role as keyof typeof ROLE_LABELS] ?? member.role} · {describePlan(member.plan)}</p>
              </div>
              <Button size="sm" variant="secondary" icon={<Pencil className="size-4" aria-hidden="true" />} onClick={() => setEditing(member)}>
                {member.plan ? "Edit plan" : "Set up plan"}
              </Button>
            </li>
          ))}
        </ul>
      </Card>

      {editing && (
        <PlanDialog
          member={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setReload((value) => value + 1);
          }}
        />
      )}
    </div>
  );
}

function PlanDialog({ member, onClose, onSaved }: { member: StaffPlan; onClose: () => void; onSaved: () => void }) {
  const plan = member.plan;
  const [servicePercent, setServicePercent] = useState(String(plan?.servicePercent ?? 0));
  const [serviceBasis, setServiceBasis] = useState<"COLLECTED" | "BILLED">(plan?.serviceBasis ?? "COLLECTED");
  const [perVisit, setPerVisit] = useState(plan ? String(Number(plan.perVisitAmount)) : "0");
  const [productPercent, setProductPercent] = useState(String(plan?.productPercent ?? 0));
  const [packagePercent, setPackagePercent] = useState(String(plan?.packagePercent ?? 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The plan could not be saved.");
      setBusy(false);
    }
  }

  const number = (value: string) => (value.trim() === "" ? 0 : Number(value));

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Pay plan · ${member.name}`}
      description="Commission is worked out from the records in each period; changing a plan changes past reports too, so export payouts before changing rates."
      footer={
        <>
          {plan && <Button variant="ghost" disabled={busy} onClick={() => window.confirm("Remove this pay plan?") && void run(() => removeCompensationPlan(member.userId))}>Remove plan</Button>}
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            loading={busy}
            onClick={() =>
              void run(() =>
                saveCompensationPlan(member.userId, {
                  servicePercent: number(servicePercent),
                  serviceBasis,
                  perVisitAmount: number(perVisit),
                  productPercent: number(productPercent),
                  packagePercent: number(packagePercent),
                }),
              )
            }
          >
            Save plan
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {member.isProvider ? (
          <>
            <TextField label="Service commission (%)" type="number" min={0} max={100} step="0.5" value={servicePercent} onChange={(event) => setServicePercent(event.target.value)} />
            <div>
              <label htmlFor="plan-basis" className="mb-1.5 block text-sm font-semibold text-ink">Paid on</label>
              <select id="plan-basis" className={fieldControlClass} value={serviceBasis} onChange={(event) => setServiceBasis(event.target.value as "COLLECTED" | "BILLED")}>
                <option value="COLLECTED">What was collected</option>
                <option value="BILLED">What was billed</option>
              </select>
            </div>
            <TextField label={`Amount per signed visit (${moneyUnit()})`} type="number" min={0} step="0.01" value={perVisit} onChange={(event) => setPerVisit(event.target.value)} />
          </>
        ) : (
          <p className="text-sm text-ink-muted sm:col-span-2">{member.name} isn&apos;t linked to a provider, so only sales commission and tips apply.</p>
        )}
        <TextField label="Product sales commission (%)" type="number" min={0} max={100} step="0.5" value={productPercent} onChange={(event) => setProductPercent(event.target.value)} />
        <TextField label="Package & membership commission (%)" type="number" min={0} max={100} step="0.5" value={packagePercent} onChange={(event) => setPackagePercent(event.target.value)} />
      </div>
      {error && <div className="mt-4"><Alert tone="error">{error}</Alert></div>}
    </Dialog>
  );
}
