// Website › shared component (components › billing)
// What it does: The printable superbill document.
"use client";

import Link from "next/link";
import { Printer } from "lucide-react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import type { Superbill } from "../../lib/billing-edi-client";
import { formatDate, formatMoney, paymentMethodLabel } from "../../lib/labels";
import { exactMoney } from "../../lib/money";
import type { InsuranceReceipt } from "../../lib/sales-client";

/**
 * A superbill: the itemized visit summary patients submit to their insurer themselves
 * (out-of-network or self-pay), with diagnosis and procedure codes and fees.
 */
export default function SuperbillDocument({ bill, receipt, backHref, backLabel }: {
  bill: Superbill;
  /** Turns the superbill into an insurance receipt: adds what was paid. */
  receipt?: Pick<InsuranceReceipt, "charged" | "insurancePaid" | "patientPaid" | "patientPayments" | "claimNumbers">;
  backHref?: string;
  backLabel?: string;
}) {
  const place = (value: { city: string | null; region: string | null; postalCode: string | null }) =>
    [value.city, [value.region, value.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        {backHref ? <Link href={backHref} className="text-sm font-semibold text-brand-blue hover:text-teal">← {backLabel ?? "Back"}</Link> : <span />}
        <Button onClick={() => window.print()} icon={<Printer className="size-4" aria-hidden="true" />}>{receipt ? "Print receipt" : "Print superbill"}</Button>
      </div>
      {bill.status !== "SIGNED" && bill.status !== "AMENDED" && (
        <div className="mb-4 print:hidden"><Alert tone="warning">The encounter isn&apos;t signed yet, so codes may still change.</Alert></div>
      )}
      <article className="mx-auto max-w-3xl rounded-2xl bg-white p-8 text-slate-900 shadow-sm ring-1 ring-line print:max-w-none print:rounded-none print:p-0 print:shadow-none print:ring-0">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-300 pb-4">
          <div>
            <p className="text-xl font-bold">{bill.practice.name}</p>
            <p className="text-sm">{bill.practice.streetAddress}</p>
            <p className="text-sm">{place(bill.practice)}</p>
            {bill.practice.phone && <p className="text-sm">{bill.practice.phone}</p>}
          </div>
          <div className="text-right text-sm">
            <p className="text-lg font-bold uppercase tracking-wide">{receipt ? "Receipt for insurance" : "Superbill"}</p>
            <p>Date of service: {formatDate(bill.serviceDate)}</p>
            {bill.practice.taxId && <p>Tax ID: {bill.practice.taxId}</p>}
            {bill.practice.billingNpi && <p>Group NPI: {bill.practice.billingNpi}</p>}
          </div>
        </header>

        <section className="grid gap-6 border-b border-slate-300 py-4 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs font-bold uppercase text-slate-500">Patient</p>
            <p className="font-semibold">{bill.patient.firstName} {bill.patient.lastName}</p>
            <p>Born {formatDate(bill.patient.dateOfBirth, { utc: true })}{bill.patient.sex ? ` · ${bill.patient.sex}` : ""}</p>
            <p>{bill.patient.address}</p>
            <p>{place(bill.patient)}</p>
          </div>
          <div>
            <p className="text-xs font-bold uppercase text-slate-500">Provider</p>
            <p className="font-semibold">{bill.provider.fullName}</p>
            <p>{bill.provider.specialty}</p>
            {bill.provider.npi && <p>NPI {bill.provider.npi}</p>}
            {bill.provider.licenseNumber && <p>License {bill.provider.licenseNumber}</p>}
          </div>
          {bill.patient.policies.length > 0 && (
            <div className="sm:col-span-2">
              <p className="text-xs font-bold uppercase text-slate-500">Insurance</p>
              {bill.patient.policies.map((policy) => (
                <p key={`${policy.payerName}-${policy.memberId}`}>
                  {policy.isPrimary ? "Primary" : "Other"}: {policy.payerName}{policy.planName ? ` (${policy.planName})` : ""}
                  {policy.memberId ? ` · member ${policy.memberId}` : ""}{policy.groupNumber ? ` · group ${policy.groupNumber}` : ""}
                </p>
              ))}
            </div>
          )}
        </section>

        <section className="border-b border-slate-300 py-4 text-sm">
          <p className="mb-2 text-xs font-bold uppercase text-slate-500">Diagnoses (ICD-10-CM)</p>
          {!bill.diagnoses.length ? <p>None recorded.</p> : (
            <ol className="space-y-1">
              {bill.diagnoses.map((diagnosis) => (
                <li key={diagnosis.letter}><span className="font-mono font-semibold">{diagnosis.letter}. {diagnosis.code}</span> {diagnosis.description}</li>
              ))}
            </ol>
          )}
        </section>

        <section className="py-4 text-sm">
          <p className="mb-2 text-xs font-bold uppercase text-slate-500">Services</p>
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-slate-300 text-xs uppercase text-slate-500">
                <th className="py-1 pr-2">Code</th>
                <th className="py-1 pr-2">Description</th>
                <th className="py-1 pr-2">Dx</th>
                <th className="py-1 pr-2 text-right">Units</th>
                <th className="py-1 pr-2 text-right">Fee</th>
                <th className="py-1 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {bill.procedures.map((procedure, index) => (
                <tr key={`${procedure.code}-${index}`} className="border-b border-slate-200">
                  <td className="py-1.5 pr-2 font-mono font-semibold">{procedure.code}{procedure.modifiers.length ? `-${procedure.modifiers.join("-")}` : ""}</td>
                  <td className="py-1.5 pr-2">{procedure.description}</td>
                  <td className="py-1.5 pr-2 font-mono">{procedure.pointers.join("")}</td>
                  <td className="py-1.5 pr-2 text-right">{procedure.units}</td>
                  <td className="py-1.5 pr-2 text-right">{procedure.fee ? exactMoney(procedure.fee) : "—"}</td>
                  <td className="py-1.5 text-right">{exactMoney(procedure.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={5} className="pt-3 text-right font-bold">Total charges</td>
                <td className="pt-3 text-right font-bold">{formatMoney(bill.total)}</td>
              </tr>
            </tfoot>
          </table>
        </section>

        {receipt && (
          <section className="border-t border-slate-300 py-4 text-sm">
            <p className="mb-2 text-xs font-bold uppercase text-slate-500">Payments</p>
            <dl className="grid max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-1">
              <dt>Charged</dt><dd className="text-right">{exactMoney(receipt.charged)}</dd>
              <dt>Paid by insurance</dt><dd className="text-right">{exactMoney(receipt.insurancePaid)}</dd>
              <dt className="font-bold">Paid by patient</dt><dd className="text-right font-bold">{formatMoney(receipt.patientPaid)}</dd>
            </dl>
            {receipt.patientPayments.length > 0 && (
              <ul className="mt-3 space-y-0.5 text-xs text-slate-600">
                {receipt.patientPayments.map((payment) => (
                  <li key={`${payment.reference}-${payment.date}`}>{formatDate(payment.date)} · {paymentMethodLabel(payment.method)} · receipt {payment.reference} · {exactMoney(payment.amount)}</li>
                ))}
              </ul>
            )}
            {receipt.claimNumbers.length > 0 && <p className="mt-2 text-xs text-slate-500">Claim {receipt.claimNumbers.join(", ")}</p>}
          </section>
        )}

        <footer className="mt-6 grid gap-8 text-sm sm:grid-cols-2">
          <div>
            <div className="h-10 border-b border-slate-400" />
            <p className="mt-1 text-xs text-slate-500">Provider signature</p>
          </div>
          <div>
            <div className="h-10 border-b border-slate-400" />
            <p className="mt-1 text-xs text-slate-500">Date</p>
          </div>
          <p className="text-xs text-slate-500 sm:col-span-2">
            {receipt
              ? "Send this receipt to your insurance company or HSA/FSA administrator for reimbursement. Keep a copy for your records."
              : "Submit this superbill to your insurance company for reimbursement. Keep a copy for your records."}
          </p>
        </footer>
      </article>
    </>
  );
}
