// Biller portal › Reconciliation
// Part of this tab: Marks a posted payment as matched to a bank deposit.
"use client";

import { useState } from "react";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { reconcilePayment } from "@/app/lib/api-client";
import { formatMoney } from "@/app/lib/labels";

/** Marks a posted payment as matched to a bank deposit. */
export default function ReconcileDialog({ row, onClose, onSaved }: { row: { id: string; reference: string; amount: string }; onClose: () => void; onSaved: () => void }) {
  const [deposit, setDeposit] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (deposit.trim().length < 2) return setError("Enter the deposit or bank statement reference.");
    setPending(true);
    try {
      await reconcilePayment(row.id, deposit.trim());
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The payment could not be reconciled.");
      setPending(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={`Reconcile ${row.reference}`}
      description={`Confirm ${formatMoney(row.amount)} reached the bank, and note which deposit it was part of.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={() => void save()}>Mark reconciled</Button>
        </>
      }
    >
      <label htmlFor="deposit-reference" className="mb-1.5 block text-sm font-semibold text-ink">Deposit reference</label>
      <input id="deposit-reference" data-autofocus className={fieldControlClass} maxLength={80} value={deposit} onChange={(event) => setDeposit(event.target.value)} placeholder="e.g. Deposit 11/03, bank line 4" />
      {error && <p role="alert" className="mt-2 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}
