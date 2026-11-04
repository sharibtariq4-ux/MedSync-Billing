"use client";

import Link from "next/link";
import AskMedBot from "../../../components/ai/AskMedBot";
import { useEffect, useState } from "react";
import Alert from "../../../components/ui/Alert";
import Button from "../../../components/ui/Button";
import Card from "../../../components/ui/Card";
import Dialog from "../../../components/ui/Dialog";
import EmptyState from "../../../components/ui/EmptyState";
import SegmentedTabs from "../../../components/ui/SegmentedTabs";
import Spinner from "../../../components/ui/Spinner";
import StatusBadge from "../../../components/ui/StatusBadge";
import { fieldControlClass } from "../../../components/ui/TextField";
import { listDenialAssignees, listDenials, updateDenial, type AppealStatus, type Denial, type DenialList } from "../../../lib/api-client";
import { useAuth } from "../../../lib/auth/AuthProvider";
import { APPEAL_STATUS, formatDate, formatMoney, personName } from "../../../lib/labels";
import { todayIn } from "../../../lib/zoned-time";
import { PageHeader } from "../../components/WorkspacePage";

type State = "open" | "resolved" | "all";

/** Denials recorded from payer responses, with their appeal workflow. */
export default function DenialsPage() {
  const { user, can } = useAuth();
  const today = todayIn(user.organization.timezone);
  const [state, setState] = useState<State>("open");
  const [data, setData] = useState<DenialList | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Denial | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listDenials(state)
      .then((result) => !cancelled && setData(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Denials could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [state, reload]);

  return (
    <>
      <PageHeader
        eyebrow="Revenue Cycle"
        title="Rejections & Denials"
        description="Denials recorded from payer responses. Assign each one, track the appeal deadline and record the outcome."
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}

      {data && data.byReason.length > 0 && (
        <Card title="Open denials by reason" className="mb-6">
          <ul className="flex flex-wrap gap-2">
            {data.byReason.map((group) => (
              <li key={group.reasonCode ?? "none"} className="rounded-xl border border-line px-3 py-2 text-sm">
                <span className="font-mono font-semibold text-ink">{group.reasonCode ?? "No code"}</span>
                <span className="ml-2 text-ink-muted">{group.count} · {formatMoney(group.amount)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card
        actions={
          <SegmentedTabs
            label="Denial state"
            value={state}
            options={[{ key: "open", label: "Open" }, { key: "resolved", label: "Resolved" }, { key: "all", label: "All" }]}
            onChange={(next) => { setData(null); setState(next); }}
          />
        }
      >
        {!data ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading denials" /></div>
        ) : !data.denials.length ? (
          <EmptyState title={state === "open" ? "No open denials" : "Nothing here"} description="Denials appear when a payer response is recorded as denied on a claim." />
        ) : (
          <ul className="divide-y divide-line">
            {data.denials.map((denial) => {
              const overdue = !denial.resolvedAt && denial.appealDueAt && denial.appealDueAt.slice(0, 10) < today;
              return (
                <li key={denial.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 text-sm">
                    <p className="font-semibold text-ink">
                      {denial.groupCode && denial.reasonCode ? `${denial.groupCode}-${denial.reasonCode}` : denial.reasonCode ?? "No code"} · {denial.payerReason}
                    </p>
                    <p className="text-xs text-ink-muted">
                      <Link href={`/dashboard/billing/claims/${denial.claim.id}`} className="font-mono font-semibold text-brand-blue hover:text-teal">{denial.claim.claimNumber}</Link>
                      {" "}· {denial.claim.patient.firstName} {denial.claim.patient.lastName} · {denial.claim.payerName} · service {formatDate(denial.claim.serviceDate)}
                    </p>
                    <p className="text-xs text-ink-muted">
                      Denied {formatDate(denial.createdAt)}{denial.deniedAmount ? ` · ${formatMoney(denial.deniedAmount)}` : ""}
                      {denial.assignedTo ? ` · assigned to ${denial.assignedTo.name}` : " · unassigned"}
                    </p>
                    {denial.notes && <p className="mt-1 text-xs text-ink">{denial.notes}</p>}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <AskMedBot
                      label="Ask MedBot"
                      question={`Explain the denial on claim ${denial.claim.claimNumber} (${denial.groupCode && denial.reasonCode ? `${denial.groupCode}-${denial.reasonCode}` : denial.reasonCode ?? "no code"}), the appeal deadline, and next steps. Draft an appeal letter if one makes sense.`}
                    />
                    {overdue ? (
                      <StatusBadge tone="danger">Appeal overdue</StatusBadge>
                    ) : denial.appealDueAt && !denial.resolvedAt ? (
                      <StatusBadge tone="warning">Appeal by {formatDate(denial.appealDueAt, { utc: true })}</StatusBadge>
                    ) : null}
                    <StatusBadge tone={APPEAL_STATUS[denial.appealStatus].tone}>{APPEAL_STATUS[denial.appealStatus].label}</StatusBadge>
                    {can("denials.manage") && <Button size="sm" variant="secondary" onClick={() => setEditing(denial)}>Update</Button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {editing && (
        <UpdateDenialDialog
          denial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setReload((value) => value + 1);
          }}
        />
      )}
    </>
  );
}

function UpdateDenialDialog({ denial, onClose, onSaved }: { denial: Denial; onClose: () => void; onSaved: () => void }) {
  const [assignees, setAssignees] = useState<Array<{ id: string; firstName: string | null; lastName: string | null }> | null>(null);
  const [appealStatus, setAppealStatus] = useState<AppealStatus>(denial.appealStatus);
  const [assignedToId, setAssignedToId] = useState(denial.assignedTo?.id ?? "");
  const [appealDueOn, setAppealDueOn] = useState(denial.appealDueAt?.slice(0, 10) ?? "");
  const [notes, setNotes] = useState(denial.notes ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listDenialAssignees().then((list) => !cancelled && setAssignees(list)).catch(() => !cancelled && setAssignees([]));
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    setPending(true);
    setError("");
    try {
      await updateDenial(denial.id, { appealStatus, assignedToId, appealDueOn, notes });
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The denial could not be updated.");
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Denial on ${denial.claim.claimNumber}`}
      description={denial.payerReason}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={() => void save()}>Save</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-ink">
          Appeal status
          <select className={`${fieldControlClass} mt-1.5`} value={appealStatus} onChange={(event) => setAppealStatus(event.target.value as AppealStatus)}>
            {(Object.keys(APPEAL_STATUS) as AppealStatus[]).map((key) => <option key={key} value={key}>{APPEAL_STATUS[key].label}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold text-ink">
          Assigned to
          <select className={`${fieldControlClass} mt-1.5`} value={assignedToId} onChange={(event) => setAssignedToId(event.target.value)}>
            <option value="">Unassigned</option>
            {(assignees ?? []).map((person) => <option key={person.id} value={person.id}>{personName(person)}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold text-ink">
          Appeal due by
          <input type="date" className={`${fieldControlClass} mt-1.5`} value={appealDueOn} onChange={(event) => setAppealDueOn(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink sm:col-span-2">
          Notes
          <textarea rows={3} maxLength={2000} className={`${fieldControlClass} mt-1.5`} value={notes} onChange={(event) => setNotes(event.target.value)} />
        </label>
      </div>
      <p className="mt-3 text-xs text-ink-muted">
        Won, upheld and written off resolve the denial. If an appeal is paid, post the payment in Payments; that updates the claim.
      </p>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}
