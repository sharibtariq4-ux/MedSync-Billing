// Shared by several portals › shared parts
// Part of this tab: A patient statement as it was issued (the snapshot), laid out to print on one page.
"use client";

import { Printer } from "lucide-react";
import Button from "@/app/components/ui/Button";
import StatusBadge from "@/app/components/ui/StatusBadge";
import type { StatementDocument as StatementData } from "@/app/lib/api-client";
import { formatDate } from "@/app/lib/labels";
import { bothCurrencies, moneyIn } from "@/app/lib/money";

/**
 * A patient statement as it was issued (the snapshot), laid out to print on one page.
 * Shared by the billing team's view and the patient portal.
 */
export default function StatementDocument({ statement, audience }: { statement: StatementData; audience: "staff" | "patient" }) {
  const practice = statement.practice;
  const patient = statement.patient;
  // From the day it was issued, so a reprint never changes.
  const rate = Number(statement.pkrPerUsd) || null;
  const money = (value: string) => moneyIn(value, statement.currency);
  const total = bothCurrencies(statement.amountDue, statement.currency, rate);
  const address = (parts: Array<string | null | undefined>) => parts.filter(Boolean).join(", ");

  return (
    <article className="rounded-2xl border border-line bg-surface p-6 shadow-(--medsync-shadow) sm:p-10 print:border-0 print:p-0 print:shadow-none">
      <header className="flex flex-wrap items-start justify-between gap-6 border-b border-line pb-6">
        <div>
          <p className="text-xl font-bold text-ink">{practice?.name ?? "Your provider"}</p>
          <p className="mt-1 text-sm text-ink-muted">{address([practice?.streetAddress, practice?.city, practice?.region, practice?.postalCode]) || "Address not on file"}</p>
          {(practice?.phone || practice?.contactEmail) && (
            <p className="text-sm text-ink-muted">{[practice?.phone, practice?.contactEmail].filter(Boolean).join(" · ")}</p>
          )}
        </div>
        <div className="text-right">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Statement</p>
          <p className="font-mono text-lg font-semibold text-ink">{statement.statementNumber}</p>
          <p className="text-sm text-ink-muted">Issued {formatDate(statement.statementDate)}</p>
          {statement.status === "VOID" && <div className="mt-2"><StatusBadge tone="neutral">Void</StatusBadge></div>}
        </div>
      </header>

      <section className="grid gap-6 py-6 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Patient</p>
          <p className="mt-1 font-semibold text-ink">{patient.firstName} {patient.lastName}</p>
          <p className="text-sm text-ink-muted">{address([patient.address, patient.city, patient.region, patient.postalCode]) || "Address not on file"}</p>
        </div>
        <div className="rounded-xl bg-surface-muted p-4 sm:text-right print:bg-transparent print:p-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Amount due</p>
          <p className="text-2xl font-bold text-ink">{total}</p>
          <p className="text-sm text-ink-muted">Please pay by {formatDate(statement.dueDate)}</p>
        </div>
      </section>

      <div className="-mx-6 overflow-x-auto sm:-mx-10 print:mx-0">
        <table className="w-full min-w-[640px] text-left text-sm print:min-w-0">
          <thead className="border-y border-line text-xs uppercase tracking-wide text-ink-muted">
            <tr>
              <th scope="col" className="px-6 py-2.5 font-semibold sm:px-10 print:px-0">Visit</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">Charges</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">Insurance paid</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">Adjustments</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">You paid</th>
              <th scope="col" className="px-6 py-2.5 text-right font-semibold sm:px-10 print:px-0">You owe</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {statement.items.map((item) => (
              <tr key={item.claimId}>
                <td className="px-6 py-3 sm:px-10 print:px-0">
                  <span className="font-semibold text-ink">{formatDate(item.serviceDate)} · {item.provider}</span>
                  <span className="block text-xs text-ink-muted">{item.payerName} · claim {item.claimNumber}</span>
                </td>
                <td className="px-3 py-3 text-right text-ink">{money(item.billed)}</td>
                <td className="px-3 py-3 text-right text-ink">−{money(item.insurancePaid)}</td>
                <td className="px-3 py-3 text-right text-ink">−{money(item.adjustments)}</td>
                <td className="px-3 py-3 text-right text-ink">−{money(item.patientPaid)}</td>
                <td className="px-6 py-3 text-right font-semibold text-ink sm:px-10 print:px-0">{money(item.balance)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-line">
            <tr>
              <td colSpan={5} className="px-6 py-3 text-right font-semibold text-ink sm:px-10 print:px-0">Total due</td>
              <td className="px-6 py-3 text-right text-lg font-bold text-ink sm:px-10 print:px-0">{total}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <footer className="mt-6 space-y-2 text-xs leading-5 text-ink-muted">
        {rate && (
          <p>
            You pay in {statement.currency}. The ≈ amount is an estimate at 1 USD = PKR {rate.toLocaleString("en-US", { maximumFractionDigits: 4 })}
            {statement.pkrRateAt ? ` (rate from ${formatDate(statement.pkrRateAt)})` : ""}.
          </p>
        )}
        <p>
          &ldquo;You owe&rdquo; is the share your insurance assigned to you (deductible, copay or coinsurance) less what you&apos;ve paid. Amounts reflect
          payments posted by {formatDate(statement.statementDate)}; anything paid after that isn&apos;t shown here.
        </p>
        <p>
          {audience === "patient"
            ? "To pay, open Statements & Payments in the patient portal, go to the front desk or call the practice. Call with any questions about this statement."
            : "Questions? Patients can contact the practice at the details above."}
        </p>
        {statement.status === "VOID" && statement.voidReason && <p className="font-semibold text-ink">Voided: {statement.voidReason}</p>}
      </footer>

      <div className="mt-6 print:hidden">
        <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.print()}>Print</Button>
      </div>
    </article>
  );
}
