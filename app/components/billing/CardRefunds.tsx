// Website › shared component (components › billing)
// What it does: Refunds of card payments made online.
"use client";

import { useEffect, useState } from "react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import Card from "../ui/Card";
import Dialog from "../ui/Dialog";
import StatusBadge from "../ui/StatusBadge";
import TextField from "../ui/TextField";
import { listOnlinePayments, refundOnlinePayment, type OnlinePayment } from "../../lib/health-client";
import { formatDate, formatMoney } from "../../lib/labels";

/** The online card payments behind a payment or sale, with refunds to the card. */
export default function CardRefunds({ paymentId, saleId, onRefunded }: { paymentId?: string; saleId?: string; onRefunded: () => void }) {
  const [rows, setRows] = useState<OnlinePayment[]>([]);
  const [refunding, setRefunding] = useState<OnlinePayment | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const where = paymentId ? { paymentId } : saleId ? { saleId } : null;
    if (!where) return;
    let cancelled = false;
    listOnlinePayments(where)
      .then((result) => !cancelled && setRows(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Card payments could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [paymentId, saleId]);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!rows.length) return null;

  return (
    <Card title="Online card payment">
      <ul className="space-y-4 text-sm">
        {rows.map((row) => (
          <li key={row.id} className="space-y-2">
            <p className="text-ink">
              {formatMoney(row.amount)}{row.paidAt ? ` on ${formatDate(row.paidAt)}` : ""}
              {Number(row.returned) > 0 && <span className="text-ink-muted"> · {formatMoney(row.returned)} returned</span>}
            </p>
            {row.disputeStatus && (
              <StatusBadge tone={row.disputeStatus === "won" ? "success" : row.disputeStatus === "lost" ? "danger" : "warning"}>
                Dispute: {row.disputeStatus.replace(/_/g, " ")}
              </StatusBadge>
            )}
            {row.canRefund && <Button size="sm" fullWidth variant="secondary" onClick={() => setRefunding(row)}>Refund to card</Button>}
          </li>
        ))}
      </ul>
      {refunding && (
        <RefundDialog
          payment={refunding}
          onClose={() => setRefunding(null)}
          onRefunded={(updated) => {
            setRows((current) => current.map((row) => (row.id === updated.id ? updated : row)));
            setRefunding(null);
            onRefunded();
          }}
        />
      )}
    </Card>
  );
}

function RefundDialog({ payment, onClose, onRefunded }: { payment: OnlinePayment; onClose: () => void; onRefunded: (payment: OnlinePayment) => void }) {
  const [amount, setAmount] = useState(payment.refundable);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const value = Number(amount);

  async function refund() {
    setSaving(true);
    setError("");
    try {
      onRefunded(await refundOnlinePayment(payment.id, Math.round(value * 100) / 100));
    } catch (refundError) {
      setError(refundError instanceof Error ? refundError.message : "The refund couldn't be sent.");
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      size="sm"
      title="Refund to card"
      description="This returns real money to the patient's card and can't be undone."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="danger" loading={saving} disabled={!(value > 0 && value <= Number(payment.refundable))} onClick={() => void refund()}>Refund {value > 0 ? formatMoney(value.toFixed(2)) : ""}</Button>
        </>
      }
    >
      <div className="space-y-3">
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label={`Amount (up to ${formatMoney(payment.refundable)})`} type="number" min={0.01} max={Number(payment.refundable)} step={0.01} value={amount} onChange={(event) => setAmount(event.target.value)} />
        <p className="text-xs text-ink-muted">
          Money that wasn&apos;t applied goes back first, then credits. Anything more goes back on the patient&apos;s balance, so write it off or void the sale if they don&apos;t owe it.
        </p>
      </div>
    </Dialog>
  );
}
