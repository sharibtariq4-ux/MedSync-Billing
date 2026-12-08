// Shared by several portals › Point Of Sale › Detail · route /dashboard/sales/[id]
// Page: One desk sale (receipt): take payment, print or void.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Printer } from "lucide-react";
import CardRefunds from "@/app/components/billing/CardRefunds";
import SaleReceipt from "@/app/components/billing/SaleReceipt";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatMoney, paymentMethodLabel } from "@/app/lib/labels";
import { getCatalog, getSale, getWallet, paySale, voidSale, type Sale, type Wallet } from "@/app/lib/sales-client";

export default function SaleDetailPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading sale" /></div>}>
      <SaleDetail />
    </Suspense>
  );
}

function SaleDetail() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const [sale, setSale] = useState<Sale | null>(null);
  const [error, setError] = useState("");
  const [paying, setPaying] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [changeDue, setChangeDue] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getSale(id)
      .then((result) => !cancelled && setSale(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The sale could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error && !sale) return <Alert tone="error" title="Sale unavailable">{error}</Alert>;
  if (!sale) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading sale" /></div>;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/dashboard/sales" className="text-sm font-semibold text-brand-blue hover:text-teal">← Point of sale</Link>
        <div className="flex flex-wrap gap-2">
          {can("sales.write") && sale.status === "OPEN" && <Button onClick={() => setPaying(true)}>Take payment</Button>}
          {can("sales.write") && sale.status !== "VOID" && <Button variant="secondary" onClick={() => setVoiding(true)}>Void sale</Button>}
          <Button variant="secondary" onClick={() => window.print()} icon={<Printer className="size-4" aria-hidden="true" />}>Print</Button>
        </div>
      </div>
      {changeDue && <div className="mb-4 print:hidden"><Alert tone="info">Payment recorded. Give {formatMoney(changeDue)} change.</Alert></div>}
      {sale.notes && <div className="mb-4 print:hidden"><Card title="Note"><p className="text-sm text-ink">{sale.notes}</p></Card></div>}
      <SaleReceipt sale={sale} />
      <div className="mx-auto mt-6 max-w-md print:hidden">
        <CardRefunds saleId={sale.id} onRefunded={() => void getSale(id).then(setSale).catch(() => setError("Refunded, but the sale couldn't be refreshed. Reload the page."))} />
      </div>
      {error && <div className="mt-4 print:hidden"><Alert tone="error">{error}</Alert></div>}
      {paying && <PayDialog sale={sale} onClose={() => setPaying(false)} onPaid={(updated) => { setSale(updated); setPaying(false); setChangeDue(updated.changeDue && Number(updated.changeDue) > 0 ? updated.changeDue : null); }} />}
      {voiding && <VoidDialog sale={sale} onClose={() => setVoiding(false)} onVoided={(updated) => { setSale(updated); setVoiding(false); }} />}
    </>
  );
}

function PayDialog({ sale, onClose, onPaid }: { sale: Sale; onClose: () => void; onPaid: (sale: Sale) => void }) {
  const [methods, setMethods] = useState<string[]>(["CASH", "CARD", "CHECK", "GIFT_CARD"]);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [method, setMethod] = useState("CARD");
  const [amount, setAmount] = useState(sale.owed);
  const [reference, setReference] = useState("");
  const [giftCardCode, setGiftCardCode] = useState("");
  const [creditMemoId, setCreditMemoId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getCatalog().then((catalog) => !cancelled && setMethods([...catalog.paymentMethods.base, ...catalog.paymentMethods.custom])).catch(() => undefined);
    if (sale.patientId) getWallet(sale.patientId).then((result) => !cancelled && setWallet(result)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [sale.patientId]);
  const credits = (wallet?.credits ?? []).filter((credit) => credit.status === "ACTIVE" && Number(credit.balance) > 0);

  async function pay() {
    setBusy(true);
    setError("");
    try {
      const updated = await paySale(sale.id, [{ method, amount: Number(amount), reference: reference.trim() || undefined, giftCardCode: method === "GIFT_CARD" ? giftCardCode : undefined, creditMemoId: method === "ACCOUNT_CREDIT" ? creditMemoId : undefined }]);
      onPaid(updated);
    } catch (payError) {
      setError(payError instanceof Error ? payError.message : "The payment could not be recorded.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Take payment for ${sale.number}`}
      description={`${formatMoney(sale.owed)} is owed.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={!(Number(amount) > 0)} onClick={() => void pay()}>Record payment</Button>
        </>
      }
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-ink">
          Method
          <select className={`${fieldControlClass} mt-1.5`} value={method} onChange={(event) => setMethod(event.target.value)}>
            {methods.filter((candidate) => candidate !== "ACCOUNT_CREDIT" || credits.length).map((candidate) => <option key={candidate} value={candidate}>{candidate === "CARD" ? "Card (terminal)" : paymentMethodLabel(candidate)}</option>)}
          </select>
        </label>
        <TextField label="Amount" type="number" min={0.01} step={0.01} value={amount} onChange={(event) => setAmount(event.target.value)} />
        {method === "GIFT_CARD" && <div className="sm:col-span-2"><TextField label="Gift card code" value={giftCardCode} maxLength={20} onChange={(event) => setGiftCardCode(event.target.value)} placeholder="XXXX-XXXX-XXXX" /></div>}
        {method === "ACCOUNT_CREDIT" && (
          <label className="block text-sm font-semibold text-ink sm:col-span-2">
            Credit
            <select className={`${fieldControlClass} mt-1.5`} value={creditMemoId} onChange={(event) => setCreditMemoId(event.target.value)}>
              <option value="">Choose…</option>
              {credits.map((credit) => <option key={credit.id} value={credit.id}>{formatMoney(credit.balance)} left{credit.reason ? ` · ${credit.reason}` : ""}</option>)}
            </select>
          </label>
        )}
        {(method === "CARD" || method === "CHECK") && <div className="sm:col-span-2"><TextField label="Reference (optional)" value={reference} maxLength={60} onChange={(event) => setReference(event.target.value)} /></div>}
      </div>
    </Dialog>
  );
}

function VoidDialog({ sale, onClose, onVoided }: { sale: Sale; onClose: () => void; onVoided: (sale: Sale) => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Void ${sale.number}?`}
      description="Stock goes back on the shelf, gift card and account-credit payments are restored, and gift cards, packages or memberships it sold are cancelled. Give back any cash or card payments yourself."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Keep sale</Button>
          <Button
            variant="danger"
            loading={busy}
            disabled={reason.trim().length < 3}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                onVoided(await voidSale(sale.id, reason.trim()));
              } catch (voidError) {
                setError(voidError instanceof Error ? voidError.message : "The sale could not be voided.");
                setBusy(false);
              }
            }}
          >
            Void sale
          </Button>
        </>
      }
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      <TextField label="Reason" value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} />
    </Dialog>
  );
}
