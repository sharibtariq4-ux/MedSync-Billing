// Admin portal › Timesheets · route /dashboard/admin/timesheets
// Page: Everyone's hours for a period, with corrections for missed clock-outs.
"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField from "@/app/components/ui/TextField";
import { downloadCsv } from "@/app/lib/csv";
import { formatDate } from "@/app/lib/labels";
import { editShift, getTimesheetReport, type Shift, type TimesheetReport } from "@/app/lib/practice-client";
import AdminSectionPage from "@/app/_portals/Admin/components/AdminSectionPage";

const iso = (date: Date) => date.toISOString().slice(0, 10);
const local = (value: string | null) => {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/** Everyone's hours for a period, with corrections for missed clock-outs. */
export default function TimesheetsAdminPage() {
  const [from, setFrom] = useState(() => iso(new Date(Date.now() - 13 * 86_400_000)));
  const [to, setTo] = useState(() => iso(new Date()));
  const [report, setReport] = useState<TimesheetReport | null>(null);
  const [editing, setEditing] = useState<Shift | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getTimesheetReport(from, to)
      .then((result) => !cancelled && setReport(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Timesheets could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [from, to, reload]);

  function exportCsv() {
    if (!report) return;
    downloadCsv(`timesheets-${from}-to-${to}.csv`, [
      ["Staff", "Role", "Clock in", "Clock out", "Break (min)", "Hours", "Note"],
      ...report.people.flatMap((person) => person.shifts.map((shift) => [person.user.name, person.user.role, shift.clockIn, shift.clockOut ?? "", shift.breakMinutes, shift.hours ?? "", shift.note ?? ""])),
    ]);
  }

  return (
    <AdminSectionPage title="Timesheets" description="Hours worked by each staff member. Edit a shift to fix a missed clock-out; edits are marked and audited.">
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <TextField label="From" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        <TextField label="To" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        <Button variant="secondary" onClick={exportCsv} disabled={!report} icon={<Download className="size-4" aria-hidden="true" />}>CSV for payroll</Button>
      </div>
      {!report ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>
      ) : !report.people.length ? (
        <Card><p className="text-sm text-ink-muted">No shifts in this period.</p></Card>
      ) : (
        <div className="space-y-4">
          {report.people.map((person) => (
            <Card key={person.user.id} title={person.user.name || "Staff member"} description={person.user.role.replace(/_/g, " ").toLowerCase()} actions={<span className="text-lg font-bold text-ink">{person.totalHours} h</span>}>
              <ul className="divide-y divide-line">
                {person.shifts.map((shift) => (
                  <li key={shift.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span className="text-ink">
                      {formatDate(shift.clockIn)} · {new Date(shift.clockIn).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}–{shift.clockOut ? new Date(shift.clockOut).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "…"}
                      {shift.breakMinutes ? ` · ${shift.breakMinutes} min break` : ""}{shift.note ? ` · ${shift.note}` : ""}
                    </span>
                    <span className="flex items-center gap-2">
                      {!shift.clockOut && <StatusBadge tone="warning">Still clocked in</StatusBadge>}
                      {shift.editedById && <StatusBadge tone="neutral">Edited</StatusBadge>}
                      <span className="font-semibold text-ink">{shift.hours === null ? "—" : `${shift.hours} h`}</span>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(shift)}>Edit</Button>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
      {editing && <EditDialog shift={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setReload((value) => value + 1); }} />}
    </AdminSectionPage>
  );
}

function EditDialog({ shift, onClose, onSaved }: { shift: Shift; onClose: () => void; onSaved: () => void }) {
  const [clockIn, setClockIn] = useState(local(shift.clockIn));
  const [clockOutAt, setClockOutAt] = useState(local(shift.clockOut));
  const [breakMinutes, setBreakMinutes] = useState(String(shift.breakMinutes));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setSaving(true);
    setError("");
    try {
      await editShift(shift.id, { clockIn: new Date(clockIn).toISOString(), clockOut: clockOutAt ? new Date(clockOutAt).toISOString() : null, breakMinutes: Number(breakMinutes) || 0 });
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The shift could not be saved.");
      setSaving(false);
    }
  }
  return (
    <Dialog open title="Edit shift" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving}>Save</Button></>}>
      <div className="space-y-3">
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Clock in" type="datetime-local" value={clockIn} onChange={(event) => setClockIn(event.target.value)} />
        <TextField label="Clock out" type="datetime-local" value={clockOutAt} onChange={(event) => setClockOutAt(event.target.value)} />
        <TextField label="Unpaid break (minutes)" type="number" min={0} max={600} value={breakMinutes} onChange={(event) => setBreakMinutes(event.target.value)} />
      </div>
    </Dialog>
  );
}
