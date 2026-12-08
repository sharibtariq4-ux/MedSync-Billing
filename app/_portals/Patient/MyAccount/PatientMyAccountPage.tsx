// Patient portal › My Account · route /dashboard/patient/wallet
// Page: Patient portal: my packages, membership, credit, gift cards, purchases and receipts for insurance.
"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import TextField from "@/app/components/ui/TextField";
import { VISIT_TYPE_LABEL, formatDate, formatMoney } from "@/app/lib/labels";
import { getMyWallet, listMyReceipts, myGiftCardBalance, type Wallet } from "@/app/lib/sales-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import PayOnline, { PaymentReturnNotice } from "@/app/_portals/Patient/StatementsAndPayments/PayOnline";

/** Patient portal: my packages, membership, credit, gift cards, purchases and receipts for insurance. */
export default function MyAccountPage() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [receipts, setReceipts] = useState<Awaited<ReturnType<typeof listMyReceipts>> | null>(null);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [balance, setBalance] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getMyWallet()
      .then((result) => !cancelled && setWallet(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Your account could not be loaded."));
    listMyReceipts().then((rows) => !cancelled && setReceipts(rows)).catch(() => !cancelled && setReceipts([]));
    return () => {
      cancelled = true;
    };
  }, []);

  async function check() {
    setChecking(true);
    setBalance(null);
    try {
      const result = await myGiftCardBalance(code.trim());
      setBalance(result.status === "ACTIVE" ? `${formatMoney(result.balance)} left` : result.status === "EXPIRED" ? "This card has expired." : "This card has been cancelled.");
    } catch (checkError) {
      setBalance(checkError instanceof Error ? checkError.message : "We couldn't check that card.");
    } finally {
      setChecking(false);
    }
  }

  const active = wallet?.packages.filter((pkg) => pkg.status === "ACTIVE") ?? [];

  return (
    <>
      <PageHeader eyebrow="Billing" title="My account" description="Your packages and membership, credit, gift cards, purchases, and receipts to send to your insurance." />
      <Suspense fallback={null}><PaymentReturnNotice /></Suspense>
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!wallet ? <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div> : (
        <div className="grid gap-6 lg:grid-cols-2">
          {wallet.owed && Number(wallet.owed) > 0 && (
            <div className="lg:col-span-2"><Alert tone="warning">You owe {formatMoney(wallet.owed)} for purchases, dues or fees. {wallet.canPayOnline ? "Pay online under Purchases, at the front desk or by phone." : "Pay at the front desk or call the practice."}</Alert></div>
          )}
          <Card title="Packages & membership">
            {!active.length ? <p className="text-sm text-ink-muted">You don&apos;t have an active package or membership.</p> : (
              <ul className="divide-y divide-line text-sm">
                {active.map((pkg) => (
                  <li key={pkg.id} className="py-2.5">
                    <p className="font-semibold text-ink">{pkg.name}</p>
                    <p className="text-ink-muted">
                      {pkg.visitsLeft !== null ? `${pkg.visitsLeft} visit${pkg.visitsLeft === 1 ? "" : "s"} left${pkg.kind === "MEMBERSHIP" ? " this period" : ""}` : "Membership"}
                      {pkg.visitType ? ` · ${VISIT_TYPE_LABEL[pkg.visitType as keyof typeof VISIT_TYPE_LABEL] ?? pkg.visitType}` : ""}
                      {pkg.discountPercent ? ` · ${pkg.discountPercent}% off products` : ""}
                    </p>
                    <p className="text-xs text-ink-muted">{pkg.expiresAt ? `Use by ${formatDate(pkg.expiresAt)}` : pkg.nextDueAt ? `Next dues ${formatDate(pkg.nextDueAt)}` : ""}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Credit & gift cards">
            <div className="space-y-3 text-sm">
              <p className="text-ink">Account credit: <span className="font-semibold">{formatMoney(wallet.creditAvailable ?? "0")}</span></p>
              {wallet.giftCards.length > 0 && (
                <div>
                  <p className="font-semibold text-ink">Gift cards you bought</p>
                  <ul className="mt-1 space-y-0.5">
                    {wallet.giftCards.map((card) => (
                      <li key={card.id} className="flex justify-between gap-2">
                        <span className="font-mono">{card.code}{card.recipientName ? <span className="ml-2 font-sans text-xs text-ink-muted">for {card.recipientName}</span> : null}</span>
                        <span>{card.status === "VOID" ? "Cancelled" : formatMoney(card.balance)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
                <div className="w-56"><TextField label="Check a gift card balance" value={code} maxLength={20} onChange={(event) => setCode(event.target.value)} placeholder="XXXX-XXXX-XXXX" /></div>
                <Button size="sm" variant="secondary" loading={checking} disabled={code.replace(/[^a-z0-9]/gi, "").length !== 12} onClick={() => void check()}>Check</Button>
              </div>
              {balance && <p className="text-ink" role="status">{balance}</p>}
            </div>
          </Card>

          <Card title="Purchases">
            {!wallet.sales.length ? <p className="text-sm text-ink-muted">No purchases yet.</p> : (
              <ul className="divide-y divide-line text-sm">
                {wallet.sales.map((sale) => (
                  <li key={sale.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    {wallet.canPayOnline && sale.status === "OPEN" && Number(sale.owed) >= 1 && (
                      <details className="order-last w-full rounded-xl border border-line p-3">
                        <summary className="cursor-pointer font-semibold text-brand-blue">Pay {formatMoney(sale.owed)} online</summary>
                        <div className="mt-3"><PayOnline balance={Number(sale.owed)} saleId={sale.id} note="You'll be taken to our payment processor's secure page." /></div>
                      </details>
                    )}
                    <Link href={`/dashboard/patient/sales/${sale.id}`} className="text-brand-blue hover:underline">{formatDate(sale.soldAt)} · {sale.kind === "DUES" ? "Membership dues" : sale.kind === "FEE" ? "Missed-visit fee" : `Receipt ${sale.number}`}</Link>
                    <span className="text-ink">{sale.status === "VOID" ? "Voided" : Number(sale.owed) > 0 ? `${formatMoney(sale.owed)} due` : formatMoney(sale.total)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Receipts for insurance" description="Itemized with codes, for out-of-network claims or HSA/FSA reimbursement.">
            {!receipts ? <Spinner size="sm" /> : !receipts.length ? <p className="text-sm text-ink-muted">No visits with billed services yet.</p> : (
              <ul className="divide-y divide-line text-sm">
                {receipts.slice(0, 24).map((row) => (
                  <li key={row.encounterId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="text-ink">{formatDate(row.serviceDate)} · {row.provider}</span>
                    <Link href={`/dashboard/patient/receipts/${row.encounterId}`} className="font-semibold text-brand-blue hover:underline">Receipt</Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
