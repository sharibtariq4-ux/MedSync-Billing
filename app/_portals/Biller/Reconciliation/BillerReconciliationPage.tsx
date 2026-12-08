// Biller portal › Reconciliation · route /dashboard/billing/reconciliation
// Page: Match what was posted against what reached the bank.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import { getReconciliationQueue, type ReconciliationQueue, type ReconciliationRow } from "@/app/lib/api-client";
import { paymentMethodLabel, formatDate, formatMoney } from "@/app/lib/labels";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import ReconcileDialog from "@/app/_portals/Biller/Reconciliation/ReconcileDialog";

/**
 * Match what was posted against what reached the bank. Electronic remittance (ERA/835)
 * files would automate this; until a clearinghouse is connected it is done by hand.
 */
export default function ReconciliationPage() {
  const [data, setData] = useState<ReconciliationQueue | null>(null);
  const [error, setError] = useState("");
  const [matching, setMatching] = useState<ReconciliationRow | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getReconciliationQueue()
      .then((result) => !cancelled && setData(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Reconciliation could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  return (
    <>
      <PageHeader
        eyebrow="Insurance Payments"
        title="Reconciliation"
        description="Make sure every payment is posted, fully applied and matched to a bank deposit."
      />
      <div className="mb-6">
        <Alert tone="info">Electronic remittances (ERA/835) aren&apos;t connected, so payments are entered from EOBs and matched to deposits by hand.</Alert>
      </div>
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!data ? (
        <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading" /></div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <QueueCard title="Recorded, not posted" empty="Every recorded payment is posted." rows={data.unposted} />
            <QueueCard title="Posted with unapplied money" empty="All posted money is applied to claims." rows={data.unapplied} showUnapplied />
          </div>

          <Card title="Expected deposits" description="Posted, unreconciled payments grouped by date and method. Compare each group with your bank statement.">
            {!data.expectedDeposits.length ? (
              <p className="text-sm text-ink-muted">Nothing waiting to be matched.</p>
            ) : (
              <ul className="divide-y divide-line">
                {data.expectedDeposits.map((group) => (
                  <li key={`${group.date}-${group.method}`} className="flex items-center justify-between py-3 text-sm">
                    <span className="text-ink">{formatDate(group.date, { utc: true })} · {paymentMethodLabel(group.method)} · {group.count} payment{group.count === 1 ? "" : "s"}</span>
                    <span className="font-semibold text-ink">{formatMoney(group.total)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Waiting to be matched to a deposit">
            {!data.unreconciled.length ? (
              <p className="text-sm text-ink-muted">Every posted payment is reconciled.</p>
            ) : (
              <ul className="divide-y divide-line">
                {data.unreconciled.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <div>
                      <Link href={`/dashboard/billing/payments/${row.id}`} className="font-mono font-semibold text-ink hover:text-brand-blue">{row.reference}</Link>
                      <p className="text-xs text-ink-muted">{row.source === "PATIENT" ? `Patient · ${row.payerName}` : row.payerName} · {formatDate(row.paymentDate)} · {paymentMethodLabel(row.method)}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold text-ink">{formatMoney(row.amount)}</span>
                      <Button size="sm" variant="secondary" onClick={() => setMatching(row)}>Mark reconciled</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
      {matching && (
        <ReconcileDialog
          row={matching}
          onClose={() => setMatching(null)}
          onSaved={() => {
            setMatching(null);
            setReload((value) => value + 1);
          }}
        />
      )}
    </>
  );
}

function QueueCard({ title, empty, rows, showUnapplied = false }: { title: string; empty: string; rows: ReconciliationRow[]; showUnapplied?: boolean }) {
  return (
    <Card title={title}>
      {!rows.length ? (
        <p className="text-sm text-ink-muted">{empty}</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <Link href={`/dashboard/billing/payments/${row.id}`} className="min-w-0 truncate font-mono font-semibold text-ink hover:text-brand-blue">{row.reference}</Link>
              <span className="shrink-0 text-ink">{showUnapplied ? `${formatMoney(row.unapplied)} of ${formatMoney(row.amount)}` : formatMoney(row.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
