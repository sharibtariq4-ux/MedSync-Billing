"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { CreditCard } from "lucide-react";
import Alert from "../../../components/ui/Alert";
import Button from "../../../components/ui/Button";
import { fieldControlClass } from "../../../components/ui/TextField";
import { startOnlinePayment } from "../../../lib/api-client";

/** Pay the balance (or part of it) by card on the payment processor's secure page. */
export default function PayOnline({ balance, note }: { balance: number; note: string }) {
  const [amount, setAmount] = useState(balance.toFixed(2));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pay() {
    const value = Number(amount);
    setError("");
    if (!Number.isFinite(value) || value < 1) return setError("Enter at least $1.00.");
    if (value > balance + 0.001) return setError(`You owe $${balance.toFixed(2)}; you can't pay more than that.`);
    setBusy(true);
    try {
      const { url } = await startOnlinePayment(Math.abs(value - balance) < 0.005 ? undefined : Math.round(value * 100) / 100);
      window.location.assign(url);
    } catch (payError) {
      setError(payError instanceof Error ? payError.message : "The payment page couldn't be opened. Try again.");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <label className="block text-sm font-semibold text-ink">
        Amount to pay
        <div className="mt-1 flex gap-2">
          <span className="self-center text-ink-muted">$</span>
          <input type="number" min={1} max={balance} step={0.01} className={fieldControlClass} value={amount} onChange={(event) => setAmount(event.target.value)} />
        </div>
      </label>
      <Button fullWidth loading={busy} loadingLabel="Opening secure page…" icon={<CreditCard className="size-4" aria-hidden="true" />} onClick={() => void pay()}>
        Pay by card
      </Button>
      <p className="text-xs text-ink-muted">{note}</p>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

/** Shown when the patient comes back from the payment page (?payment=success or cancelled). */
export function PaymentReturnNotice() {
  const result = useSearchParams().get("payment");
  if (result !== "success" && result !== "cancelled") return null;
  return (
    <div className="mb-6">
      {result === "success" ? (
        <Alert tone="success" title="Thank you for your payment">It can take a minute to show here. You&apos;ll get a notification when it&apos;s applied to your balance.</Alert>
      ) : (
        <Alert tone="info">The payment was cancelled. Nothing was charged.</Alert>
      )}
    </div>
  );
}
