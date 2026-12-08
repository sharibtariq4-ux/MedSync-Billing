// Admin portal › Time Off Requests · route /dashboard/admin/time-off
// Page: Every staff time-off request in the hospital: approve or reject the pending ones, with a note.
"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge, { type StatusTone } from "@/app/components/ui/StatusBadge";
import { decideTimeOffWithNote, listAllTimeOff, type TimeOffRow } from "@/app/lib/frontdesk-client";
import { formatDate, formatDateTime } from "@/app/lib/labels";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const STATUS: Record<TimeOffRow["status"], { label: string; tone: StatusTone }> = {
  PENDING: { label: "Pending", tone: "pending" },
  APPROVED: { label: "Approved", tone: "success" },
  DENIED: { label: "Rejected", tone: "danger" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};
const message = (error: unknown) => (error instanceof Error ? error.message : "That didn't work. Please try again.");
const kindLabel = (kind: string) => kind.charAt(0) + kind.slice(1).toLowerCase().replace(/_/g, " ");

/** Every staff time-off request in the hospital: approve or reject the pending ones, with a note. */
export default function TimeOffRequestsPage() {
  const [tab, setTab] = useState<"pending" | "history">("pending");
  const [rows, setRows] = useState<TimeOffRow[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deciding, setDeciding] = useState<{ row: TimeOffRow; status: "APPROVED" | "DENIED" } | null>(null);

  const load = useCallback(async () => {
    try {
      const all = await listAllTimeOff(tab === "pending" ? "PENDING" : undefined);
      setRows(tab === "pending" ? all : all.filter((row) => row.status !== "PENDING"));
    } catch (loadError) {
      setError(message(loadError));
    }
  }, [tab]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  return (
    <>
      <PageHeader eyebrow="Administration" title="Time-off Requests" description="Staff ask for time off from their Staff Schedule page. Approve or reject it here; they're told straight away, with your note." />
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      {notice && <div className="mb-4"><Alert tone="success">{notice}</Alert></div>}
      <Card
        title={tab === "pending" ? "Waiting for a decision" : "Earlier requests"}
        actions={<SegmentedTabs label="Requests" value={tab} onChange={(value) => { setRows(null); setTab(value); }} options={[{ key: "pending", label: "Pending" }, { key: "history", label: "Previous" }]} />}
      >
        {!rows ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div>
        ) : !rows.length ? (
          <p className="py-6 text-center text-sm text-ink-muted">{tab === "pending" ? "No requests are waiting." : "No earlier requests."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-left text-sm" data-time-off-table>
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                  <th className="py-2 pr-3">Employee</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Dates</th>
                  <th className="py-2 pr-3">Type and reason</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">{tab === "pending" ? "Decision" : "Decided"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => (
                  <tr key={row.id} data-time-off={row.id}>
                    <td className="py-3 pr-3">
                      <p className="font-semibold text-ink">{row.person?.name ?? "Former staff member"}</p>
                      {row.person?.memberCode && <p className="font-mono text-xs text-ink-muted">{row.person.memberCode}</p>}
                    </td>
                    <td className="py-3 pr-3 text-ink">{row.person?.roleLabel ?? "—"}</td>
                    <td className="py-3 pr-3 text-ink">
                      {formatDate(row.startDate, { utc: true })}{row.endDate !== row.startDate ? ` – ${formatDate(row.endDate, { utc: true })}` : ""}
                      <p className="text-xs text-ink-muted">{row.days} day{row.days === 1 ? "" : "s"} · asked {formatDate(row.createdAt)}</p>
                    </td>
                    <td className="py-3 pr-3">
                      <p className="text-ink">{kindLabel(row.kind)}</p>
                      <p className="text-xs text-ink-muted">{row.reason || "No reason given"}</p>
                    </td>
                    <td className="py-3 pr-3"><StatusBadge tone={STATUS[row.status].tone}>{STATUS[row.status].label}</StatusBadge></td>
                    <td className="py-3 text-right">
                      {row.status === "PENDING" ? (
                        <div className="flex justify-end gap-2">
                          <Button size="sm" icon={<Check className="size-4" aria-hidden="true" />} onClick={() => setDeciding({ row, status: "APPROVED" })}>Approve</Button>
                          <Button size="sm" variant="secondary" icon={<X className="size-4" aria-hidden="true" />} onClick={() => setDeciding({ row, status: "DENIED" })}>Reject</Button>
                        </div>
                      ) : (
                        <div className="text-xs text-ink-muted">
                          {row.decidedAt ? formatDateTime(row.decidedAt) : "—"}
                          {row.decidedBy && <p>by {row.decidedBy}</p>}
                          {row.decisionNote && <p className="mt-1 text-ink">“{row.decisionNote}”</p>}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {deciding && (
        <DecideDialog
          row={deciding.row}
          status={deciding.status}
          onClose={() => setDeciding(null)}
          onDone={(text) => {
            setDeciding(null);
            setNotice(text);
            void load();
          }}
        />
      )}
    </>
  );
}

function DecideDialog({ row, status, onClose, onDone }: { row: TimeOffRow; status: "APPROVED" | "DENIED"; onClose: () => void; onDone: (notice: string) => void }) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const approve = status === "APPROVED";

  async function save() {
    setSaving(true);
    setError("");
    try {
      await decideTimeOffWithNote(row.id, status, note);
      onDone(`${approve ? "Approved" : "Rejected"}. ${row.person?.name ?? "The employee"} was notified.`);
    } catch (saveError) {
      setError(message(saveError));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title={`${approve ? "Approve" : "Reject"} time off for ${row.person?.name ?? "this employee"}?`}
      description={`${formatDate(row.startDate, { utc: true })}${row.endDate !== row.startDate ? ` – ${formatDate(row.endDate, { utc: true })}` : ""} (${row.days} day${row.days === 1 ? "" : "s"})`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Back</Button>
          <Button variant={approve ? "primary" : "danger"} loading={saving} onClick={() => void save()}>{approve ? "Approve" : "Reject"}</Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        {error && <Alert tone="error">{error}</Alert>}
        <label className="block">
          <span className="mb-1 block font-semibold text-ink">Note to the employee (optional)</span>
          <textarea
            className="min-h-24 w-full rounded-xl border border-line bg-surface p-3 text-sm text-ink"
            maxLength={500}
            value={note}
            placeholder={approve ? "Enjoy your time off." : "We're short-staffed that week. Could you pick other dates?"}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
      </div>
    </Dialog>
  );
}
