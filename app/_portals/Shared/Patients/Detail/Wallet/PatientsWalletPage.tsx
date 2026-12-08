// Shared by several portals › Patients › Detail › Wallet · route /dashboard/patients/[id]/wallet
// Page: A patient's packages and account: packages, membership, account credit, gift cards and desk sales.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge, { type StatusTone } from "@/app/components/ui/StatusBadge";
import TextField from "@/app/components/ui/TextField";
import { getPatientFromApi } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { VISIT_TYPE_LABEL, formatDate, formatMoney } from "@/app/lib/labels";
import { moneyLimit, moneyUnit } from "@/app/lib/money";
import { cancelHeldPackage, getWallet, issueCredit, listPatientReceipts, voidCredit, type HeldPackage, type Wallet } from "@/app/lib/sales-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import { SALE_STATUS } from "@/app/_portals/Shared/PointOfSale/status";

const PACKAGE_STATUS: Record<HeldPackage["status"], { label: string; tone: StatusTone }> = {
  ACTIVE: { label: "Active", tone: "success" },
  USED_UP: { label: "Used up", tone: "neutral" },
  EXPIRED: { label: "Expired", tone: "warning" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

export default function PatientWalletPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading" /></div>}>
      <WalletView />
    </Suspense>
  );
}

function WalletView() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const canSell = can("sales.write");
  const canCredit = can("catalog.manage") || can("refunds.issue");
  const canReceipts = can("claims.read") || can("invoices.read") || can("payments.read");
  const [name, setName] = useState("");
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [receipts, setReceipts] = useState<Awaited<ReturnType<typeof listPatientReceipts>> | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [crediting, setCrediting] = useState(false);
  const [cancelling, setCancelling] = useState<{ kind: "package" | "credit"; id: string; label: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getPatientFromApi(id).then((patient) => !cancelled && setName(`${patient.firstName} ${patient.lastName}`)).catch(() => undefined);
    getWallet(id)
      .then((result) => !cancelled && setWallet(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The account could not be loaded."));
    if (canReceipts) listPatientReceipts(id).then((rows) => !cancelled && setReceipts(rows)).catch(() => !cancelled && setReceipts([]));
    return () => {
      cancelled = true;
    };
  }, [id, reload, canReceipts]);

  const refresh = () => setReload((value) => value + 1);
  const seesMoney = wallet?.owed !== null && wallet?.owed !== undefined;

  return (
    <>
      <PageHeader
        eyebrow="Patient account"
        title={name ? `${name}: packages & account` : "Packages & account"}
        description="Packages, membership, account credit, gift cards and desk sales. Insurance balances are on the ledger."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href={`/dashboard/patients/${id}`} className="inline-flex h-11 items-center rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-muted">Patient record</Link>
            {canSell && <Link href="/dashboard/sales" className="inline-flex h-11 items-center rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-muted">Point of sale</Link>}
          </div>
        }
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!wallet ? <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div> : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Packages & membership" className="lg:col-span-2">
            {!wallet.packages.length ? <p className="text-sm text-ink-muted">None yet. Sell one from the point of sale.</p> : (
              <ul className="divide-y divide-line text-sm">
                {wallet.packages.map((pkg) => (
                  <li key={pkg.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                    <div>
                      <p className="font-semibold text-ink">{pkg.name} <StatusBadge tone={PACKAGE_STATUS[pkg.status].tone}>{PACKAGE_STATUS[pkg.status].label}</StatusBadge></p>
                      <p className="text-ink-muted">
                        {pkg.kind === "MEMBERSHIP" ? "Membership" : "Package"}
                        {pkg.visitsTotal !== null ? ` · ${pkg.visitsUsed} of ${pkg.visitsTotal} visits used${pkg.kind === "MEMBERSHIP" ? " this period" : ""}` : ""}
                        {pkg.visitType ? ` · ${VISIT_TYPE_LABEL[pkg.visitType as keyof typeof VISIT_TYPE_LABEL] ?? pkg.visitType} visits` : ""}
                        {pkg.discountPercent ? ` · ${pkg.discountPercent}% off products` : ""}
                      </p>
                      <p className="text-xs text-ink-muted">
                        Since {formatDate(pkg.startsAt)}
                        {pkg.expiresAt ? ` · expires ${formatDate(pkg.expiresAt)}` : ""}
                        {pkg.status === "ACTIVE" && pkg.nextDueAt ? ` · next dues ${formatDate(pkg.nextDueAt)}` : ""}
                      </p>
                    </div>
                    {canSell && pkg.status === "ACTIVE" && (
                      <Button size="sm" variant="ghost" onClick={() => setCancelling({ kind: "package", id: pkg.id, label: pkg.name })}>{pkg.kind === "MEMBERSHIP" ? "Cancel membership" : "Cancel package"}</Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {seesMoney && (
            <>
              <Card
                title="Account credit"
                description={wallet.creditAvailable && Number(wallet.creditAvailable) > 0 ? `${formatMoney(wallet.creditAvailable)} available at the desk.` : undefined}
                actions={canCredit ? <Button size="sm" variant="secondary" onClick={() => setCrediting(true)}>Give credit</Button> : undefined}
              >
                {!wallet.credits.length ? <p className="text-sm text-ink-muted">No credit.</p> : (
                  <ul className="divide-y divide-line text-sm">
                    {wallet.credits.map((credit) => (
                      <li key={credit.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <span className="text-ink">{formatMoney(credit.balance)} <span className="text-xs text-ink-muted">of {formatMoney(credit.amount)} · {credit.reason} · {formatDate(credit.createdAt)}</span></span>
                        {credit.status === "VOID" ? <StatusBadge tone="neutral">Cancelled</StatusBadge> : canCredit && Number(credit.balance) > 0 ? (
                          <Button size="sm" variant="ghost" onClick={() => setCancelling({ kind: "credit", id: credit.id, label: `${formatMoney(credit.balance)} credit` })}>Cancel</Button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card title="Gift cards bought">
                {!wallet.giftCards.length ? <p className="text-sm text-ink-muted">None.</p> : (
                  <ul className="divide-y divide-line text-sm">
                    {wallet.giftCards.map((card) => (
                      <li key={card.id} className="flex justify-between gap-2 py-2">
                        <span className="font-mono text-ink">{card.code}{card.recipientName ? <span className="ml-2 font-sans text-xs text-ink-muted">for {card.recipientName}</span> : null}</span>
                        <span className="text-ink">{card.status === "VOID" ? "Cancelled" : formatMoney(card.balance)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card title="Desk sales" description={wallet.owed && Number(wallet.owed) > 0 ? `${formatMoney(wallet.owed)} owed.` : undefined} className="lg:col-span-2">
                {!wallet.sales.length ? <p className="text-sm text-ink-muted">No sales.</p> : (
                  <ul className="divide-y divide-line text-sm">
                    {wallet.sales.map((sale) => (
                      <li key={sale.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <span>
                          <Link href={`/dashboard/sales/${sale.id}`} className="font-mono font-semibold text-brand-blue hover:underline">{sale.number}</Link>
                          <span className="ml-2 text-ink-muted">{formatDate(sale.soldAt)}{sale.kind === "DUES" ? " · membership dues" : sale.kind === "FEE" ? " · missed-visit fee" : ""}</span>
                        </span>
                        <span className="flex items-center gap-2">
                          <span className="text-ink">{formatMoney(sale.total)}</span>
                          <StatusBadge tone={SALE_STATUS[sale.status].tone}>{Number(sale.owed) > 0 ? `${formatMoney(sale.owed)} due` : SALE_STATUS[sale.status].label}</StatusBadge>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </>
          )}

          {canReceipts && (
            <Card title="Receipts for insurance" description="Itemized receipts with codes and payments, for out-of-network claims or HSA/FSA reimbursement." className="lg:col-span-2">
              {!receipts ? <Spinner size="sm" /> : !receipts.length ? <p className="text-sm text-ink-muted">No signed visits with billed services yet.</p> : (
                <ul className="divide-y divide-line text-sm">
                  {receipts.slice(0, 20).map((row) => (
                    <li key={row.encounterId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="text-ink">{formatDate(row.serviceDate)} · {row.provider}<span className="ml-2 text-xs text-ink-muted">patient paid {formatMoney(row.youPaid)}</span></span>
                      <Link href={`/dashboard/receipts/${row.encounterId}?patient=${id}`} className="text-sm font-semibold text-brand-blue hover:underline">Receipt</Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
      )}

      {crediting && <CreditDialog patientId={id} onClose={() => setCrediting(false)} onSaved={() => { setCrediting(false); refresh(); }} />}
      {cancelling && (
        <ConfirmCancel
          target={cancelling}
          onClose={() => setCancelling(null)}
          onDone={() => { setCancelling(null); refresh(); }}
        />
      )}
    </>
  );
}

function CreditDialog({ patientId, onClose, onSaved }: { patientId: string; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      onClose={onClose}
      title="Give account credit"
      description="Credit can be spent at the desk on products, packages and other items. It isn't cash and can't pay insurance balances."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            loading={busy}
            disabled={!(Number(amount) > 0) || reason.trim().length < 3}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await issueCredit({ patientId, amount: Number(amount), reason: reason.trim() });
                onSaved();
              } catch (saveError) {
                setError(saveError instanceof Error ? saveError.message : "The credit could not be issued.");
                setBusy(false);
              }
            }}
          >
            Give credit
          </Button>
        </>
      }
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={`Amount (${moneyUnit()})`} type="number" min={0.01} max={moneyLimit(5000)} step={0.01} value={amount} onChange={(event) => setAmount(event.target.value)} />
        <TextField label="Reason" value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} placeholder="Goodwill, returned product…" />
      </div>
    </Dialog>
  );
}

function ConfirmCancel({ target, onClose, onDone }: { target: { kind: "package" | "credit"; id: string; label: string }; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const needsReason = target.kind === "credit";
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Cancel ${target.label}?`}
      description={target.kind === "package" ? "No more visits can be used and no more dues will be raised. Nothing is refunded automatically." : "The remaining balance can no longer be spent."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Keep it</Button>
          <Button
            variant="danger"
            loading={busy}
            disabled={needsReason && reason.trim().length < 3}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                if (target.kind === "package") await cancelHeldPackage(target.id);
                else await voidCredit(target.id, reason.trim());
                onDone();
              } catch (cancelError) {
                setError(cancelError instanceof Error ? cancelError.message : "It could not be cancelled.");
                setBusy(false);
              }
            }}
          >
            Cancel it
          </Button>
        </>
      }
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      {needsReason && <TextField label="Reason" value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} />}
    </Dialog>
  );
}
