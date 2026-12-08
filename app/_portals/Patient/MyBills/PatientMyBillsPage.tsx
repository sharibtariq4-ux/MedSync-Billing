// Patient portal › My Bills · route /dashboard/patient/bills
// Page: Every bill in one place: front desk invoices and fees, visits billed to insurance, and statements.
"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { FileText, Receipt, Stethoscope } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Card from "@/app/components/ui/Card";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { getMyBilling, type MyBilling } from "@/app/lib/api-client";
import { formatDate, formatMoney } from "@/app/lib/labels";
import { Localized, useT } from "@/app/lib/language";
import { getMyWallet, type Wallet } from "@/app/lib/sales-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import PayOnline, { PaymentReturnNotice } from "@/app/_portals/Patient/StatementsAndPayments/PayOnline";

type Bill = {
  key: string;
  kind: "DESK" | "VISIT" | "STATEMENT";
  date: string;
  title: string;
  detail: string;
  amount: string;
  owed: number;
  status: "DUE" | "PAID" | "VOID" | "INFO";
  href: string;
};
type Show = "due" | "paid" | "all";

const SHOW: Array<[Show, string]> = [["due", "Still to pay"], ["paid", "Paid"], ["all", "All"]];
const ICONS = { DESK: Receipt, VISIT: Stethoscope, STATEMENT: FileText };

/** Every bill in one place: front desk invoices and fees, visits billed to insurance, and statements. */
export default function MyBillsPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading your bills" /></div>}>
      <Bills />
    </Suspense>
  );
}

function Bills() {
  const t = useT();
  const [billing, setBilling] = useState<MyBilling | null>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [error, setError] = useState("");
  const [show, setShow] = useState<Show>("due");

  useEffect(() => {
    let cancelled = false;
    Promise.all([getMyBilling(), getMyWallet()])
      .then(([billingResult, walletResult]) => {
        if (cancelled) return;
        setBilling(billingResult);
        setWallet(walletResult);
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Your bills couldn't be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  const bills = useMemo<Bill[]>(() => {
    if (!billing || !wallet) return [];
    const desk = wallet.sales.map((sale): Bill => ({
      key: `sale-${sale.id}`,
      kind: "DESK",
      date: sale.soldAt,
      title: sale.kind === "DUES" ? "Membership dues" : sale.kind === "FEE" ? "Missed-visit fee" : `Invoice ${sale.number}`,
      detail: "Front desk: consultation fees, products and packages",
      amount: sale.total,
      owed: sale.status === "OPEN" ? Number(sale.owed) : 0,
      status: sale.status === "VOID" ? "VOID" : sale.status === "OPEN" && Number(sale.owed) > 0 ? "DUE" : "PAID",
      href: `/dashboard/patient/sales/${sale.id}`,
    }));
    const visits = billing.visits.map((visit): Bill => ({
      key: `visit-${visit.claimNumber}`,
      kind: "VISIT",
      date: visit.serviceDate,
      title: `Visit with ${visit.provider}`,
      detail: `Billed to ${visit.insurance}: ${visit.status}. Insurance paid ${formatMoney(visit.insurancePaid)}.`,
      amount: visit.yourShare,
      owed: Number(visit.youOwe),
      status: Number(visit.youOwe) > 0 ? "DUE" : "PAID",
      href: "/dashboard/patient/billing",
    }));
    // A statement lists visits that are already above, so it never adds to the total owed.
    const statements = billing.statements.map((statement): Bill => ({
      key: `statement-${statement.id}`,
      kind: "STATEMENT",
      date: statement.statementDate,
      title: `Statement ${statement.statementNumber}`,
      detail: statement.status === "VOID" ? "Cancelled by the hospital" : `Due by ${formatDate(statement.dueDate, { utc: true })}. It lists the visits above.`,
      amount: statement.amountDue,
      owed: 0,
      status: statement.status === "VOID" ? "VOID" : "INFO",
      href: `/dashboard/patient/billing/statements/${statement.id}`,
    }));
    return [...desk, ...visits, ...statements].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  }, [billing, wallet]);

  if (error) return <Alert tone="error" title={t("Your bills couldn't be loaded")}>{error}</Alert>;
  if (!billing || !wallet) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label={t("Loading your bills")} /></div>;

  const deskOwed = Math.max(0, Number(wallet.owed ?? 0));
  // A visit that was overpaid leaves a credit. It's shown on its own, not taken off silently.
  const visitOwed = billing.visits.reduce((sum, visit) => sum + Math.max(0, Number(visit.youOwe)), 0);
  const credit = billing.visits.reduce((sum, visit) => sum + Math.max(0, -Number(visit.youOwe)), 0);
  const total = deskOwed + visitOwed;
  const shown = bills.filter((bill) => show === "all" || (show === "due" ? bill.status === "DUE" : bill.status === "PAID"));

  return (
    <Localized>
      <PageHeader eyebrow={t("Billing")} title={t("My Bills")} description={t("Every bill from this hospital in one place: front desk invoices and fees, visits billed to insurance, and statements.")} />
      <PaymentReturnNotice />

      <div className="grid gap-4 md:grid-cols-3">
        <Card title={t("Total you owe")} className="md:col-span-1">
          <p className="text-3xl font-bold text-ink" dir="ltr">{formatMoney(total)}</p>
          <dl className="mt-3 space-y-1 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-ink-muted">{t("Front desk invoices and fees")}</dt><dd dir="ltr">{formatMoney(deskOwed)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-muted">{t("Visits after insurance")}</dt><dd dir="ltr">{formatMoney(visitOwed)}</dd></div>
            {credit > 0 && <div className="flex justify-between gap-3 font-semibold text-emerald-700 dark:text-emerald-300"><dt>{t("Credit from overpaid visits")}</dt><dd dir="ltr">{formatMoney(credit)}</dd></div>}
          </dl>
          {credit > 0 && <p className="mt-3 text-xs leading-5 text-ink-muted">{t("The hospital can use your credit for what you owe, or refund it. Ask the front desk.")}</p>}
          {total <= 0 && <p className="mt-3 text-sm font-semibold text-emerald-700 dark:text-emerald-300">{t("You're all paid up.")}</p>}
        </Card>
        <Card title={t("Pay")} className="md:col-span-2">
          {visitOwed >= 1 && billing.onlinePayment.available && Number(billing.onlinePayment.payable) >= 1 ? (
            <PayOnline balance={Number(billing.onlinePayment.payable)} note={t("This pays your visits after insurance. Pay front desk invoices from the list below.")} />
          ) : (
            <p className="text-sm leading-6 text-ink-muted">
              {total > 0 ? t("Pay a front desk invoice from the list below, or at the front desk.") : t("Nothing to pay right now.")}{" "}
              {visitOwed > 0 && !billing.onlinePayment.available ? t(billing.onlinePayment.reason) : ""}
            </p>
          )}
          {billing.practice?.phone && <p className="mt-3 text-sm text-ink-muted">{t("Questions about a bill? Call")} <span dir="ltr">{billing.practice.phone}</span>.</p>}
        </Card>
      </div>

      <section aria-label={t("My Bills")} className="mt-6">
        <div role="tablist" aria-label={t("Which bills")} className="mb-4 inline-flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1">
          {SHOW.map(([value, label]) => (
            <button key={value} type="button" role="tab" aria-selected={show === value} onClick={() => setShow(value)}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${show === value ? "bg-navy text-white" : "text-ink-muted hover:text-ink"}`}>
              {t(label)} ({bills.filter((bill) => value === "all" || (value === "due" ? bill.status === "DUE" : bill.status === "PAID")).length})
            </button>
          ))}
        </div>

        {!shown.length ? (
          <EmptyState title={t(show === "due" ? "Nothing to pay" : "No bills here")} description={t(show === "due" ? "You have no unpaid bills." : "Bills appear here after a visit or purchase.")} />
        ) : (
          <ul className="space-y-3">
            {shown.map((bill) => {
              const Icon = ICONS[bill.kind];
              return (
                <li key={bill.key} className="rounded-2xl border border-line bg-surface p-4">
                  <div className="flex flex-wrap items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-brand-blue"><Icon className="size-5" aria-hidden="true" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-ink"><Link href={bill.href} className="hover:text-brand-blue hover:underline">{t(bill.title)}</Link></p>
                      <p className="text-xs text-ink-muted"><span dir="ltr">{formatDate(bill.date, { utc: bill.kind !== "DESK" })}</span> · {t(bill.detail)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold text-ink" dir="ltr">{formatMoney(bill.status === "DUE" ? bill.owed : bill.amount)}</p>
                      <StatusBadge tone={bill.status === "DUE" ? "warning" : bill.status === "PAID" ? "success" : "neutral"}>
                        {t(bill.status === "DUE" ? "Due" : bill.status === "PAID" ? "Paid" : bill.status === "VOID" ? "Cancelled" : "Statement")}
                      </StatusBadge>
                    </div>
                  </div>
                  {bill.kind === "DESK" && bill.status === "DUE" && wallet.canPayOnline && bill.owed >= 1 && (
                    <details className="mt-3 rounded-xl bg-surface-muted p-3 text-sm">
                      <summary className="cursor-pointer font-semibold text-brand-blue">{t("Pay this online")}</summary>
                      <div className="mt-3"><PayOnline balance={bill.owed} saleId={bill.key.slice(5)} note={t("You'll be taken to our payment processor's secure page.")} /></div>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </Localized>
  );
}
