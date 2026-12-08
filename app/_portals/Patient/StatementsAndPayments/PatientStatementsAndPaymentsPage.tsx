// Patient portal › Statements And Payments · route /dashboard/patient/billing
// Page: The patient's own bills: what they owe after insurance, statements, and payments.
"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { getMyBilling, type MyBilling } from "@/app/lib/api-client";
import { paymentMethodLabel, formatDate, formatMoney } from "@/app/lib/labels";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import PayOnline, { PaymentReturnNotice } from "@/app/_portals/Patient/StatementsAndPayments/PayOnline";

/** The patient's own bills: what they owe after insurance, statements, and payments. */
export default function MyBillingPage() {
  const [data, setData] = useState<MyBilling | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getMyBilling()
      .then((result) => !cancelled && setData(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Your billing information could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <Alert tone="error" title="Billing unavailable">{error}</Alert>;
  if (!data) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading your bills" /></div>;
  const owes = Number(data.balance);

  return (
    <>
      <PageHeader title="Statements & Payments" description="What you owe after insurance, your statements, and the payments you've made." />
      <Suspense fallback={null}><PaymentReturnNotice /></Suspense>

      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <Card title="Your balance" className="lg:col-span-1">
          <p className={`text-4xl font-bold tracking-tight ${owes > 0 ? "text-ink" : "text-emerald-700 dark:text-emerald-300"}`}>{formatMoney(Math.abs(owes))}</p>
          <p className="mt-1 text-sm text-ink-muted">{owes > 0 ? "Amount due" : owes < 0 ? "Credit on your account. The practice will contact you about a refund." : "Nothing due right now."}</p>
          <div className="mt-4">
            {data.onlinePayment.available ? <PayOnline balance={Number(data.onlinePayment.payable)} note={data.onlinePayment.reason} /> : <Alert tone="info">{data.onlinePayment.reason}</Alert>}
          </div>
          {data.practice && (
            <p className="mt-3 text-xs text-ink-muted">
              {data.practice.name}{data.practice.phone ? ` · ${data.practice.phone}` : ""}{data.practice.contactEmail ? ` · ${data.practice.contactEmail}` : ""}
            </p>
          )}
        </Card>

        <Card title="Statements" className="lg:col-span-2">
          {!data.statements.length ? (
            <p className="text-sm text-ink-muted">No statements yet. You&apos;ll get one when you owe something after insurance.</p>
          ) : (
            <ul className="divide-y divide-line">
              {data.statements.map((statement) => (
                <li key={statement.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <Link href={`/dashboard/patient/billing/statements/${statement.id}`} className="text-ink hover:text-brand-blue">
                    <span className="font-semibold">Statement {statement.statementNumber}</span>
                    <span className="block text-xs text-ink-muted">Issued {formatDate(statement.statementDate)} · due {formatDate(statement.dueDate)}</span>
                  </Link>
                  <span className="font-semibold text-ink">{formatMoney(statement.amountDue)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Visits billed to insurance" description="Insurance decides what it pays and what your share is. These amounts update as payments are posted." className="mb-6">
        {!data.visits.length ? (
          <p className="text-sm text-ink-muted">No visits have been billed yet.</p>
        ) : (
          <div className="-mx-5 overflow-x-auto sm:-mx-6">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-semibold sm:px-6">Visit</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Insurance status</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Charges</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Insurance paid</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Your share</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">You owe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.visits.map((visit) => (
                  <tr key={visit.claimNumber}>
                    <td className="px-5 py-3 sm:px-6">
                      <span className="font-semibold text-ink">{formatDate(visit.serviceDate)}</span>
                      <span className="block text-xs text-ink-muted">{visit.provider} · {visit.insurance}</span>
                    </td>
                    <td className="px-3 py-3 text-ink">{visit.status}</td>
                    <td className="px-3 py-3 text-right text-ink">{formatMoney(visit.billed)}</td>
                    <td className="px-3 py-3 text-right text-ink">{formatMoney(visit.insurancePaid)}</td>
                    <td className="px-3 py-3 text-right text-ink">{formatMoney(visit.yourShare)}</td>
                    <td className="px-3 py-3 text-right font-semibold text-ink">{formatMoney(visit.youOwe)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Payments and refunds">
        {!data.payments.length && !data.refunds.length ? (
          <p className="text-sm text-ink-muted">No payments recorded.</p>
        ) : (
          <ul className="divide-y divide-line">
            {data.payments.map((payment) => (
              <li key={payment.id} className="flex items-center justify-between py-3 text-sm">
                <span className="text-ink">{formatDate(payment.paymentDate)} · {paymentMethodLabel(payment.method)} · receipt {payment.reference}</span>
                <span className="font-semibold text-ink">{formatMoney(payment.amount)}</span>
              </li>
            ))}
            {data.refunds.map((refund) => (
              <li key={refund.id} className="flex items-center justify-between py-3 text-sm">
                <span className="text-ink">{formatDate(refund.issuedAt)} · refund ({refund.method.toLowerCase()})</span>
                <StatusBadge tone="success">{formatMoney(refund.amount)} refunded</StatusBadge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
