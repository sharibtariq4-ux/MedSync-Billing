// Receptionist portal › Insurance Eligibility · route /dashboard/eligibility
// Page: Coverage verification, recorded by staff from the payer's portal or phone line.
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
  getEligibilityHistory,
  getEligibilityWorklist,
  recordEligibility,
  type EligibilityCheckRecord,
  type EligibilityInput,
  type EligibilityRow,
} from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { ELIGIBILITY, formatDate, formatMoney } from "@/app/lib/labels";
import { moneyUnit } from "@/app/lib/money";
import { formatDateTimeIn } from "@/app/lib/zoned-time";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

type View = "upcoming" | "due" | "uninsured" | "all";

const METHOD_LABEL: Record<string, string> = { MANUAL_PAYER_PORTAL: "Payer portal", MANUAL_PHONE: "Phone", MANUAL_OTHER: "Other" };

/**
 * Coverage verification, recorded by staff from the payer's portal or phone line.
 * Real-time checks need a clearinghouse connection, which isn't configured.
 */
export default function EligibilityPage() {
  const { user, can } = useAuth();
  const [rows, setRows] = useState<EligibilityRow[] | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("upcoming");
  const [recording, setRecording] = useState<EligibilityRow | null>(null);
  const [history, setHistory] = useState<EligibilityRow | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getEligibilityWorklist()
      .then((result) => !cancelled && setRows(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The worklist could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const shown = (rows ?? []).filter((row) =>
    view === "upcoming" ? row.nextAppointment && row.policy : view === "due" ? row.policy && row.due : view === "uninsured" ? !row.policy : true,
  );
  const counts = rows
    ? {
        upcoming: rows.filter((row) => row.nextAppointment && row.policy).length,
        due: rows.filter((row) => row.policy && row.due).length,
        uninsured: rows.filter((row) => !row.policy).length,
      }
    : null;

  return (
    <>
      <PageHeader
        eyebrow="Front desk"
        title="Insurance & Eligibility"
        description="Verify coverage before visits so claims start out clean. Results older than 30 days are due again."
      />
      <div className="mb-6">
        <Alert tone="info">
          Real-time eligibility (270/271) isn&apos;t connected. Check the payer&apos;s portal or call them, then record the answer here with the reference number.
        </Alert>
      </div>
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}

      <Card
        actions={
          <SegmentedTabs
            label="Worklist view"
            value={view}
            options={[
              { key: "upcoming", label: "Visits this week", count: counts?.upcoming },
              { key: "due", label: "Due for verification", count: counts?.due },
              { key: "uninsured", label: "No insurance", count: counts?.uninsured },
              { key: "all", label: "All" },
            ]}
            onChange={setView}
          />
        }
      >
        {!rows ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading worklist" /></div>
        ) : !shown.length ? (
          <EmptyState title="Nothing in this view" />
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((row) => {
              const status = row.policy ? ELIGIBILITY[row.policy.eligibilityStatus] : null;
              return (
                <li key={row.patient.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 text-sm">
                    <Link href={`/dashboard/patients/${row.patient.id}`} className="font-semibold text-ink hover:text-brand-blue">{row.patient.firstName} {row.patient.lastName}</Link>
                    <p className="text-xs text-ink-muted">
                      {row.policy ? `${row.policy.payerName}${row.policy.memberId ? ` · ${row.policy.memberId}` : " · no member ID"}` : "No insurance on file"}
                      {row.nextAppointment ? ` · visit ${formatDateTimeIn(row.nextAppointment.startsAt, user.organization.timezone)}` : ""}
                    </p>
                    {row.lastCheck && (
                      <p className="text-xs text-ink-muted">
                        Last checked {formatDate(row.lastCheck.checkedAt)} via {METHOD_LABEL[row.lastCheck.source] ?? row.lastCheck.source.toLowerCase()}{row.lastCheck.reference ? ` · ref ${row.lastCheck.reference}` : ""}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {status && <StatusBadge tone={status.tone}>{status.label}</StatusBadge>}
                    {row.policy && row.due && <StatusBadge tone="warning">Due</StatusBadge>}
                    {row.policy && row.lastCheck && <Button size="sm" variant="ghost" onClick={() => setHistory(row)}>History</Button>}
                    {row.policy && can("patients.write") && <Button size="sm" onClick={() => setRecording(row)}>Record check</Button>}
                    {!row.policy && can("patients.write") && (
                      <Link href={`/dashboard/patients/${row.patient.id}`} className="text-sm font-semibold text-brand-blue hover:text-teal">Add insurance</Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {recording && (
        <RecordDialog
          row={recording}
          onClose={() => setRecording(null)}
          onSaved={() => {
            setRecording(null);
            setReload((value) => value + 1);
          }}
        />
      )}
      {history && <HistoryDialog row={history} onClose={() => setHistory(null)} />}
    </>
  );
}

function RecordDialog({ row, onClose, onSaved }: { row: EligibilityRow; onClose: () => void; onSaved: () => void }) {
  const [status, setStatus] = useState<EligibilityInput["status"]>("VERIFIED_ACTIVE");
  const [method, setMethod] = useState<EligibilityInput["method"]>("PAYER_PORTAL");
  const [reference, setReference] = useState("");
  const [copay, setCopay] = useState("");
  const [deductible, setDeductible] = useState("");
  const [coinsurance, setCoinsurance] = useState("");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const needsReference = status === "VERIFIED_ACTIVE" || status === "INACTIVE";

  async function save() {
    if (needsReference && !reference.trim()) return setError("Enter the payer's reference or call number.");
    setPending(true);
    setError("");
    try {
      await recordEligibility({
        policyId: row.policy!.id,
        status,
        method,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
        copay: copay ? Number(copay) : undefined,
        deductibleRemaining: deductible ? Number(deductible) : undefined,
        coinsurancePercent: coinsurance ? Number(coinsurance) : undefined,
      });
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The check could not be recorded.");
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Record verification: ${row.patient.firstName} ${row.patient.lastName}`}
      description={`${row.policy!.payerName}${row.policy!.memberId ? ` · member ${row.policy!.memberId}` : ""}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={() => void save()}>Save result</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-ink">
          Result
          <select className={`${fieldControlClass} mt-1.5`} value={status} onChange={(event) => setStatus(event.target.value as EligibilityInput["status"])}>
            <option value="VERIFIED_ACTIVE">Active coverage confirmed</option>
            <option value="INACTIVE">Coverage inactive</option>
            <option value="INFORMATION_REQUIRED">Payer needs more information</option>
            <option value="MANUAL_REVIEW">Needs review</option>
            <option value="FAILED">Couldn&apos;t verify</option>
          </select>
        </label>
        <label className="block text-sm font-semibold text-ink">
          Checked via
          <select className={`${fieldControlClass} mt-1.5`} value={method} onChange={(event) => setMethod(event.target.value as EligibilityInput["method"])}>
            <option value="PAYER_PORTAL">Payer portal</option>
            <option value="PHONE">Phone</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        <label className="block text-sm font-semibold text-ink sm:col-span-2">
          Reference / call number {needsReference ? "" : <span className="font-normal text-ink-muted">(optional)</span>}
          <input className={`${fieldControlClass} mt-1.5`} maxLength={80} value={reference} onChange={(event) => setReference(event.target.value)} />
        </label>
        {status === "VERIFIED_ACTIVE" && (
          <>
            <label className="block text-sm font-semibold text-ink">
              Copay <span className="font-normal text-ink-muted">({moneyUnit()})</span>
              <input type="number" min={0} step={0.01} className={`${fieldControlClass} mt-1.5`} value={copay} onChange={(event) => setCopay(event.target.value)} />
            </label>
            <label className="block text-sm font-semibold text-ink">
              Deductible remaining
              <input type="number" min={0} step={0.01} className={`${fieldControlClass} mt-1.5`} value={deductible} onChange={(event) => setDeductible(event.target.value)} />
            </label>
            <label className="block text-sm font-semibold text-ink">
              Coinsurance %
              <input type="number" min={0} max={100} step={1} className={`${fieldControlClass} mt-1.5`} value={coinsurance} onChange={(event) => setCoinsurance(event.target.value)} />
            </label>
          </>
        )}
        <label className="block text-sm font-semibold text-ink sm:col-span-2">
          Notes
          <textarea rows={2} maxLength={1000} className={`${fieldControlClass} mt-1.5`} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="e.g. Spoke with Dana; referral required for specialists" />
        </label>
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}

function HistoryDialog({ row, onClose }: { row: EligibilityRow; onClose: () => void }) {
  const [checks, setChecks] = useState<EligibilityCheckRecord[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    getEligibilityHistory(row.policy!.id).then((result) => !cancelled && setChecks(result)).catch(() => !cancelled && setChecks([]));
    return () => {
      cancelled = true;
    };
  }, [row]);
  return (
    <Dialog open onClose={onClose} title="Verification history" description={`${row.patient.firstName} ${row.patient.lastName} · ${row.policy!.payerName}`}>
      {!checks ? (
        <Spinner size="sm" />
      ) : !checks.length ? (
        <p className="text-sm text-ink-muted">No checks recorded.</p>
      ) : (
        <ul className="space-y-3">
          {checks.map((check) => (
            <li key={check.id} className="rounded-xl border border-line p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <StatusBadge tone={ELIGIBILITY[check.status].tone}>{ELIGIBILITY[check.status].label}</StatusBadge>
                <span className="text-xs text-ink-muted">{formatDate(check.checkedAt)} · {METHOD_LABEL[check.source] ?? check.source}</span>
              </div>
              <p className="mt-1.5 text-xs text-ink-muted">
                {check.reference ? `Ref ${check.reference}` : "No reference"}
                {check.summary?.copay ? ` · copay ${formatMoney(check.summary.copay)}` : ""}
                {check.summary?.deductibleRemaining ? ` · deductible left ${formatMoney(check.summary.deductibleRemaining)}` : ""}
                {check.summary?.coinsurancePercent !== undefined ? ` · coinsurance ${check.summary.coinsurancePercent}%` : ""}
              </p>
              {check.summary?.notes && <p className="mt-1 text-ink">{check.summary.notes}</p>}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
