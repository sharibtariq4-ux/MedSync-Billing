// Shared by several portals › Patients › Detail › Ledger
// Part of this tab: Patient side of the account: balance, payment plan, write-offs and collections.
"use client";

import { useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import {
  createPaymentPlan,
  getPatientAccount,
  setCollections,
  setPaymentPlanStatus,
  writeOffBalance,
  type PatientAccount,
  type PaymentPlan,
  type WriteOffReason,
} from "@/app/lib/billing-edi-client";
import { formatDate, formatMoney } from "@/app/lib/labels";

const message = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);
const FREQUENCY: Record<PaymentPlan["frequency"], string> = { WEEKLY: "weekly", BIWEEKLY: "every two weeks", MONTHLY: "monthly" };

/** Patient side of the account: balance, payment plan, write-offs and collections. */
export default function AccountPanel({ patientId, onChanged }: { patientId: string; onChanged: () => void }) {
  const { can } = useAuth();
  const canAdjust = can("payments.post");
  const [account, setAccount] = useState<PatientAccount | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<"" | "writeoff" | "plan" | "collections">("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getPatientAccount(patientId)
      .then((result) => !cancelled && setAccount(result))
      .catch((loadError: unknown) => !cancelled && setError(message(loadError, "The account could not be loaded.")));
    return () => {
      cancelled = true;
    };
  }, [patientId, reload]);

  const refresh = () => {
    setDialog("");
    setReload((value) => value + 1);
    onChanged();
  };

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!account) return null;
  const activePlan = account.plans.find((plan) => plan.status === "ACTIVE");
  const owes = Number(account.patientBalance) > 0;

  return (
    <Card
      className="mb-6 print:hidden"
      title={`Patient owes ${formatMoney(account.patientBalance)}`}
      actions={
        canAdjust && (
          <div className="flex flex-wrap gap-2">
            {owes && !activePlan && <Button size="sm" variant="secondary" onClick={() => setDialog("plan")}>Set up payment plan</Button>}
            {owes && <Button size="sm" variant="secondary" onClick={() => setDialog("writeoff")}>Write off</Button>}
            <Button size="sm" variant="ghost" onClick={() => setDialog("collections")}>
              {account.patient.collectionsStatus ? "Collections…" : "Send to collections"}
            </Button>
          </div>
        )
      }
    >
      <div className="space-y-3 text-sm">
        {account.patient.collectionsStatus && (
          <Alert tone="warning" title="In collections">
            Sent {formatDate(account.patient.collectionsAt)}{account.patient.collectionsAgency ? ` to ${account.patient.collectionsAgency}` : ""}.
          </Alert>
        )}
        {activePlan ? (
          <div className="rounded-xl bg-surface-muted p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-ink">
                Payment plan: {formatMoney(activePlan.installmentAmount)} {FREQUENCY[activePlan.frequency]}, {formatMoney(activePlan.paid)} of {formatMoney(activePlan.totalAmount)} paid
              </p>
              {activePlan.overdue ? <StatusBadge tone="warning">{formatMoney(activePlan.behind)} behind</StatusBadge> : <StatusBadge tone="success">On track</StatusBadge>}
            </div>
            {activePlan.nextDue && <p className="mt-1 text-ink-muted">Next: {formatMoney(activePlan.nextDue.amount)} on {formatDate(activePlan.nextDue.date, { utc: true })}</p>}
            {canAdjust && (
              <Button
                className="mt-2"
                size="sm"
                variant="ghost"
                onClick={async () => {
                  try {
                    await setPaymentPlanStatus(activePlan.id, "CANCELLED");
                    refresh();
                  } catch (cancelError) {
                    setError(message(cancelError, "The plan could not be cancelled."));
                  }
                }}
              >
                Cancel plan
              </Button>
            )}
          </div>
        ) : null}
        {account.writeOffs.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">Write-offs</p>
            <ul className="space-y-1">
              {account.writeOffs.map((writeOff) => (
                <li key={writeOff.id} className="flex justify-between gap-2">
                  <span className="text-ink">
                    {formatDate(writeOff.date)} · {account.reasons.find((reason) => reason.code === writeOff.reason)?.label ?? writeOff.reason}
                    {writeOff.status === "REVERSED" ? " (reversed)" : ""}
                    {writeOff.notes ? ` · ${writeOff.notes}` : ""}
                  </span>
                  <span className="font-semibold text-ink">{formatMoney(writeOff.amount)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {dialog === "writeoff" && <WriteOffDialog account={account} onClose={() => setDialog("")} onSaved={refresh} />}
      {dialog === "plan" && <PlanDialog account={account} onClose={() => setDialog("")} onSaved={refresh} />}
      {dialog === "collections" && <CollectionsDialog account={account} onClose={() => setDialog("")} onSaved={refresh} />}
    </Card>
  );
}

function WriteOffDialog({ account, onClose, onSaved }: { account: PatientAccount; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState(account.patientBalance);
  const [reason, setReason] = useState<WriteOffReason>(Number(account.patientBalance) < 10 ? "SMALL_BALANCE" : "COURTESY");
  const [claimId, setClaimId] = useState("");
  const [note, setNote] = useState("");
  const [agency, setAgency] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setSaving(true);
    setError("");
    try {
      await writeOffBalance(account.patient.id, { amount: Number(amount), reason, claimId: claimId || undefined, note: note.trim() || undefined, agency: reason === "BAD_DEBT" ? agency.trim() || undefined : undefined });
      onSaved();
    } catch (saveError) {
      setError(message(saveError, "The write-off could not be saved."));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title="Write off patient balance"
      description="Reduces what the patient owes. It's recorded as an adjustment and can be reversed from Payments."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving} loadingLabel="Saving…">Write off {formatMoney(amount)}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-ink">Reason</span>
          <select className={fieldControlClass} value={reason} onChange={(event) => setReason(event.target.value as WriteOffReason)}>
            {account.reasons.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-ink">Claim</span>
          <select className={fieldControlClass} value={claimId} onChange={(event) => setClaimId(event.target.value)}>
            <option value="">Oldest balances first</option>
            {account.openClaims.map((claim) => <option key={claim.id} value={claim.id}>{claim.claimNumber} · {formatDate(claim.serviceDate)} · owes {formatMoney(claim.balance)}</option>)}
          </select>
        </label>
        <TextField label="Amount" type="number" min={0.01} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} />
        {reason === "BAD_DEBT" && <TextField label="Collection agency (optional)" value={agency} maxLength={120} onChange={(event) => setAgency(event.target.value)} hint="The patient is marked as in collections." />}
        <TextField label="Note (optional)" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} />
      </div>
    </Dialog>
  );
}

function PlanDialog({ account, onClose, onSaved }: { account: PatientAccount; onClose: () => void; onSaved: () => void }) {
  const [total, setTotal] = useState(account.patientBalance);
  const [installment, setInstallment] = useState(Math.max(10, Math.ceil(Number(account.patientBalance) / 6)).toString());
  const [frequency, setFrequency] = useState<PaymentPlan["frequency"]>("MONTHLY");
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const count = Number(installment) > 0 ? Math.ceil(Number(total) / Number(installment)) : 0;

  async function save() {
    setSaving(true);
    setError("");
    try {
      await createPaymentPlan({ patientId: account.patient.id, totalAmount: Number(total), installmentAmount: Number(installment), frequency, startDate, notes: notes.trim() || undefined });
      onSaved();
    } catch (saveError) {
      setError(message(saveError, "The plan could not be created."));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title="Set up a payment plan"
      description="Patient payments recorded from the start date count toward the plan."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving} loadingLabel="Saving…">Create plan</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Plan total" type="number" min={0.01} step="0.01" value={total} onChange={(event) => setTotal(event.target.value)} />
          <TextField label="Each instalment" type="number" min={1} step="0.01" value={installment} onChange={(event) => setInstallment(event.target.value)} />
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-ink">How often</span>
            <select className={fieldControlClass} value={frequency} onChange={(event) => setFrequency(event.target.value as PaymentPlan["frequency"])}>
              <option value="WEEKLY">Weekly</option>
              <option value="BIWEEKLY">Every two weeks</option>
              <option value="MONTHLY">Monthly</option>
            </select>
          </label>
          <TextField label="First payment" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
        </div>
        {count > 0 && <p className="text-sm text-ink-muted">{count} payment{count === 1 ? "" : "s"}, {FREQUENCY[frequency]}.</p>}
        <TextField label="Notes (optional)" value={notes} maxLength={1000} onChange={(event) => setNotes(event.target.value)} />
      </div>
    </Dialog>
  );
}

function CollectionsDialog({ account, onClose, onSaved }: { account: PatientAccount; onClose: () => void; onSaved: () => void }) {
  const inCollections = Boolean(account.patient.collectionsStatus);
  const [agency, setAgency] = useState(account.patient.collectionsAgency ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(next: boolean) {
    setSaving(true);
    setError("");
    try {
      await setCollections(account.patient.id, { inCollections: next, agency: agency.trim() || undefined });
      onSaved();
    } catch (saveError) {
      setError(message(saveError, "Collections status could not be changed."));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title={inCollections ? "Collections" : "Send to collections"}
      description={inCollections ? "This account is with a collection agency." : "Marks the account as sent to a collection agency. Write off the balance as bad debt if you don't expect to collect it."}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          {inCollections ? (
            <Button variant="secondary" onClick={() => save(false)} loading={saving}>Bring back from collections</Button>
          ) : (
            <Button onClick={() => save(true)} loading={saving}>Mark as sent</Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        {!inCollections && <TextField label="Collection agency (optional)" value={agency} maxLength={120} onChange={(event) => setAgency(event.target.value)} />}
      </div>
    </Dialog>
  );
}
