// Biller portal › Denials · route /dashboard/billing/denials
// Page: Denials recorded from payer responses, with their appeal workflow.
"use client";

import Link from "next/link";
import AskMedBot from "@/app/components/ai/AskMedBot";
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
import { listDenialAssignees, listDenials, updateDenial, type AppealStatus, type Denial, type DenialCategory, type DenialList } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { APPEAL_STATUS, DENIAL_CATEGORY, formatDate, formatMoney, personName } from "@/app/lib/labels";
import { moneyUnit } from "@/app/lib/money";
import { todayIn } from "@/app/lib/zoned-time";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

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
        eyebrow="Claims & Denials"
        title="Rejections & Denials"
        description="Denials recorded from payer responses. Assign each one, track the appeal deadline and record the outcome."
        actions={<Link href="/dashboard/billing/denials/insights" className="text-sm font-semibold text-brand-blue hover:text-teal">Denial insights →</Link>}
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
                    <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                      <StatusBadge tone="pending">{denial.categoryLabel}</StatusBadge>
                      {denial.reasonLabel && <span>{denial.reasonLabel}</span>}
                      {denial.categorySource === "MANUAL" && <span>(category set by hand)</span>}
                    </p>
                    <p className="text-xs text-ink-muted">
                      <Link href={`/dashboard/billing/claims/${denial.claim.id}`} className="font-mono font-semibold text-brand-blue hover:text-teal">{denial.claim.claimNumber}</Link>
                      {" "}· {denial.claim.patient.firstName} {denial.claim.patient.lastName} · {denial.claim.payerName} · service {formatDate(denial.claim.serviceDate)}
                    </p>
                    <p className="text-xs text-ink-muted">
                      Denied {formatDate(denial.createdAt)}{denial.deniedAmount ? ` · ${formatMoney(denial.deniedAmount)}` : ""}
                      {denial.assignedTo ? ` · assigned to ${denial.assignedTo.name}` : " · unassigned"}
                    </p>
                    {denial.recoveredAmount && <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">Recovered {formatMoney(denial.recoveredAmount)} on appeal</p>}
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
        {data && state !== "open" && (
          <LoadOlder
            key={state}
            rows={data.denials}
            load={async (after) => (await listDenials(state, after)).denials}
            onLoaded={(denials) => setData({ ...data, denials })}
          />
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
  const [category, setCategory] = useState<DenialCategory | "">(denial.categorySource === "MANUAL" ? denial.category : "");
  const [recovered, setRecovered] = useState(denial.recoveredAmount ?? "");
  const recovering = appealStatus === "WON" || appealStatus === "PARTIALLY_WON";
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
      if (recovering && recovered !== "" && !/^\d+(\.\d{1,2})?$/.test(recovered)) {
        setError("Enter the recovered amount in dollars, e.g. 125.00.");
        setPending(false);
        return;
      }
      await updateDenial(denial.id, {
        appealStatus,
        assignedToId,
        appealDueOn,
        notes,
        category,
        ...(recovering && recovered !== "" ? { recoveredAmount: Number(recovered) } : {}),
      });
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
        <label className="block text-sm font-semibold text-ink">
          Category
          <select className={`${fieldControlClass} mt-1.5`} value={category} onChange={(event) => setCategory(event.target.value as DenialCategory | "")}>
            <option value="">From the reason code{denial.categorySource !== "MANUAL" ? ` (${denial.categoryLabel})` : ""}</option>
            {(Object.keys(DENIAL_CATEGORY) as DenialCategory[]).map((key) => <option key={key} value={key}>{DENIAL_CATEGORY[key]}</option>)}
          </select>
        </label>
        {recovering && (
          <label className="block text-sm font-semibold text-ink">
            Recovered on appeal ({moneyUnit()})
            <input inputMode="decimal" className={`${fieldControlClass} mt-1.5`} value={recovered} placeholder={denial.deniedAmount ?? "0.00"} onChange={(event) => setRecovered(event.target.value)} />
          </label>
        )}
        <label className="block text-sm font-semibold text-ink sm:col-span-2">
          Notes
          <textarea rows={3} maxLength={2000} className={`${fieldControlClass} mt-1.5`} value={notes} onChange={(event) => setNotes(event.target.value)} />
        </label>
      </div>
      <p className="mt-3 text-xs text-ink-muted">
        Won, partly won, upheld and written off resolve the denial. Recording the recovered amount here is for reporting; post the actual payment in Payments, which updates the claim.
      </p>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}
