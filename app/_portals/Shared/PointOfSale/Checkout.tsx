// Shared by several portals › Point Of Sale
// Part of this tab: Ring up a sale: products, packages, memberships, gift cards and other items, paid one or more ways.
"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Gift, Minus, Package, Plus, Receipt, ShoppingBag, Trash2, X } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { listPatientsFromApi, type ApiPatientRecord } from "@/app/lib/api-client";
import { formatMoney, paymentMethodLabel } from "@/app/lib/labels";
import { moneyLimit, moneyUnit } from "@/app/lib/money";
import { getRota } from "@/app/lib/practice-client";
import { createSale, getCatalog, getWallet, type Catalog, type Sale, type SaleLineInput, type TenderInput, type Wallet } from "@/app/lib/sales-client";

type CartLine = SaleLineInput & { key: string; label: string; price: number; taxRate: number; stock?: number | null };
type TenderRow = TenderInput & { key: string };

const round = (value: number) => Math.round(value * 100) / 100;
let counter = 0;
const nextKey = () => `k${(counter += 1)}`;

/** Ring up a sale: products, packages, memberships, gift cards and other items, paid one or more ways. */
export default function Checkout({ onDone }: { onDone: () => void }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [patients, setPatients] = useState<ApiPatientRecord[]>([]);
  const [staff, setStaff] = useState<Array<{ id: string; name: string }>>([]);
  const [patientQuery, setPatientQuery] = useState("");
  const [patient, setPatient] = useState<ApiPatientRecord | null>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [discountReason, setDiscountReason] = useState("");
  const [tip, setTip] = useState("");
  const [tipUserId, setTipUserId] = useState("");
  const [tenders, setTenders] = useState<TenderRow[]>([{ key: nextKey(), method: "CARD", amount: 0 }]);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<Sale | null>(null);
  const [adding, setAdding] = useState<"" | "GIFT_CARD" | "CUSTOM">("");

  useEffect(() => {
    let cancelled = false;
    const today = new Date().toISOString().slice(0, 10);
    getCatalog().then((result) => !cancelled && setCatalog(result)).catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The catalog could not be loaded."));
    listPatientsFromApi().then((list) => !cancelled && setPatients(list.filter((row) => row.status === "ACTIVE"))).catch(() => undefined);
    getRota(today, today).then((rota) => !cancelled && setStaff(rota.staff.map((person) => ({ id: person.id, name: person.name })))).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (patient) getWallet(patient.id).then((result) => !cancelled && setWallet(result)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [patient]);

  const membership = wallet?.packages.find((pkg) => pkg.kind === "MEMBERSHIP" && pkg.status === "ACTIVE") ?? null;
  const memberDiscount = patient && membership?.discountPercent ? membership.discountPercent : 0;
  const credits = (wallet?.credits ?? []).filter((credit) => credit.status === "ACTIVE" && Number(credit.balance) > 0);

  // Preview only: the server prices every sale itself.
  const priced = cart.map((line) => {
    const gross = round(line.price * line.quantity);
    const percent = line.kind === "GIFT_CARD" ? 0 : Math.max(line.discountPercent ?? 0, line.kind === "PRODUCT" ? memberDiscount : 0);
    const discount = round((gross * percent) / 100);
    const tax = line.kind === "GIFT_CARD" ? 0 : round(((gross - discount) * line.taxRate) / 100);
    return { ...line, gross, discount, tax, total: round(gross - discount + tax) };
  });
  const subtotal = round(priced.reduce((total, line) => total + line.gross, 0));
  const discountTotal = round(priced.reduce((total, line) => total + line.discount, 0));
  const taxTotal = round(priced.reduce((total, line) => total + line.tax, 0));
  const tipAmount = Number(tip) > 0 ? round(Number(tip)) : 0;
  const total = round(subtotal - discountTotal + taxTotal + tipAmount);
  const tendered = round(tenders.reduce((sum, tender) => sum + (Number(tender.amount) || 0), 0));
  const remaining = round(total - tendered);
  const manualDiscount = cart.some((line) => (line.discountPercent ?? 0) > 0);
  const methods = catalog ? [...catalog.paymentMethods.base.filter((method) => method !== "ACCOUNT_CREDIT" || credits.length), ...catalog.paymentMethods.custom] : ["CASH", "CARD"];

  const patientMatches = useMemo(() => {
    const term = patientQuery.trim().toLowerCase();
    if (!term) return [];
    return patients.filter((row) => `${row.firstName} ${row.lastName}`.toLowerCase().includes(term)).slice(0, 8);
  }, [patients, patientQuery]);

  function add(line: Omit<CartLine, "key">) {
    setCart((current) => {
      const same = current.find((row) => row.kind === "PRODUCT" && row.refId === line.refId && line.kind === "PRODUCT");
      if (same) return current.map((row) => (row === same ? { ...row, quantity: row.quantity + 1 } : row));
      return [...current, { ...line, key: nextKey() }];
    });
  }
  const update = (key: string, patch: Partial<CartLine>) => setCart((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const updateTender = (key: string, patch: Partial<TenderRow>) => setTenders((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  async function complete() {
    setBusy(true);
    setError("");
    try {
      const sale = await createSale({
        patientId: patient?.id,
        customerName: patient ? undefined : customerName.trim() || undefined,
        lines: cart.map((line) => ({
          kind: line.kind,
          refId: line.refId,
          description: line.description,
          quantity: line.quantity,
          unitPrice: line.kind === "GIFT_CARD" || line.kind === "CUSTOM" ? line.price : undefined,
          discountPercent: line.discountPercent || undefined,
          taxRate: line.kind === "CUSTOM" ? line.taxRate : undefined,
          recipientName: line.recipientName,
          recipientEmail: line.recipientEmail,
          message: line.message,
        })),
        discountReason: discountReason.trim() || undefined,
        tipAmount: tipAmount || undefined,
        tipUserId: tipAmount ? tipUserId || undefined : undefined,
        tenders: tenders.filter((tender) => Number(tender.amount) > 0).map((tender) => ({
          method: tender.method,
          amount: round(Number(tender.amount)),
          reference: tender.reference?.trim() || undefined,
          giftCardCode: tender.method === "GIFT_CARD" ? tender.giftCardCode : undefined,
          creditMemoId: tender.method === "ACCOUNT_CREDIT" ? tender.creditMemoId : undefined,
        })),
        notes: notes.trim() || undefined,
      });
      setDone(sale);
    } catch (saleError) {
      setError(saleError instanceof Error ? saleError.message : "The sale could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setDone(null);
    setCart([]);
    setPatient(null);
    setWallet(null);
    setPatientQuery("");
    setCustomerName("");
    setDiscountReason("");
    setTip("");
    setTipUserId("");
    setNotes("");
    setTenders([{ key: nextKey(), method: "CARD", amount: 0 }]);
    getCatalog().then(setCatalog).catch(() => undefined);
    onDone();
  }

  if (done) {
    const codes = done.lines.filter((line) => line.giftCardCode);
    return (
      <Card title={`Sale ${done.number} complete`}>
        <div className="space-y-3 text-sm">
          <p className="text-2xl font-bold text-ink">{formatMoney(done.total)}</p>
          {done.changeDue && Number(done.changeDue) > 0 && <Alert tone="info">Give {formatMoney(done.changeDue)} change.</Alert>}
          {Number(done.owed) > 0 && <Alert tone="warning">{formatMoney(done.owed)} is still owed and stays on {done.customerName}&apos;s account.</Alert>}
          {codes.map((line) => (
            <Alert key={line.giftCardCode} tone="success">
              Gift card code <span className="font-mono font-bold">{line.giftCardCode}</span>. Write it on the card or give the customer the printed receipt.
            </Alert>
          ))}
          <div className="flex flex-wrap gap-2">
            <Link href={`/dashboard/sales/${done.id}`} className="inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-muted">
              <Receipt className="size-4" aria-hidden="true" /> Receipt
            </Link>
            <Button onClick={reset}>New sale</Button>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
      <div className="space-y-6">
        <Card title="Customer">
          {patient ? (
            <div className="flex flex-wrap items-start justify-between gap-3 text-sm">
              <div>
                <p className="font-semibold text-ink">{patient.firstName} {patient.lastName}</p>
                {membership && <p className="text-ink-muted">Member: {membership.name}{membership.discountPercent ? ` · ${membership.discountPercent}% off products` : ""}</p>}
                {wallet?.creditAvailable && Number(wallet.creditAvailable) > 0 && <p className="text-ink-muted">Account credit {formatMoney(wallet.creditAvailable)}</p>}
                {wallet?.owed && Number(wallet.owed) > 0 && <p className="font-medium text-amber-700 dark:text-amber-300">Owes {formatMoney(wallet.owed)} from earlier sales</p>}
              </div>
              <Button size="sm" variant="ghost" onClick={() => { setPatient(null); setWallet(null); }}><X className="size-4" aria-hidden="true" /> Change</Button>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <TextField label="Find a patient" value={patientQuery} onChange={(event) => setPatientQuery(event.target.value)} placeholder="Name" />
                {patientMatches.length > 0 && (
                  <ul className="mt-1 divide-y divide-line rounded-lg border border-line text-sm">
                    {patientMatches.map((row) => (
                      <li key={row.id}>
                        <button type="button" className="w-full px-3 py-2 text-left hover:bg-surface-muted" onClick={() => { setPatient(row); setPatientQuery(""); }}>
                          {row.firstName} {row.lastName}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <TextField label="Or walk-in name (optional)" value={customerName} maxLength={120} onChange={(event) => setCustomerName(event.target.value)} />
            </div>
          )}
        </Card>

        <Card title="Add items">
          {!catalog ? <p className="text-sm text-ink-muted">Loading…</p> : (
            <div className="space-y-5">
              <div>
                <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink"><ShoppingBag className="size-4" aria-hidden="true" /> Products & services</p>
                <div className="flex flex-wrap gap-2">
                  {catalog.products.filter((product) => product.active).map((product) => (
                    <button
                      key={product.id}
                      type="button"
                      disabled={product.kind === "PRODUCT" && product.stock <= 0}
                      onClick={() => add({ kind: "PRODUCT", refId: product.id, label: product.name, quantity: 1, price: Number(product.price), taxRate: product.taxRate, stock: product.kind === "PRODUCT" ? product.stock : null })}
                      className="rounded-xl border border-line bg-surface px-3 py-2 text-left text-sm hover:border-brand-blue/50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="block font-semibold text-ink">{product.name}</span>
                      <span className="text-xs text-ink-muted">{formatMoney(product.price)}{product.kind === "PRODUCT" ? ` · ${product.stock} in stock` : ""}</span>
                    </button>
                  ))}
                  {!catalog.products.some((product) => product.active) && <p className="text-sm text-ink-muted">No products yet. {catalog.canManage ? <Link className="text-brand-blue hover:underline" href="/dashboard/catalog">Add some</Link> : "Ask an administrator to add them."}</p>}
                </div>
              </div>
              {catalog.offers.some((offer) => offer.active) && (
                <div>
                  <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink"><Package className="size-4" aria-hidden="true" /> Packages & memberships</p>
                  <div className="flex flex-wrap gap-2">
                    {catalog.offers.filter((offer) => offer.active).map((offer) => (
                      <button
                        key={offer.id}
                        type="button"
                        disabled={!patient}
                        title={patient ? undefined : "Choose a patient first"}
                        onClick={() => add({ kind: offer.kind, refId: offer.id, label: offer.name, quantity: 1, price: Number(offer.price), taxRate: offer.taxRate })}
                        className="rounded-xl border border-line bg-surface px-3 py-2 text-left text-sm hover:border-brand-blue/50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <span className="block font-semibold text-ink">{offer.name}</span>
                        <span className="text-xs text-ink-muted">
                          {formatMoney(offer.price)}{offer.kind === "MEMBERSHIP" ? ` / ${offer.billingInterval === "YEARLY" ? "year" : "month"}` : ` · ${offer.visits} visits`}
                        </span>
                      </button>
                    ))}
                  </div>
                  {!patient && <p className="mt-1 text-xs text-ink-muted">Choose a patient to sell a package or membership.</p>}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => setAdding("GIFT_CARD")}><Gift className="size-4" aria-hidden="true" /> Gift card</Button>
                <Button size="sm" variant="secondary" onClick={() => setAdding("CUSTOM")}><Plus className="size-4" aria-hidden="true" /> Other item</Button>
              </div>
              {adding && <AddCustom kind={adding} onCancel={() => setAdding("")} onAdd={(line) => { add(line); setAdding(""); }} />}
            </div>
          )}
        </Card>
      </div>

      <Card title="Sale">
        {!cart.length ? <p className="text-sm text-ink-muted">Add items to start a sale.</p> : (
          <div className="space-y-4 text-sm">
            <ul className="divide-y divide-line">
              {priced.map((line) => (
                <li key={line.key} className="py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-ink">{line.label}</span>
                    <span className="font-semibold text-ink">{formatMoney(line.total)}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                    {line.kind === "PRODUCT" ? (
                      <span className="inline-flex items-center gap-1">
                        <button type="button" aria-label="One fewer" className="rounded border border-line p-0.5" onClick={() => update(line.key, { quantity: Math.max(1, line.quantity - 1) })}><Minus className="size-3" aria-hidden="true" /></button>
                        <span className="w-6 text-center text-ink">{line.quantity}</span>
                        <button type="button" aria-label="One more" className="rounded border border-line p-0.5" disabled={line.stock !== null && line.stock !== undefined && line.quantity >= line.stock} onClick={() => update(line.key, { quantity: line.quantity + 1 })}><Plus className="size-3" aria-hidden="true" /></button>
                      </span>
                    ) : null}
                    <span>{formatMoney(line.price)} each</span>
                    {line.kind !== "GIFT_CARD" && (
                      <label className="inline-flex items-center gap-1">
                        Discount
                        <input type="number" min={0} max={100} className="w-14 rounded border border-line bg-surface px-1 py-0.5 text-ink" value={line.discountPercent ?? ""} onChange={(event) => update(line.key, { discountPercent: Math.min(100, Math.max(0, Number(event.target.value) || 0)) })} />%
                      </label>
                    )}
                    {line.discount > 0 && <span>−{formatMoney(line.discount)}</span>}
                    {line.tax > 0 && <span>tax {formatMoney(line.tax)}</span>}
                    <button type="button" aria-label={`Remove ${line.label}`} className="ml-auto text-ink-muted hover:text-red-600" onClick={() => setCart((current) => current.filter((row) => row.key !== line.key))}>
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            {manualDiscount && <TextField label="Discount reason" value={discountReason} maxLength={200} onChange={(event) => setDiscountReason(event.target.value)} placeholder="e.g. Staff, senior, promotion" />}
            {memberDiscount > 0 && <p className="text-xs text-ink-muted">Member discount of {memberDiscount}% applies to products automatically.</p>}

            <div className="grid grid-cols-2 gap-3">
              <TextField label="Tip" type="number" min={0} step={0.01} value={tip} onChange={(event) => setTip(event.target.value)} />
              <label className="block text-sm font-semibold text-ink">
                Tip for
                <select className={`${fieldControlClass} mt-1.5`} value={tipUserId} onChange={(event) => setTipUserId(event.target.value)} disabled={!tipAmount}>
                  <option value="">Choose…</option>
                  {staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                </select>
              </label>
            </div>

            <dl className="grid grid-cols-[1fr_auto] gap-y-1 border-t border-line pt-3">
              <dt className="text-ink-muted">Subtotal</dt><dd className="text-right">{formatMoney(subtotal)}</dd>
              {discountTotal > 0 && <><dt className="text-ink-muted">Discounts</dt><dd className="text-right">−{formatMoney(discountTotal)}</dd></>}
              {taxTotal > 0 && <><dt className="text-ink-muted">Tax</dt><dd className="text-right">{formatMoney(taxTotal)}</dd></>}
              {tipAmount > 0 && <><dt className="text-ink-muted">Tip</dt><dd className="text-right">{formatMoney(tipAmount)}</dd></>}
              <dt className="text-base font-bold text-ink">Total</dt><dd className="text-right text-base font-bold text-ink">{formatMoney(total)}</dd>
            </dl>

            <div className="space-y-3 border-t border-line pt-3">
              <p className="font-semibold text-ink">Payment</p>
              {tenders.map((tender) => (
                <div key={tender.key} className="space-y-2 rounded-xl bg-surface-muted p-3">
                  <div className="flex gap-2">
                    <select aria-label="Payment method" className={fieldControlClass} value={tender.method} onChange={(event) => updateTender(tender.key, { method: event.target.value })}>
                      {methods.map((method) => <option key={method} value={method}>{method === "CARD" ? "Card (terminal)" : paymentMethodLabel(method)}</option>)}
                    </select>
                    <input
                      aria-label="Amount"
                      type="number"
                      min={0}
                      step={0.01}
                      className={`${fieldControlClass} w-32`}
                      value={tender.amount || ""}
                      onChange={(event) => updateTender(tender.key, { amount: Number(event.target.value) })}
                    />
                    {tenders.length > 1 && (
                      <button type="button" aria-label="Remove payment" className="text-ink-muted hover:text-red-600" onClick={() => setTenders((current) => current.filter((row) => row.key !== tender.key))}>
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {tender.method === "GIFT_CARD" && (
                    <input aria-label="Gift card code" className={`${fieldControlClass} font-mono uppercase`} placeholder="Gift card code XXXX-XXXX-XXXX" maxLength={20} value={tender.giftCardCode ?? ""} onChange={(event) => updateTender(tender.key, { giftCardCode: event.target.value })} />
                  )}
                  {tender.method === "ACCOUNT_CREDIT" && (
                    <select aria-label="Which credit" className={fieldControlClass} value={tender.creditMemoId ?? ""} onChange={(event) => updateTender(tender.key, { creditMemoId: event.target.value })}>
                      <option value="">Choose a credit…</option>
                      {credits.map((credit) => <option key={credit.id} value={credit.id}>{formatMoney(credit.balance)} left{credit.reason ? ` · ${credit.reason}` : ""}</option>)}
                    </select>
                  )}
                  {(tender.method === "CARD" || tender.method === "CHECK") && (
                    <input aria-label="Reference" className={fieldControlClass} placeholder={tender.method === "CARD" ? "Last 4 digits or terminal ref (optional)" : "Check number (optional)"} maxLength={60} value={tender.reference ?? ""} onChange={(event) => updateTender(tender.key, { reference: event.target.value })} />
                  )}
                  {remaining > 0 && !tender.amount && (
                    <button type="button" className="text-xs font-semibold text-brand-blue hover:underline" onClick={() => updateTender(tender.key, { amount: remaining })}>Pay remaining {formatMoney(remaining)}</button>
                  )}
                </div>
              ))}
              <Button size="sm" variant="ghost" onClick={() => setTenders((current) => [...current, { key: nextKey(), method: "CASH", amount: 0 }])}><Plus className="size-4" aria-hidden="true" /> Split payment</Button>
              <p className={`text-sm font-semibold ${remaining > 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300"}`}>
                {remaining > 0 ? `${formatMoney(remaining)} still to pay${patient ? " (or leave it on the account)" : ""}` : remaining < 0 ? `Change due ${formatMoney(-remaining)}` : "Paid in full"}
              </p>
            </div>

            <TextField label="Note (optional)" value={notes} maxLength={500} onChange={(event) => setNotes(event.target.value)} />
            {error && <Alert tone="error">{error}</Alert>}
            <Button fullWidth loading={busy} onClick={() => void complete()}>Complete sale</Button>
            <p className="text-xs text-ink-muted">Card payments are taken on your own terminal and recorded here. MedSync doesn&apos;t charge cards itself.</p>
          </div>
        )}
      </Card>
    </div>
  );
}

function AddCustom({ kind, onAdd, onCancel }: { kind: "GIFT_CARD" | "CUSTOM"; onAdd: (line: Omit<CartLine, "key">) => void; onCancel: () => void }) {
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState(kind === "GIFT_CARD" ? "50" : "");
  const [taxRate, setTaxRate] = useState("0");
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const value = Number(price);
  const valid = kind === "GIFT_CARD" ? value >= 5 && value <= 2000 : description.trim().length > 0 && value >= 0 && price !== "";
  return (
    <div className="grid gap-3 rounded-xl border border-line p-3 sm:grid-cols-2">
      {kind === "GIFT_CARD" ? (
        <>
          <TextField label={`Gift card value (${moneyUnit()})`} type="number" min={moneyLimit(5)} max={moneyLimit(2000)} value={price} onChange={(event) => setPrice(event.target.value)} />
          <TextField label="For (optional)" value={recipientName} maxLength={120} onChange={(event) => setRecipientName(event.target.value)} />
          <TextField label="Recipient email (optional)" type="email" value={recipientEmail} maxLength={200} onChange={(event) => setRecipientEmail(event.target.value)} />
        </>
      ) : (
        <>
          <div className="sm:col-span-2"><TextField label="Description" value={description} maxLength={200} onChange={(event) => setDescription(event.target.value)} placeholder="e.g. Copy of records, late-cancellation fee" /></div>
          <TextField label="Price" type="number" min={0} step={0.01} value={price} onChange={(event) => setPrice(event.target.value)} />
          <TextField label="Tax %" type="number" min={0} max={30} step={0.001} value={taxRate} onChange={(event) => setTaxRate(event.target.value)} />
        </>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <Button
          size="sm"
          disabled={!valid}
          onClick={() =>
            onAdd(
              kind === "GIFT_CARD"
                ? { kind, label: `Gift card${recipientName.trim() ? ` for ${recipientName.trim()}` : ""}`, quantity: 1, price: round(value), taxRate: 0, recipientName: recipientName.trim() || undefined, recipientEmail: recipientEmail.trim() || undefined }
                : { kind, label: description.trim(), description: description.trim(), quantity: 1, price: round(value), taxRate: Number(taxRate) || 0 },
            )
          }
        >
          Add
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
