// Biller portal › Payments › Detail · route /dashboard/billing/payments/[id]
// Page: One payment: the claims it was applied to, its summary, actions and any unapplied money.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import CardRefunds from "@/app/components/billing/CardRefunds";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass, inlineFieldClass } from "@/app/components/ui/TextField";
import {
  getPayment,
  getPaymentClaimOptions,
  postPayment,
  reversePayment,
  setPaymentAllocations,
  type ClaimOption,
  type Payment,
} from "@/app/lib/api-client";
import { CLAIM_STATUS, paymentMethodLabel, PAYMENT_STATUS, formatDate, formatMoney } from "@/app/lib/labels";
import { celebrate } from "@/app/lib/effects";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import ReconcileDialog from "@/app/_portals/Biller/Reconciliation/ReconcileDialog";

export default function PaymentPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading payment" /></div>}>
      <PaymentLoader />
    </Suspense>
  );
}

function PaymentLoader() {
  const { id } = useParams<{ id: string }>();
  const [payment, setPayment] = useState<Payment | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getPayment(id)
      .then((result) => !cancelled && setPayment(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The payment could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error) return <Alert tone="error" title="Payment unavailable">{error}</Alert>;
  if (!payment) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading payment" /></div>;
  return <PaymentView payment={payment} onChange={setPayment} />;
}

function PaymentView({ payment, onChange }: { payment: Payment; onChange: (payment: Payment) => void }) {
  const status = PAYMENT_STATUS[payment.status];
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [reversing, setReversing] = useState(false);
  const [reconciling, setReconciling] = useState(false);

  async function run(label: string, action: () => Promise<Payment>) {
    setPending(label);
    setError("");
    try {
      onChange(await action());
      setReversing(false);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "The action could not be completed.");
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <Link href="/dashboard/billing/payments" className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">← Payments</Link>
      <PageHeader
        eyebrow={payment.source === "PAYER" ? "Payer payment" : "Patient payment"}
        title={`${formatMoney(payment.amount)} from ${payment.payerName}`}
        description={`${payment.reference} · ${paymentMethodLabel(payment.method)} · ${formatDate(payment.paymentDate)}`}
        actions={<StatusBadge tone={status.tone}>{status.label}</StatusBadge>}
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          {payment.can.allocate ? (
            <AllocationEditor key={JSON.stringify(payment.allocations)} payment={payment} onSaved={onChange} />
          ) : (
            <Card title="Applied to claims">
              <AllocationTable payment={payment} />
            </Card>
          )}
        </div>
        <aside className="space-y-6">
          <Card title="Summary">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-ink-muted">Received</dt><dd className="text-ink">{formatMoney(payment.amount)}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-muted">Applied</dt><dd className="text-ink">{formatMoney(payment.applied)}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-muted">Unapplied</dt><dd className="font-semibold text-ink">{formatMoney(payment.unapplied)}</dd></div>
              {payment.postedAt && <div className="flex justify-between"><dt className="text-ink-muted">Posted</dt><dd className="text-ink">{formatDate(payment.postedAt)}{payment.postedBy ? ` · ${payment.postedBy}` : ""}</dd></div>}
              {payment.reconciledAt && <div className="flex justify-between"><dt className="text-ink-muted">Reconciled</dt><dd className="text-ink">{formatDate(payment.reconciledAt)}{payment.depositReference ? ` · ${payment.depositReference}` : ""}</dd></div>}
              {payment.reversedAt && <div className="flex justify-between"><dt className="text-ink-muted">Reversed</dt><dd className="text-ink">{formatDate(payment.reversedAt)}</dd></div>}
            </dl>
            {payment.reversalReason && <p className="mt-3 text-sm text-ink">Reason: {payment.reversalReason}</p>}
            {payment.notes && <p className="mt-3 text-sm text-ink-muted">{payment.notes}</p>}
          </Card>
          {(payment.can.post || payment.can.reverse || payment.can.reconcile) && (
            <Card title="Actions">
              {payment.can.post && (
                <>
                  <Button fullWidth loading={pending === "post"} disabled={pending !== null} onClick={() => void run("post", () => postPayment(payment.id).then((result) => (celebrate(), result)))}>Post payment</Button>
                  <p className="mt-2 text-xs text-ink-muted">Posting applies the amounts to the claims&apos; balances. After that, changes are made by reversal.</p>
                </>
              )}
              {payment.can.reconcile && (
                <Button fullWidth variant="secondary" className="mb-2" disabled={pending !== null} onClick={() => setReconciling(true)}>Mark reconciled</Button>
              )}
              {payment.can.reverse && (
                <Button fullWidth variant="secondary" className="text-red-600" disabled={pending !== null} onClick={() => setReversing(true)}>Reverse payment</Button>
              )}
              {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
            </Card>
          )}
          <CardRefunds paymentId={payment.id} onRefunded={() => void run("reload", () => getPayment(payment.id))} />
          {Number(payment.unapplied) > 0 && payment.status === "POSTED" && (
            <Alert tone="warning" title="Unapplied money">
              {formatMoney(payment.unapplied)} of this payment isn&apos;t applied to any claim. Reconcile it with the remittance.
            </Alert>
          )}
        </aside>
      </div>

      {reconciling && (
        <ReconcileDialog
          row={payment}
          onClose={() => setReconciling(false)}
          onSaved={() => {
            setReconciling(false);
            void run("reload", () => getPayment(payment.id));
          }}
        />
      )}
      {reversing && <ReverseDialog pending={pending === "reverse"} onClose={() => setReversing(false)} onSubmit={(reason) => void run("reverse", () => reversePayment(payment.id, reason))} />}
    </>
  );
}

function AllocationTable({ payment }: { payment: Payment }) {
  if (!payment.allocations.length) return <p className="text-sm text-ink-muted">Not applied to any claim.</p>;
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table className="w-full min-w-[600px] text-left text-sm">
        <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
          <tr>
            <th scope="col" className="px-5 py-2.5 font-semibold sm:px-6">Claim</th>
            <th scope="col" className="px-3 py-2.5 text-right font-semibold">Paid</th>
            {payment.source === "PAYER" && <th scope="col" className="px-3 py-2.5 text-right font-semibold">Adjustment</th>}
            {payment.source === "PAYER" && <th scope="col" className="px-3 py-2.5 text-right font-semibold">Patient resp.</th>}
            <th scope="col" className="px-3 py-2.5 font-semibold">Claim status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {payment.allocations.map((allocation) => (
            <tr key={allocation.id}>
              <td className="px-5 py-3 sm:px-6">
                <Link href={`/dashboard/billing/claims/${allocation.claimId}`} className="font-mono font-semibold text-ink hover:text-brand-blue">{allocation.claimNumber}</Link>
                <span className="block text-xs text-ink-muted">{allocation.patient.firstName} {allocation.patient.lastName}</span>
              </td>
              <td className="px-3 py-3 text-right text-ink">{formatMoney(allocation.amount)}</td>
              {payment.source === "PAYER" && (
                <td className="px-3 py-3 text-right text-ink">
                  {formatMoney(allocation.adjustment)}
                  {allocation.adjustmentGroup && <span className="block text-xs text-ink-muted">{allocation.adjustmentGroup}{allocation.adjustmentReason ? `-${allocation.adjustmentReason}` : ""}</span>}
                </td>
              )}
              {payment.source === "PAYER" && <td className="px-3 py-3 text-right text-ink">{formatMoney(allocation.patientResponsibility)}</td>}
              <td className="px-3 py-3"><StatusBadge tone={CLAIM_STATUS[allocation.claimStatus].tone}>{CLAIM_STATUS[allocation.claimStatus].label}</StatusBadge></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Line = { claimId: string; amount: string; adjustment: string; adjustmentGroup: string; adjustmentReason: string; patientResponsibility: string };

function AllocationEditor({ payment, onSaved }: { payment: Payment; onSaved: (payment: Payment) => void }) {
  const initial: Line[] = payment.allocations.map((allocation) => ({
    claimId: allocation.claimId,
    amount: allocation.amount,
    adjustment: allocation.adjustment,
    adjustmentGroup: allocation.adjustmentGroup ?? "CO",
    adjustmentReason: allocation.adjustmentReason ?? "",
    patientResponsibility: allocation.patientResponsibility,
  }));
  const [lines, setLines] = useState<Line[]>(initial);
  const [options, setOptions] = useState<ClaimOption[] | null>(null);
  const [adding, setAdding] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const isPayer = payment.source === "PAYER";

  useEffect(() => {
    let cancelled = false;
    getPaymentClaimOptions(payment.id)
      .then((result) => !cancelled && setOptions(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Claims could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [payment.id]);

  const byId = useMemo(() => new Map((options ?? []).map((option) => [option.id, option])), [options]);
  const labelFor = (claimId: string) => {
    const option = byId.get(claimId);
    const saved = payment.allocations.find((allocation) => allocation.claimId === claimId);
    return option ? `${option.claimNumber} · ${option.patient.firstName} ${option.patient.lastName}` : saved ? `${saved.claimNumber} · ${saved.patient.firstName} ${saved.patient.lastName}` : claimId;
  };
  const applied = lines.reduce((total, line) => total + Number(line.amount || 0), 0);
  const remaining = Number(payment.amount) - applied;
  const dirty = JSON.stringify(lines) !== JSON.stringify(initial);
  const available = (options ?? []).filter((option) => !lines.some((line) => line.claimId === option.id));

  function add() {
    const option = byId.get(adding);
    if (!option) return;
    const owed = Number(isPayer ? option.insuranceBalance : option.patientBalance);
    const suggested = Math.max(0, Math.min(owed, remaining));
    setLines([...lines, { claimId: option.id, amount: suggested.toFixed(2), adjustment: "0.00", adjustmentGroup: "CO", adjustmentReason: "", patientResponsibility: "0.00" }]);
    setAdding("");
  }

  const update = (claimId: string, patch: Partial<Line>) => setLines(lines.map((line) => (line.claimId === claimId ? { ...line, ...patch } : line)));

  async function save() {
    setSaving(true);
    setError("");
    try {
      onSaved(
        await setPaymentAllocations(
          payment.id,
          lines.map((line) => ({
            claimId: line.claimId,
            amount: Number(line.amount || 0),
            ...(isPayer
              ? {
                  adjustment: Number(line.adjustment || 0),
                  adjustmentGroup: Number(line.adjustment) > 0 ? line.adjustmentGroup : undefined,
                  adjustmentReason: line.adjustmentReason.trim() || undefined,
                  patientResponsibility: Number(line.patientResponsibility || 0),
                }
              : {}),
          })),
        ),
      );
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The allocation could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card
      title="Apply to claims"
      description={isPayer ? "Enter each claim's paid amount, adjustment and patient responsibility from the remittance." : "Apply the patient's payment to what they owe."}
      actions={dirty ? (
        <>
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => setLines(initial)}>Discard</Button>
          <Button size="sm" loading={saving} onClick={() => void save()}>Save allocation</Button>
        </>
      ) : undefined}
    >
      {lines.length > 0 && (
        <ul className="space-y-3">
          {lines.map((line) => {
            const option = byId.get(line.claimId);
            return (
              <li key={line.claimId} className="rounded-xl border border-line p-4 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-mono font-semibold text-ink">{labelFor(line.claimId)}</p>
                    {option && (
                      <p className="text-xs text-ink-muted">
                        Billed {formatMoney(option.billedAmount)} · {isPayer ? `payer owes ${formatMoney(option.insuranceBalance)}` : `patient owes ${formatMoney(option.patientBalance)}`}
                      </p>
                    )}
                  </div>
                  <button type="button" aria-label="Remove claim" className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink" onClick={() => setLines(lines.filter((item) => item.claimId !== line.claimId))}>
                    <Trash2 className="size-4" />
                  </button>
                </div>
                <div className={`mt-3 grid gap-3 ${isPayer ? "sm:grid-cols-4" : "sm:grid-cols-1"}`}>
                  <label className="text-xs text-ink-muted">
                    Paid
                    <input type="number" min={0} step={0.01} className={`${inlineFieldClass} mt-1 w-full py-2`} value={line.amount} onChange={(event) => update(line.claimId, { amount: event.target.value })} />
                  </label>
                  {isPayer && (
                    <>
                      <label className="text-xs text-ink-muted">
                        Adjustment
                        <input type="number" min={0} step={0.01} className={`${inlineFieldClass} mt-1 w-full py-2`} value={line.adjustment} onChange={(event) => update(line.claimId, { adjustment: event.target.value })} />
                      </label>
                      <label className="text-xs text-ink-muted">
                        Adjustment reason
                        <span className="mt-1 flex gap-1">
                          <select aria-label="Adjustment group" className={`${inlineFieldClass} w-20 py-2`} value={line.adjustmentGroup} onChange={(event) => update(line.claimId, { adjustmentGroup: event.target.value })}>
                            {["CO", "PR", "OA", "PI", "CR"].map((group) => <option key={group}>{group}</option>)}
                          </select>
                          <input aria-label="CARC" className={`${inlineFieldClass} w-full py-2 font-mono`} maxLength={12} placeholder="45" value={line.adjustmentReason} onChange={(event) => update(line.claimId, { adjustmentReason: event.target.value })} />
                        </span>
                      </label>
                      <label className="text-xs text-ink-muted">
                        Patient responsibility
                        <input type="number" min={0} step={0.01} className={`${inlineFieldClass} mt-1 w-full py-2`} value={line.patientResponsibility} onChange={(event) => update(line.claimId, { patientResponsibility: event.target.value })} />
                      </label>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 text-sm font-semibold text-ink">
          Add a claim
          <select className={`${fieldControlClass} mt-1.5`} value={adding} onChange={(event) => setAdding(event.target.value)}>
            <option value="">{options ? (available.length ? "Choose a claim…" : isPayer ? "No submitted claims with a balance for this payer" : "No balances for this patient") : "Loading…"}</option>
            {available.map((option) => (
              <option key={option.id} value={option.id}>
                {option.claimNumber} · {option.patient.firstName} {option.patient.lastName} · {formatDate(option.serviceDate)} · owes {formatMoney(isPayer ? option.insuranceBalance : option.patientBalance)}
              </option>
            ))}
          </select>
        </label>
        <Button variant="secondary" disabled={!adding} onClick={add}>Add</Button>
      </div>

      <p className={`mt-4 text-sm ${remaining < 0 ? "font-semibold text-red-600" : "text-ink-muted"}`}>
        {formatMoney(applied)} applied of {formatMoney(payment.amount)} · {remaining < 0 ? `${formatMoney(-remaining)} over the payment` : `${formatMoney(remaining)} unapplied`}
      </p>
      {dirty && <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">Save the allocation before posting.</p>}
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
    </Card>
  );
}

function ReverseDialog({ pending, onClose, onSubmit }: { pending: boolean; onClose: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Reverse this payment?"
      description="The amounts are removed from every claim it was applied to, and those claims return to their earlier status. The payment stays on record as reversed."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Keep payment</Button>
          <Button variant="danger" loading={pending} onClick={() => (reason.trim().length < 5 ? setError("Give a reason.") : onSubmit(reason.trim()))}>Reverse</Button>
        </>
      }
    >
      <label htmlFor="reverse-reason" className="mb-1.5 block text-sm font-semibold text-ink">Reason</label>
      <input id="reverse-reason" data-autofocus className={fieldControlClass} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Check returned, payer recoupment" />
      {error && <p role="alert" className="mt-2 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}
