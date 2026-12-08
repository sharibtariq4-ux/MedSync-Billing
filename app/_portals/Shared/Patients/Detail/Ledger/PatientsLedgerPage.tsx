// Shared by several portals › Patients › Detail › Ledger · route /dashboard/patients/[id]/ledger
// Page: A patient's financial ledger: charges, payments, adjustments and account balance.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Download, Printer } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import { getPatientLedger, type LedgerEntry, type PatientLedger } from "@/app/lib/billing-edi-client";
import { downloadCsv } from "@/app/lib/csv";
import { formatDate, formatMoney } from "@/app/lib/labels";
import { currencyRow } from "@/app/lib/money";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import AccountPanel from "@/app/_portals/Shared/Patients/Detail/Ledger/AccountPanel";

const TYPE_LABEL: Record<LedgerEntry["type"], string> = {
  CHARGE: "Charge",
  INSURANCE_PAYMENT: "Insurance payment",
  ADJUSTMENT: "Adjustment",
  PATIENT_PAYMENT: "Patient payment",
  REFUND: "Refund",
  WRITE_OFF: "Write-off",
};

export default function LedgerPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading ledger" /></div>}>
      <Ledger />
    </Suspense>
  );
}

/** Patient ledger: every charge, payment, adjustment and refund with a running balance. */
function Ledger() {
  const { id } = useParams<{ id: string }>();
  const [ledger, setLedger] = useState<PatientLedger | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getPatientLedger(id)
      .then((result) => !cancelled && setLedger(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The ledger could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id, reload]);

  if (error) return <Alert tone="error" title="Ledger unavailable">{error}</Alert>;
  if (!ledger) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading ledger" /></div>;
  const name = `${ledger.patient.firstName} ${ledger.patient.lastName}`;

  function exportCsv() {
    downloadCsv(`ledger-${name.replace(/\s+/g, "-").toLowerCase()}.csv`, [
      ["Date", "Type", "Description", "Claim", "Reference", "Amount", "Balance"],
      ...ledger!.entries.map((entry) => [entry.date.slice(0, 10), TYPE_LABEL[entry.type], entry.description, entry.claimNumber, entry.reference ?? "", entry.amount, entry.balance]),
      [],
      currencyRow(),
    ]);
  }

  return (
    <>
      <Link href={`/dashboard/patients/${ledger.patient.id}`} className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal print:hidden">← {name}</Link>
      <PageHeader
        eyebrow="Patient account"
        title={`Ledger · ${name}`}
        description={`Born ${formatDate(ledger.patient.dateOfBirth, { utc: true })}. Charges count once per visit; secondary claims add only their payments and adjustments.`}
        actions={
          <div className="flex gap-2 print:hidden">
            <Button variant="secondary" onClick={exportCsv} icon={<Download className="size-4" aria-hidden="true" />}>CSV</Button>
            <Button variant="secondary" onClick={() => window.print()} icon={<Printer className="size-4" aria-hidden="true" />}>Print</Button>
          </div>
        }
      />

      <AccountPanel patientId={ledger.patient.id} onChanged={() => setReload((value) => value + 1)} />

      <dl className="mb-6 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["Charges", ledger.totals.charges],
          ["Insurance paid", ledger.totals.insurancePayments],
          ["Adjustments & write-offs", ledger.totals.adjustments],
          ["Patient paid", ledger.totals.patientPayments],
          ["Insurance owes", ledger.totals.insuranceBalance],
          ["Patient owes", ledger.totals.patientBalance],
        ].map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-line bg-surface p-4">
            <dt className="text-xs text-ink-muted">{label}</dt>
            <dd className="mt-1 text-lg font-bold text-ink">{formatMoney(value)}</dd>
          </div>
        ))}
      </dl>

      <Card title={`Account balance ${formatMoney(ledger.totals.accountBalance)}`}>
        {!ledger.entries.length ? (
          <p className="text-sm text-ink-muted">No billing activity yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-180 text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Description</th>
                  <th className="py-2 pr-3">Claim</th>
                  <th className="py-2 pr-3 text-right">Amount</th>
                  <th className="py-2 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {ledger.entries.map((entry, index) => (
                  <tr key={`${entry.claimId}-${entry.type}-${index}`}>
                    <td className="py-2 pr-3 text-ink">{formatDate(entry.date, { utc: true })}</td>
                    <td className="py-2 pr-3 text-ink">{TYPE_LABEL[entry.type]}</td>
                    <td className="py-2 pr-3 text-ink-muted">{entry.description}{entry.reference ? ` · ${entry.reference}` : ""}</td>
                    <td className="py-2 pr-3">
                      <Link href={`/dashboard/billing/claims/${entry.claimId}`} className="font-mono text-ink hover:text-brand-blue">{entry.claimNumber}</Link>
                    </td>
                    <td className={`py-2 pr-3 text-right font-semibold ${Number(entry.amount) < 0 ? "text-emerald-700 dark:text-emerald-300" : "text-ink"}`}>{formatMoney(entry.amount)}</td>
                    <td className="py-2 text-right text-ink">{formatMoney(entry.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
