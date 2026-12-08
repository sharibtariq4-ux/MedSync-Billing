// Shared by several portals › Point Of Sale · route /dashboard/sales
// Page: Point of sale: check out, past sales, and the daily takings report.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import EmptyState from "@/app/components/ui/EmptyState";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDateTime, formatMoney, paymentMethodLabel } from "@/app/lib/labels";
import { getSalesReport, giftCardBalance, listSales, SALE_LINE_LABEL, type SaleSummary, type SalesReport } from "@/app/lib/sales-client";
import { todayIn } from "@/app/lib/zoned-time";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import Checkout from "@/app/_portals/Shared/PointOfSale/Checkout";
import { SALE_STATUS } from "@/app/_portals/Shared/PointOfSale/status";

type Tab = "checkout" | "sales" | "report";

/** Point of sale: check out, past sales, and the daily takings report. */
export default function SalesPage() {
  const { user, can } = useAuth();
  const canSell = can("sales.write");
  const [tab, setTab] = useState<Tab>(canSell ? "checkout" : "sales");
  const [reload, setReload] = useState(0);
  const today = todayIn(user.organization.timezone);

  return (
    <>
      <PageHeader
        eyebrow="Front desk"
        title="Point of sale"
        description="Sell products, packages, memberships and gift cards, take payment, and see the day's takings. Insurance visits are billed through claims, not here."
      />
      <div className="mb-6">
        <SegmentedTabs
          label="Point of sale"
          value={tab}
          options={[...(canSell ? [{ key: "checkout" as const, label: "Checkout" }] : []), { key: "sales" as const, label: "Sales" }, { key: "report" as const, label: "Report" }]}
          onChange={setTab}
        />
      </div>
      {tab === "checkout" && <GiftCardCheck />}
      {tab === "checkout" && <Checkout onDone={() => setReload((value) => value + 1)} />}
      {tab === "sales" && <SalesList today={today} reload={reload} />}
      {tab === "report" && <ReportView today={today} />}
    </>
  );
}

function GiftCardCheck() {
  const [code, setCode] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);

  async function check() {
    setBusy(true);
    setResult("");
    try {
      const card = await giftCardBalance(code.trim());
      setResult(card.status === "ACTIVE" ? `${formatMoney(card.balance)} left` : card.status === "EXPIRED" ? "This card has expired." : "This card was cancelled.");
    } catch (checkError) {
      setResult(checkError instanceof Error ? checkError.message : "That card couldn't be checked.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-6 flex flex-wrap items-end gap-2">
      <TextField className="w-64" label="Check a gift card balance" value={code} maxLength={20} placeholder="XXXX-XXXX-XXXX" onChange={(event) => setCode(event.target.value)} />
      <Button variant="secondary" loading={busy} disabled={code.replace(/[^a-z0-9]/gi, "").length !== 12} onClick={() => void check()}>Check</Button>
      {result && <p role="status" className="pb-3 text-sm font-semibold text-ink">{result}</p>}
    </div>
  );
}

function SalesList({ today, reload }: { today: string; reload: number }) {
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState<SaleSummary[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listSales({ from, to, status })
      .then((result) => {
        if (cancelled) return;
        setRows(result);
        setError("");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Sales could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [from, to, status, reload]);

  return (
    <Card>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <TextField label="From" type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} />
        <TextField label="To" type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} />
        <label className="block text-sm font-semibold text-ink">
          Status
          <select className={`${fieldControlClass} mt-1.5`} value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All</option>
            <option value="OPEN">Balance due</option>
            <option value="PAID">Paid</option>
            <option value="VOID">Voided</option>
          </select>
        </label>
      </div>
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      {!rows ? <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div> : !rows.length ? (
        <EmptyState title="No sales in this period" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-ink-muted">
                <th scope="col" className="py-2 pr-3 font-semibold">Receipt</th>
                <th scope="col" className="px-3 py-2 font-semibold">When</th>
                <th scope="col" className="px-3 py-2 font-semibold">Customer</th>
                <th scope="col" className="px-3 py-2 font-semibold">Items</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Total</th>
                <th scope="col" className="py-2 pl-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-line">
                  <td className="py-2 pr-3"><Link href={`/dashboard/sales/${row.id}`} className="font-mono font-semibold text-brand-blue hover:underline">{row.number}</Link></td>
                  <td className="px-3 py-2 text-ink-muted">{formatDateTime(row.soldAt)}</td>
                  <td className="px-3 py-2 text-ink">{row.patientId ? <Link href={`/dashboard/patients/${row.patientId}/wallet`} className="hover:underline">{row.customerName}</Link> : row.customerName}</td>
                  <td className="max-w-xs truncate px-3 py-2 text-ink-muted" title={row.items}>{row.kind === "DUES" ? `Dues · ${row.items}` : row.kind === "FEE" ? `Fee · ${row.items}` : row.items}</td>
                  <td className="px-3 py-2 text-right text-ink">{formatMoney(row.total)}{Number(row.owed) > 0 && <span className="block text-xs text-amber-700 dark:text-amber-300">{formatMoney(row.owed)} due</span>}</td>
                  <td className="py-2 pl-3"><StatusBadge tone={SALE_STATUS[row.status].tone}>{SALE_STATUS[row.status].label}</StatusBadge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows && <LoadOlder key={`${from}-${to}-${status}-${reload}`} rows={rows} load={(after) => listSales({ from, to, status, after })} onLoaded={setRows} />}
    </Card>
  );
}

function ReportView({ today }: { today: string }) {
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [report, setReport] = useState<SalesReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!from || !to || from > to) return;
    let cancelled = false;
    getSalesReport(from, to)
      .then((result) => {
        if (cancelled) return;
        setReport(result);
        setError("");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The report could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [from, to]);

  return (
    <div className="space-y-6">
      <div className="grid max-w-md gap-3 sm:grid-cols-2">
        <TextField label="From" type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} />
        <TextField label="To" type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} />
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {!report ? <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Sales" value={String(report.sales)} />
            <Stat label="Collected" value={formatMoney(report.collected)} />
            <Stat label="Still owed" value={formatMoney(report.outstanding)} />
            <Stat label="Gift card balances outstanding" value={formatMoney(report.giftCardLiability.outstanding)} hint={`${report.giftCardLiability.cards} active cards`} />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="By payment method" description="What to expect in the till and on terminal batches.">
              {!report.byMethod.length ? <p className="text-sm text-ink-muted">No payments.</p> : (
                <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
                  {report.byMethod.map((row) => <Row key={row.method} label={row.method === "CARD" ? "Card (terminal)" : paymentMethodLabel(row.method)} value={formatMoney(row.total)} />)}
                </dl>
              )}
            </Card>
            <Card title="Totals">
              <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
                <Row label="Sales including tax and tips" value={formatMoney(report.grossSales)} />
                <Row label="Discounts given" value={formatMoney(report.discounts)} />
                <Row label="Sales tax collected" value={formatMoney(report.tax)} />
                <Row label="Tips" value={formatMoney(report.tips)} />
              </dl>
            </Card>
            <Card title="By item type" description="Before tax.">
              {!report.byKind.length ? <p className="text-sm text-ink-muted">Nothing sold.</p> : (
                <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
                  {report.byKind.map((row) => <Row key={row.kind} label={`${SALE_LINE_LABEL[row.kind] ?? row.kind} (${row.count})`} value={formatMoney(row.total)} />)}
                </dl>
              )}
            </Card>
            <Card title="Tips by staff">
              {!report.tipsByStaff.length ? <p className="text-sm text-ink-muted">No tips.</p> : (
                <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
                  {report.tipsByStaff.map((row) => <Row key={row.userId} label={row.name} value={formatMoney(row.total)} />)}
                </dl>
              )}
            </Card>
            {report.topProducts.length > 0 && (
              <Card title="Top products" className="lg:col-span-2">
                <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
                  {report.topProducts.map((row) => <Row key={row.name} label={`${row.name} × ${row.quantity}`} value={formatMoney(row.total)} />)}
                </dl>
              </Card>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold text-ink">{value}</p>
      {hint && <p className="text-xs text-ink-muted">{hint}</p>}
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right font-semibold text-ink">{value}</dd>
    </>
  );
}
