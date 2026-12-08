// Biller portal › Accounts Receivable · route /dashboard/billing/receivables
// Page: Insurance A/R aged from submission, plus what patients owe after insurance.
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
import { assignClaim, getReceivables, issueStatement, type AgingBucket, type Receivables } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { CLAIM_STATUS, formatDate, formatMoney } from "@/app/lib/labels";
import { formatDateTimeIn } from "@/app/lib/zoned-time";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

type BucketFilter = "all" | AgingBucket["key"];

/** Insurance A/R aged from submission, plus what patients owe after insurance. */
export default function ReceivablesPage() {
  const { user } = useAuth();
  const [data, setData] = useState<Receivables | null>(null);
  const [error, setError] = useState("");
  const [bucket, setBucket] = useState<BucketFilter>("all");
  const [busy, setBusy] = useState("");
  // What happened, by claim or patient id, shown in place of its button.
  const [done, setDone] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState("");

  async function act(key: string, work: () => Promise<string>) {
    setBusy(key);
    setActionError("");
    try {
      const result = await work();
      setDone((current) => ({ ...current, [key]: result }));
    } catch (workError) {
      setActionError(workError instanceof Error ? workError.message : "That couldn't be done.");
    } finally {
      setBusy("");
    }
  }

  useEffect(() => {
    let cancelled = false;
    getReceivables()
      .then((result) => !cancelled && setData(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Receivables could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading receivables" /></div>;

  const claims = bucket === "all" ? data.insurance.claims : data.insurance.claims.filter((row) => row.bucket === bucket);
  const max = Math.max(...data.insurance.buckets.map((item) => Number(item.amount)), 1);

  return (
    <>
      <PageHeader
        eyebrow="Revenue Cycle"
        title="Accounts Receivable"
        description={`What payers and patients still owe, from posted payments. As of ${formatDateTimeIn(data.asOf, user.organization.timezone)}.`}
      />

      {actionError && <div className="mb-6"><Alert tone="error">{actionError}</Alert></div>}
      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <Card title="Insurance A/R" className="lg:col-span-2" description="Age counts from submission (or the date of service if not recorded).">
          <p className="text-3xl font-bold tracking-tight text-ink">{formatMoney(data.insurance.total)}</p>
          <ul className="mt-5 space-y-2.5" aria-label="Insurance A/R by age">
            {data.insurance.buckets.map((item) => (
              <li key={item.key} className="grid grid-cols-[64px_minmax(0,1fr)_100px] items-center gap-3 text-sm">
                <span className="text-ink-muted">{item.key} d</span>
                <span className="h-2.5 rounded-full bg-surface-muted">
                  <span
                    className={`block h-2.5 rounded-full ${item.key === "91-120" || item.key === "120+" ? "bg-red-500" : item.key === "61-90" ? "bg-amber-500" : "bg-brand-blue"}`}
                    style={{ width: `${(Number(item.amount) / max) * 100}%` }}
                  />
                </span>
                <span className="text-right font-semibold text-ink">{formatMoney(item.amount)}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Patient balances" description="Patient responsibility not yet paid.">
          <p className="text-3xl font-bold tracking-tight text-ink">{formatMoney(data.patient.total)}</p>
          <p className="mt-2 text-sm text-ink-muted">{data.patient.claims.length} claim{data.patient.claims.length === 1 ? "" : "s"} with a patient balance</p>
        </Card>
      </div>

      {data.insurance.byPayer.length > 0 && (
        <Card title="By payer" className="mb-6">
          <div className="-mx-5 overflow-x-auto sm:-mx-6">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-semibold sm:px-6">Payer</th>
                  {data.insurance.buckets.map((item) => <th key={item.key} scope="col" className="px-3 py-2.5 text-right font-semibold">{item.key}</th>)}
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.insurance.byPayer.map((payer) => (
                  <tr key={payer.payerName}>
                    <td className="px-5 py-3 text-ink sm:px-6">{payer.payerName}<span className="block text-xs text-ink-muted">{payer.claims} claim{payer.claims === 1 ? "" : "s"}</span></td>
                    {payer.buckets.map((item) => <td key={item.key} className="px-3 py-3 text-right text-ink">{Number(item.amount) ? formatMoney(item.amount) : "—"}</td>)}
                    <td className="px-3 py-3 text-right font-semibold text-ink">{formatMoney(payer.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card
        title="Open insurance claims"
        className="mb-6"
        actions={
          <SegmentedTabs
            label="Age"
            value={bucket}
            options={[{ key: "all", label: "All" }, ...data.insurance.buckets.map((item) => ({ key: item.key, label: item.key }))]}
            onChange={setBucket}
          />
        }
      >
        {!claims.length ? (
          <EmptyState title="Nothing outstanding" description={bucket === "all" ? "Submitted claims with a payer balance appear here." : undefined} />
        ) : (
          <div className="-mx-5 overflow-x-auto sm:-mx-6">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-semibold sm:px-6">Claim</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Patient</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Payer</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Submitted</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Age</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Balance</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Follow-up</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {claims.map((row) => (
                  <tr key={row.id} className="hover:bg-surface-muted/60">
                    <td className="px-5 py-3 sm:px-6"><Link href={`/dashboard/billing/claims/${row.id}`} className="font-mono font-semibold text-ink hover:text-brand-blue">{row.claimNumber}</Link></td>
                    <td className="px-3 py-3 text-ink">{row.patient.firstName} {row.patient.lastName}</td>
                    <td className="px-3 py-3 text-ink">{row.payerName}</td>
                    <td className="px-3 py-3 text-ink-muted">{row.submittedAt ? formatDate(row.submittedAt) : `service ${formatDate(row.serviceDate)}`}</td>
                    <td className={`px-3 py-3 text-right ${row.ageDays > 90 ? "font-semibold text-red-600" : "text-ink"}`}>{row.ageDays} d</td>
                    <td className="px-3 py-3 text-right font-semibold text-ink">{formatMoney(row.balance)}</td>
                    <td className="px-3 py-3"><StatusBadge tone={CLAIM_STATUS[row.status].tone}>{CLAIM_STATUS[row.status].label}</StatusBadge></td>
                    <td className="px-3 py-3">
                      {done[row.id] ? <span className="text-xs text-ink-muted">{done[row.id]}</span> : row.assignedToId === user.id ? <span className="text-xs text-ink-muted">Assigned to you</span> : (
                        <Button size="sm" variant="secondary" loading={busy === row.id} disabled={busy !== ""} onClick={() => void act(row.id, async () => { await assignClaim(row.id, user.id); return "Assigned to you"; })}>
                          {row.assignedToId ? "Take over" : "Assign to me"}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Patient balances by claim">
        {!data.patient.claims.length ? (
          <p className="text-sm text-ink-muted">No patient balances.</p>
        ) : (
          <ul className="divide-y divide-line">
            {data.patient.claims.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <span>
                  <span className="font-semibold text-ink">{row.patient.firstName} {row.patient.lastName}</span>
                  <span className="block text-xs text-ink-muted">
                    <Link href={`/dashboard/billing/claims/${row.id}`} className="font-mono text-brand-blue hover:text-teal">{row.claimNumber}</Link>
                    {" "}· service {formatDate(row.serviceDate)} · responsibility {formatMoney(row.patientResponsibility)} · paid {formatMoney(row.patientPaid)}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <span className="font-semibold text-ink">{formatMoney(row.balance)}</span>
                  {done[row.patient.id] ? <span className="text-xs text-ink-muted">{done[row.patient.id]}</span> : (
                    <Button size="sm" variant="secondary" loading={busy === row.patient.id} disabled={busy !== ""} onClick={() => void act(row.patient.id, async () => `Statement ${(await issueStatement(row.patient.id)).statementNumber} issued`)}>
                      Issue statement
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-ink-muted">A statement covers everything the patient owes, not just one claim.</p>
      </Card>
    </>
  );
}
