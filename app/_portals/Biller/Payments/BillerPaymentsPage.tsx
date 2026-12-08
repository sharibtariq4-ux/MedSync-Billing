// Biller portal › Payments · route /dashboard/billing/payments
// Page: The "Payments & Remittances" page. Record payer remittances (EOB/ERA) and patient payments, apply them to claims, then post.
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, FilePlus2, Link2, Plus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import EmptyState from "@/app/components/ui/EmptyState";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass } from "@/app/components/ui/TextField";
import {
  createPayment,
  listPatientsFromApi,
  listPayers,
  listPayments,
  type ApiPatientRecord,
  type Payer,
  type PaymentMethod,
  type PaymentSummary,
} from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { PAYMENT_METHOD_LABEL, paymentMethodLabel, PAYMENT_STATUS, formatDate, formatMoney } from "@/app/lib/labels";
import { todayIn } from "@/app/lib/zoned-time";
import { getCatalog } from "@/app/lib/sales-client";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

type View = "RECEIVED" | "POSTED" | "REVERSED";
const VIEWS: Array<{ key: View; label: string; hint: string }> = [
  { key: "RECEIVED", label: "To post", hint: "Recorded but not posted yet. Apply each one to claims, then post it." },
  { key: "POSTED", label: "Posted", hint: "Posted payments. These are what mark claims paid and lower balances." },
  { key: "REVERSED", label: "Reversed", hint: "Posted payments that were undone, for example a bounced check." },
];

// The three steps every payment goes through, shown above the list.
const STEPS = [
  { icon: FilePlus2, title: "1. Record", text: "Enter the deposit exactly as received: from a payer (EOB/ERA) or a patient." },
  { icon: Link2, title: "2. Apply", text: "Split the amount across the claims it pays, with any adjustments." },
  { icon: CheckCircle2, title: "3. Post", text: "Posting updates the claims and balances. Until then nothing changes." },
];

/** What a payment in the "To post" list still needs. */
function nextFor(row: PaymentSummary): string {
  if (row.status !== "RECEIVED") return "";
  return Number(row.unapplied) > 0 ? "Apply to claims" : "Ready to post";
}

export default function PaymentsPage() {
  const { can } = useAuth();
  const [view, setView] = useState<View>("RECEIVED");
  const [rows, setRows] = useState<PaymentSummary[] | null>(null);
  const [error, setError] = useState("");
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listPayments({ status: view })
      .then((result) => !cancelled && setRows(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Payments could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [view]);

  return (
    <>
      <PageHeader
        eyebrow="Insurance Payments"
        title="Payments & Remittances"
        description="Record payer remittances (EOB/ERA) and patient payments, apply them to claims, then post. Posting is what marks claims paid."
        actions={can("payments.post") ? <Button icon={<Plus className="size-4" />} onClick={() => setRecording(true)}>Record payment</Button> : undefined}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}

      <ol className="mb-6 grid gap-3 sm:grid-cols-3" aria-label="How payments work">
        {STEPS.map((step) => (
          <li key={step.title} className="flex gap-3 rounded-2xl border border-line bg-surface p-4">
            <step.icon className="mt-0.5 size-5 shrink-0 text-brand-blue" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-ink">{step.title}</p>
              <p className="mt-0.5 text-xs text-ink-muted">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>

      <Card actions={<SegmentedTabs label="Payment status" value={view} options={VIEWS} onChange={(next) => { setRows(null); setView(next); }} />}>
        <p className="mb-4 text-sm text-ink-muted">{VIEWS.find((item) => item.key === view)?.hint}</p>
        {!rows ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading payments" /></div>
        ) : !rows.length ? (
          <EmptyState title={view === "RECEIVED" ? "Nothing waiting to post" : "No payments here"} description={view === "RECEIVED" ? "Record a payment when a remittance or patient payment arrives." : undefined} />
        ) : (
          <div className="-mx-5 overflow-x-auto sm:-mx-6">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-semibold sm:px-6">Reference</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">From</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Date</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Method</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Amount</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Unapplied</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-surface-muted/60">
                    <td className="px-5 py-3 sm:px-6">
                      <Link href={`/dashboard/billing/payments/${row.id}`} className="font-mono font-semibold text-ink hover:text-brand-blue">{row.reference}</Link>
                    </td>
                    <td className="px-3 py-3 text-ink">
                      <span className="block">{row.payerName}</span>
                      <span className="text-xs text-ink-muted">{row.source === "PATIENT" ? "Patient payment" : "Insurance payment"}</span>
                    </td>
                    <td className="px-3 py-3 text-ink-muted">{formatDate(row.paymentDate)}</td>
                    <td className="px-3 py-3 text-ink-muted">{paymentMethodLabel(row.method)}</td>
                    <td className="px-3 py-3 text-right text-ink">{formatMoney(row.amount)}</td>
                    <td className={`px-3 py-3 text-right ${Number(row.unapplied) > 0 ? "font-semibold text-amber-700 dark:text-amber-300" : "text-ink-muted"}`}>{formatMoney(row.unapplied)}</td>
                    <td className="px-3 py-3">
                      <StatusBadge tone={PAYMENT_STATUS[row.status].tone}>{PAYMENT_STATUS[row.status].label}</StatusBadge>
                      {nextFor(row) && <p className="mt-1 text-xs text-ink-muted">Next: {nextFor(row)}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows && <LoadOlder key={view} rows={rows} load={(after) => listPayments({ status: view, after })} onLoaded={setRows} />}
      </Card>

      {recording && <RecordPaymentDialog onClose={() => setRecording(false)} />}
    </>
  );
}

function RecordPaymentDialog({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  const router = useRouter();
  const today = todayIn(user.organization.timezone);
  const [source, setSource] = useState<"PAYER" | "PATIENT">("PAYER");
  const [payers, setPayers] = useState<Payer[] | null>(null);
  const [patients, setPatients] = useState<ApiPatientRecord[] | null>(null);
  const [payerId, setPayerId] = useState("");
  const [patientQuery, setPatientQuery] = useState("");
  const [patientId, setPatientId] = useState("");
  const [reference, setReference] = useState("");
  const [paymentDate, setPaymentDate] = useState(today);
  const [method, setMethod] = useState<PaymentMethod>("EFT");
  const [giftCardCode, setGiftCardCode] = useState("");
  const [customMethods, setCustomMethods] = useState<string[]>([]);
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listPayers().then((list) => !cancelled && setPayers(list.filter((payer) => payer.active))).catch(() => !cancelled && setPayers([]));
    listPatientsFromApi().then((list) => !cancelled && setPatients(list)).catch(() => !cancelled && setPatients([]));
    getCatalog().then((catalog) => !cancelled && setCustomMethods(catalog.paymentMethods.custom)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const patientMatches = useMemo(() => {
    const term = patientQuery.trim().toLowerCase();
    return (patients ?? []).filter((patient) => !term || `${patient.firstName} ${patient.lastName}`.toLowerCase().includes(term)).slice(0, 100);
  }, [patients, patientQuery]);

  async function submit() {
    if (source === "PAYER" && !payerId) return setError("Choose the payer.");
    if (source === "PATIENT" && !patientId) return setError("Choose the patient.");
    if (reference.trim().length < 2) return setError("Enter the check, EFT trace or receipt number.");
    if (!(Number(amount) > 0)) return setError("Enter the amount received.");
    if (method === "GIFT_CARD" && giftCardCode.replace(/[^a-z0-9]/gi, "").length !== 12) return setError("Enter the 12-character gift card code.");
    setPending(true);
    setError("");
    try {
      const payment = await createPayment({
        source,
        payerId: source === "PAYER" ? payerId : undefined,
        patientId: source === "PATIENT" ? patientId : undefined,
        reference: reference.trim(),
        paymentDate,
        method,
        giftCardCode: method === "GIFT_CARD" ? giftCardCode : undefined,
        amount: Number(amount),
        notes: notes.trim() || undefined,
      });
      router.push(`/dashboard/billing/payments/${payment.id}`);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "The payment could not be recorded.");
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Record payment"
      description="Record the deposit exactly as received. You'll apply it to claims on the next screen."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={() => void submit()}>Record and apply</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 text-sm font-semibold text-ink">From</legend>
          <SegmentedTabs
            label="Payment source"
            value={source}
            options={[{ key: "PAYER", label: "Insurance payer" }, { key: "PATIENT", label: "Patient" }]}
            onChange={(next) => {
              setSource(next);
              setMethod(next === "PAYER" ? "EFT" : "CARD");
            }}
          />
        </fieldset>
        {source === "PAYER" ? (
          <label className="block text-sm font-semibold text-ink sm:col-span-2">
            Payer
            <select className={`${fieldControlClass} mt-1.5`} value={payerId} onChange={(event) => setPayerId(event.target.value)}>
              <option value="">{payers ? "Choose…" : "Loading…"}</option>
              {(payers ?? []).map((payer) => <option key={payer.id} value={payer.id}>{payer.name}</option>)}
            </select>
          </label>
        ) : (
          <div className="sm:col-span-2">
            <label htmlFor="payment-patient" className="mb-1.5 block text-sm font-semibold text-ink">Patient</label>
            <input id="payment-patient" className={fieldControlClass} placeholder="Search by name" value={patientQuery} onChange={(event) => setPatientQuery(event.target.value)} />
            <select aria-label="Choose patient" size={4} className={`${fieldControlClass} mt-2`} value={patientId} onChange={(event) => setPatientId(event.target.value)}>
              {patientMatches.map((patient) => <option key={patient.id} value={patient.id}>{patient.firstName} {patient.lastName}</option>)}
            </select>
          </div>
        )}
        <label className="block text-sm font-semibold text-ink">
          {source === "PAYER" ? "Check / EFT trace number" : "Receipt number"}
          <input className={`${fieldControlClass} mt-1.5 font-mono`} maxLength={60} value={reference} onChange={(event) => setReference(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink">
          Amount
          <input type="number" min={0.01} step={0.01} className={`${fieldControlClass} mt-1.5`} value={amount} onChange={(event) => setAmount(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink">
          Payment date
          <input type="date" max={today} className={`${fieldControlClass} mt-1.5`} value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink">
          Method
          <select className={`${fieldControlClass} mt-1.5`} value={method} onChange={(event) => setMethod(event.target.value as PaymentMethod)}>
            {(Object.keys(PAYMENT_METHOD_LABEL) as PaymentMethod[]).map((key) => <option key={key} value={key}>{paymentMethodLabel(key)}</option>)}
            {source === "PATIENT" && (
              <>
                <option value="GIFT_CARD">Gift card</option>
                {customMethods.map((custom) => <option key={custom} value={custom}>{custom}</option>)}
              </>
            )}
          </select>
        </label>
        {source === "PATIENT" && method === "GIFT_CARD" && (
          <label className="block text-sm font-semibold text-ink sm:col-span-2">
            Gift card code
            <input className={`${fieldControlClass} mt-1.5 font-mono uppercase`} maxLength={20} placeholder="XXXX-XXXX-XXXX" value={giftCardCode} onChange={(event) => setGiftCardCode(event.target.value)} />
            <span className="mt-1 block text-xs font-normal text-ink-muted">The amount is taken off the card when you record the payment.</span>
          </label>
        )}
        <label className="block text-sm font-semibold text-ink sm:col-span-2">
          Notes <span className="font-normal text-ink-muted">(optional)</span>
          <input className={`${fieldControlClass} mt-1.5`} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} />
        </label>
      </div>
      {source === "PATIENT" && (
        <p className="mt-3 text-xs text-ink-muted">Card payments are recorded here after they&apos;re taken on your terminal. MedSync doesn&apos;t process cards yet.</p>
      )}
      {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}
