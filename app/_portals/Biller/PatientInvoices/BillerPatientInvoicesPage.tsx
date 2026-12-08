// Biller portal › Patient Invoices · route /dashboard/billing/invoices
// Page: What patients owe after insurance, the statements sent to them, and refunds of credits.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import EmptyState from "@/app/components/ui/EmptyState";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass } from "@/app/components/ui/TextField";
import {
  createRefund,
  issueStatement,
  listPatientBalances,
  previewStatementRun,
  runStatements,
  type StatementRunPreview,
  type StatementRunResult,
  listPatientCredits,
  listRefunds,
  listStatements,
  voidRefund,
  type PatientBalance,
  type PatientCredit,
  type Refund,
  type RefundMethod,
  type Statement,
} from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDate, formatMoney } from "@/app/lib/labels";
import { moneyUnit } from "@/app/lib/money";
import { todayIn } from "@/app/lib/zoned-time";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

type Tab = "balances" | "statements" | "credits";

/** What patients owe after insurance, the statements sent to them, and refunds of credits. */
export default function PatientInvoicesPage() {
  const [tab, setTab] = useState<Tab>("balances");
  return (
    <>
      <PageHeader
        eyebrow="Patient Billing"
        title="Patient Invoices"
        description="Patient balances come from posted insurance payments (their share) less what they've paid. Statements are snapshots sent to the patient."
      />
      <div className="mb-6">
        <SegmentedTabs
          label="Patient billing views"
          value={tab}
          options={[{ key: "balances", label: "Who owes" }, { key: "statements", label: "Statements sent" }, { key: "credits", label: "Credits & refunds" }]}
          onChange={setTab}
        />
      </div>
      {tab === "balances" && <BalancesTab onIssued={() => setTab("statements")} />}
      {tab === "statements" && <StatementsTab />}
      {tab === "credits" && <CreditsTab />}
    </>
  );
}

function BalancesTab({ onIssued }: { onIssued: () => void }) {
  const { can } = useAuth();
  const [rows, setRows] = useState<PatientBalance[] | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listPatientBalances()
      .then((result) => !cancelled && setRows(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Balances could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  async function issue(patientId: string) {
    setPending(patientId);
    setError("");
    try {
      await issueStatement(patientId);
      onIssued();
    } catch (issueError) {
      setError(issueError instanceof Error ? issueError.message : "The statement could not be issued.");
      setPending(null);
    }
  }

  const owing = rows?.filter((row) => Number(row.balance) > 0) ?? [];
  const [running, setRunning] = useState(false);
  return (
    <Card
      title="Patients who owe"
      actions={can("charges.write") && owing.length > 0 ? <Button size="sm" onClick={() => setRunning(true)}>Send statements to all…</Button> : undefined}
    >
      {running && <StatementRunDialog onClose={() => setRunning(false)} onDone={onIssued} />}
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      {!rows ? (
        <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading balances" /></div>
      ) : !owing.length ? (
        <EmptyState title="No patient balances" description="Balances appear when posted insurance payments assign patient responsibility." />
      ) : (
        <>
        <p className="mb-2 text-sm text-ink-muted">
          <span className="font-semibold text-ink">{owing.length}</span> {owing.length === 1 ? "patient owes" : "patients owe"} a total of{" "}
          <span className="font-semibold text-ink">{formatMoney(owing.reduce((total, row) => total + Number(row.balance), 0))}</span>.
          {owing.some((row) => !row.lastStatementDate) && ` ${owing.filter((row) => !row.lastStatementDate).length} not sent a statement yet.`}
        </p>
        <ul className="divide-y divide-line">
          {owing.map((row) => (
            <li key={row.patient.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm">
                <Link href={`/dashboard/patients/${row.patient.id}`} className="font-semibold text-ink hover:text-brand-blue">{row.patient.firstName} {row.patient.lastName}</Link>
                <p className="text-xs text-ink-muted">
                  {row.claims} visit{row.claims === 1 ? "" : "s"} · oldest {formatDate(row.oldestServiceDate)} · {row.lastStatementDate ? `last statement ${formatDate(row.lastStatementDate)}` : "no statement yet"}
                  {row.patient.hasPortal ? " · uses the portal" : ""}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-lg font-semibold text-ink">{formatMoney(row.balance)}</span>
                {can("charges.write") && (
                  <Button size="sm" loading={pending === row.patient.id} disabled={pending !== null} onClick={() => void issue(row.patient.id)}>Issue statement</Button>
                )}
              </div>
            </li>
          ))}
        </ul>
        </>
      )}
      <p className="mt-4 text-xs text-ink-muted">
        Statements appear in the patient&apos;s portal and can be printed and mailed. Email delivery needs email to be configured on the server.
      </p>
    </Card>
  );
}

/** Statement run: one statement to every patient who owes, with sensible skips. */
function StatementRunDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [minBalance, setMinBalance] = useState("5");
  const [skipDays, setSkipDays] = useState("25");
  const [preview, setPreview] = useState<StatementRunPreview | null>(null);
  const [result, setResult] = useState<StatementRunResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const min = Number(minBalance) || 0;
  const days = Math.min(365, Math.max(0, Math.round(Number(skipDays) || 0)));

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      previewStatementRun(min, days)
        .then((value) => {
          if (cancelled) return;
          setPreview(value);
          setError("");
        })
        .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The preview could not be loaded."));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [min, days]);

  async function run() {
    setBusy(true);
    setError("");
    try {
      setResult(await runStatements(min, days));
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "The statement run failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={result ? () => { onClose(); onDone(); } : onClose}
      title="Send statements"
      description="Issues a statement to every patient who owes at least the minimum and hasn't had one recently. Portal users are notified; print the rest from the Statements sent tab to mail."
      footer={
        result ? (
          <Button onClick={() => { onClose(); onDone(); }}>Done</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button loading={busy} disabled={!preview?.eligible.length} onClick={() => void run()}>
              Send {preview?.eligible.length ?? 0} statement{preview?.eligible.length === 1 ? "" : "s"}
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-3 text-sm">
          <Alert tone="success">
            Issued {result.issued.length} statement{result.issued.length === 1 ? "" : "s"} for {formatMoney(result.total)}.
            {result.withoutPortal > 0 && ` ${result.withoutPortal} patient${result.withoutPortal === 1 ? " doesn't" : "s don't"} use the portal; print and mail those.`}
          </Alert>
          {result.failed.length > 0 && (
            <Alert tone="warning">
              {result.failed.length} couldn&apos;t be issued: {result.failed.map((row) => `${row.name} (${row.reason})`).join("; ")}
            </Alert>
          )}
        </div>
      ) : (
        <div className="space-y-4 text-sm">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="run-min" className="mb-1.5 block font-semibold text-ink">Minimum balance ({moneyUnit()})</label>
              <input id="run-min" type="number" min={0} step="0.01" className={fieldControlClass} value={minBalance} onChange={(event) => setMinBalance(event.target.value)} />
            </div>
            <div>
              <label htmlFor="run-days" className="mb-1.5 block font-semibold text-ink">Skip if sent within (days)</label>
              <input id="run-days" type="number" min={0} max={365} className={fieldControlClass} value={skipDays} onChange={(event) => setSkipDays(event.target.value)} />
            </div>
          </div>
          {!preview ? (
            <div className="flex justify-center py-6 text-brand-blue"><Spinner label="Checking balances" /></div>
          ) : (
            <>
              <p className="text-ink">
                <span className="font-semibold">{preview.eligible.length}</span> patient{preview.eligible.length === 1 ? "" : "s"} will get a statement, totalling{" "}
                <span className="font-semibold">{formatMoney(preview.total)}</span>.
                <span className="text-ink-muted"> Skipped: {preview.skipped.belowMinimum} below the minimum, {preview.skipped.sentRecently} sent recently.</span>
              </p>
              {preview.eligible.length > 0 && (
                <ul className="max-h-48 divide-y divide-line overflow-y-auto rounded-lg border border-line">
                  {preview.eligible.map((row) => (
                    <li key={row.patient.id} className="flex justify-between gap-3 px-3 py-1.5">
                      <span className="text-ink">{row.patient.firstName} {row.patient.lastName}{row.patient.hasPortal ? "" : " · mail"}</span>
                      <span className="font-semibold text-ink">{formatMoney(row.balance)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {error && <Alert tone="error">{error}</Alert>}
        </div>
      )}
    </Dialog>
  );
}

function StatementsTab() {
  const [rows, setRows] = useState<Statement[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listStatements()
      .then((result) => !cancelled && setRows(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Statements could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Card
      title="Statements sent"
      description="Each statement is a snapshot of what the patient owed on the day it was issued. Open one to print or void it. Balances always come from claims and payments, not from statements."
    >
      {error && <Alert tone="error">{error}</Alert>}
      {!rows ? (
        <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading statements" /></div>
      ) : !rows.length ? (
        <EmptyState title="No statements yet" description="Issue one from the Who owes tab." />
      ) : (
        <div className="-mx-5 overflow-x-auto sm:-mx-6">
          <table className="w-full min-w-160 text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                <th scope="col" className="px-5 py-2.5 font-semibold sm:px-6">Statement</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">Patient</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">Issued</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">Due</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Amount due</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((statement) => (
                <tr key={statement.id} className="hover:bg-surface-muted/60">
                  <td className="px-5 py-3 sm:px-6">
                    <Link href={`/dashboard/billing/statements/${statement.id}`} className="font-mono font-semibold text-ink hover:text-brand-blue">{statement.statementNumber}</Link>
                  </td>
                  <td className="px-3 py-3 text-ink">
                    <Link href={`/dashboard/patients/${statement.patient.id}`} className="hover:text-brand-blue">{statement.patient.firstName} {statement.patient.lastName}</Link>
                  </td>
                  <td className="px-3 py-3 text-ink-muted">{formatDate(statement.statementDate)}</td>
                  <td className="px-3 py-3 text-ink-muted">{formatDate(statement.dueDate)}</td>
                  <td className={`px-3 py-3 text-right font-semibold ${statement.status === "VOID" ? "text-ink-muted line-through" : "text-ink"}`}>{formatMoney(statement.amountDue)}</td>
                  <td className="px-3 py-3">
                    {statement.status === "VOID" ? (
                      <StatusBadge tone="neutral">Void</StatusBadge>
                    ) : statement.viewedAt ? (
                      <StatusBadge tone="success">Seen by patient</StatusBadge>
                    ) : (
                      <StatusBadge tone="info">Issued</StatusBadge>
                    )}
                    {statement.status !== "VOID" && statement.viewedAt && <p className="mt-1 text-xs text-ink-muted">Opened {formatDate(statement.viewedAt)}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows && <LoadOlder rows={rows} load={(after) => listStatements(undefined, after)} onLoaded={setRows} />}
    </Card>
  );
}

function CreditsTab() {
  const { user, can } = useAuth();
  const [credits, setCredits] = useState<PatientCredit[] | null>(null);
  const [refunds, setRefunds] = useState<Refund[] | null>(null);
  const [error, setError] = useState("");
  const [refunding, setRefunding] = useState<PatientCredit | null>(null);
  const [voiding, setVoiding] = useState<Refund | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listPatientCredits(), listRefunds()])
      .then(([creditRows, refundRows]) => {
        if (cancelled) return;
        setCredits(creditRows);
        setRefunds(refundRows);
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Credits could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const done = () => {
    setRefunding(null);
    setVoiding(null);
    setReload((value) => value + 1);
  };

  return (
    <div className="space-y-6">
      {error && <Alert tone="error">{error}</Alert>}
      <Card title="Patient credits" description="Claims where the patient has paid more than their share, for example after an insurance recoupment.">
        {!credits ? (
          <div className="flex justify-center py-6 text-brand-blue"><Spinner label="Loading credits" /></div>
        ) : !credits.length ? (
          <p className="text-sm text-ink-muted">No patient credits.</p>
        ) : (
          <ul className="divide-y divide-line">
            {credits.map((credit) => (
              <li key={credit.claimId} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="font-semibold text-ink">{credit.patient.firstName} {credit.patient.lastName}</p>
                  <p className="text-xs text-ink-muted">
                    <Link href={`/dashboard/billing/claims/${credit.claimId}`} className="font-mono text-brand-blue hover:text-teal">{credit.claimNumber}</Link>
                    {" "}· paid {formatMoney(credit.patientPaid)} · share {formatMoney(credit.patientResponsibility)}{Number(credit.refunded) ? ` · refunded ${formatMoney(credit.refunded)}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-emerald-700 dark:text-emerald-300">{formatMoney(credit.credit)} credit</span>
                  {can("refunds.issue") && <Button size="sm" onClick={() => setRefunding(credit)}>Record refund</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Refunds">
        {!refunds ? null : !refunds.length ? (
          <p className="text-sm text-ink-muted">No refunds recorded.</p>
        ) : (
          <ul className="divide-y divide-line">
            {refunds.map((refund) => (
              <li key={refund.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="font-semibold text-ink">{formatMoney(refund.amount)} to {refund.patient.firstName} {refund.patient.lastName}</p>
                  <p className="text-xs text-ink-muted">
                    {formatDate(refund.issuedAt)} · {refund.method.toLowerCase()}{refund.reference ? ` ${refund.reference}` : ""} · {refund.claim.claimNumber} · {refund.reason}
                    {refund.voidReason ? ` · voided: ${refund.voidReason}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {refund.status === "VOID" ? <StatusBadge tone="neutral">Void</StatusBadge> : <StatusBadge tone="success">Issued</StatusBadge>}
                  {refund.status === "ISSUED" && !refund.fromStripe && can("refunds.issue") && <Button size="sm" variant="ghost" onClick={() => setVoiding(refund)}>Void</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
        {refunds && <LoadOlder rows={refunds} load={listRefunds} onLoaded={setRefunds} />}
      </Card>

      {refunding && <RefundDialog credit={refunding} today={todayIn(user.organization.timezone)} onClose={() => setRefunding(null)} onSaved={done} />}
      {voiding && <VoidRefundDialog refund={voiding} onClose={() => setVoiding(null)} onSaved={done} />}
    </div>
  );
}

function RefundDialog({ credit, today, onClose, onSaved }: { credit: PatientCredit; today: string; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState(credit.credit);
  const [method, setMethod] = useState<RefundMethod>("CHECK");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("Overpayment");
  const [issuedOn, setIssuedOn] = useState(today);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (!(Number(amount) > 0) || Number(amount) > Number(credit.credit)) return setError(`Refund between ${formatMoney(0.01)} and ${formatMoney(credit.credit)}.`);
    if (reason.trim().length < 5) return setError("Give a reason.");
    setPending(true);
    setError("");
    try {
      await createRefund({ claimId: credit.claimId, amount: Number(amount), method, reference: reference.trim() || undefined, reason: reason.trim(), issuedOn });
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The refund could not be recorded.");
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Record a refund"
      description={`Record money already returned to ${credit.patient.firstName} ${credit.patient.lastName}. MedSync doesn't send refunds itself.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={() => void save()}>Record refund</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-ink">
          Amount
          <input type="number" min={0.01} max={Number(credit.credit)} step={0.01} className={`${fieldControlClass} mt-1.5`} value={amount} onChange={(event) => setAmount(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink">
          Refunded on
          <input type="date" max={today} className={`${fieldControlClass} mt-1.5`} value={issuedOn} onChange={(event) => setIssuedOn(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink">
          Method
          <select className={`${fieldControlClass} mt-1.5`} value={method} onChange={(event) => setMethod(event.target.value as RefundMethod)}>
            <option value="CHECK">Check</option>
            <option value="CARD">Card refund</option>
            <option value="CASH">Cash</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        <label className="block text-sm font-semibold text-ink">
          Check / reference no.
          <input className={`${fieldControlClass} mt-1.5`} maxLength={60} value={reference} onChange={(event) => setReference(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink sm:col-span-2">
          Reason
          <input className={`${fieldControlClass} mt-1.5`} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} />
        </label>
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}

function VoidRefundDialog({ refund, onClose, onSaved }: { refund: Refund; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (reason.trim().length < 5) return setError("Give a reason.");
    setPending(true);
    try {
      await voidRefund(refund.id, reason.trim());
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The refund could not be voided.");
      setPending(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Void this refund?"
      description="Use this when a recorded refund didn't go through, such as an uncashed or failed refund. The credit returns to the claim."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Keep</Button>
          <Button variant="danger" loading={pending} onClick={() => void save()}>Void refund</Button>
        </>
      }
    >
      <label htmlFor="void-refund-reason" className="mb-1.5 block text-sm font-semibold text-ink">Reason</label>
      <input id="void-refund-reason" data-autofocus className={fieldControlClass} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} />
      {error && <p role="alert" className="mt-2 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}
