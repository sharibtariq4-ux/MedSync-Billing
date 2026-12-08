// Shared by several portals › Staff Schedule · route /dashboard/staff-schedule
// Page: Staff rota by week, time-off requests, and (for managers) shift planning and approvals.
"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge, { type StatusTone } from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { formatDate } from "@/app/lib/labels";
import {
  addShift,
  cancelTimeOff,
  decideTimeOff,
  getRota,
  listMyTimeOff,
  listPendingTimeOff,
  removeShift,
  requestTimeOff,
  type Rota,
  type StaffShift,
  type TimeOff,
} from "@/app/lib/practice-client";
import { ROLE_LABELS, type ApiRole } from "@/app/lib/roles";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const KIND_LABEL: Record<string, string> = { VACATION: "Vacation", SICK: "Sick leave", TRAINING: "Training", OTHER: "Other" };
const STATUS_TONE: Record<TimeOff["status"], StatusTone> = { PENDING: "pending", APPROVED: "success", DENIED: "danger", CANCELLED: "neutral" };

/** Local calendar date as YYYY-MM-DD. */
const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function mondayOf(date: Date) {
  const monday = new Date(date);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  monday.setHours(0, 0, 0, 0);
  return monday;
}

/** Staff rota by week, time-off requests, and (for managers) shift planning and approvals. */
export default function StaffSchedulePage() {
  const [weekStart, setWeekStart] = useState(() => mondayOf(new Date()));
  const [rota, setRota] = useState<Rota | null>(null);
  const [mine, setMine] = useState<TimeOff[]>([]);
  const [pending, setPending] = useState<Awaited<ReturnType<typeof listPendingTimeOff>>>([]);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [planning, setPlanning] = useState<{ userId: string; date: string } | null>(null);
  const [requesting, setRequesting] = useState(false);

  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(weekStart);
    day.setDate(day.getDate() + index);
    return day;
  });

  useEffect(() => {
    let cancelled = false;
    const end = new Date(weekStart);
    end.setDate(end.getDate() + 6);
    getRota(dayKey(weekStart), dayKey(end))
      .then((result) => {
        if (cancelled) return;
        setRota(result);
        if (result.canManage) listPendingTimeOff().then((rows) => !cancelled && setPending(rows)).catch(() => undefined);
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The rota could not be loaded."));
    listMyTimeOff().then((rows) => !cancelled && setMine(rows)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [weekStart, reload]);

  async function act(work: () => Promise<unknown>) {
    setError("");
    try {
      await work();
      setReload((value) => value + 1);
    } catch (actError) {
      setError(actError instanceof Error ? actError.message : "That didn't work.");
    }
  }

  const shiftsFor = (userId: string, day: Date) => (rota?.shifts ?? []).filter((shift) => shift.userId === userId && dayKey(new Date(shift.startsAt)) === dayKey(day));
  const offOn = (userId: string, day: Date) => {
    const key = dayKey(day);
    return (rota?.timeOff ?? []).find((leave) => leave.userId === userId && leave.startDate.slice(0, 10) <= key && leave.endDate.slice(0, 10) >= key);
  };
  const moveWeek = (weeks: number) => {
    const next = new Date(weekStart);
    next.setDate(next.getDate() + weeks * 7);
    setRota(null);
    setWeekStart(next);
  };

  return (
    <>
      <PageHeader
        eyebrow="Team"
        title="Staff schedule"
        description="Who is working when, and who is away. Approved time off blocks new bookings for that clinician."
        actions={<Button variant="secondary" onClick={() => setRequesting(true)}>Request time off</Button>}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}

      {rota?.canManage && pending.length > 0 && (
        <Card title="Time-off requests to review" className="mb-6">
          <ul className="divide-y divide-line text-sm">
            {pending.map((request) => (
              <li key={request.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <span className="text-ink">
                  <span className="font-semibold">{request.person?.name ?? "Staff member"}</span> · {KIND_LABEL[request.kind] ?? request.kind} · {formatDate(request.startDate, { utc: true })}
                  {request.endDate !== request.startDate ? ` – ${formatDate(request.endDate, { utc: true })}` : ""}
                  {request.reason ? <span className="text-ink-muted"> · {request.reason}</span> : null}
                  {request.bookedVisits > 0 && <span className="ml-2 font-medium text-amber-700 dark:text-amber-300">{request.bookedVisits} booked visit{request.bookedVisits === 1 ? "" : "s"} in this period</span>}
                </span>
                <span className="flex gap-2">
                  <Button size="sm" onClick={() => void act(() => decideTimeOff(request.id, "APPROVED"))}>Approve</Button>
                  <Button size="sm" variant="secondary" onClick={() => void act(() => decideTimeOff(request.id, "DENIED"))}>Deny</Button>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card
        title={`Week of ${weekStart.toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" })}`}
        description={rota?.canManage ? "Click + in a cell to plan a shift." : undefined}
        actions={
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" aria-label="Previous week" onClick={() => moveWeek(-1)}><ChevronLeft className="size-4" aria-hidden="true" /></Button>
            <Button size="sm" variant="secondary" onClick={() => { setRota(null); setWeekStart(mondayOf(new Date())); }}>This week</Button>
            <Button size="sm" variant="secondary" aria-label="Next week" onClick={() => moveWeek(1)}><ChevronRight className="size-4" aria-hidden="true" /></Button>
          </div>
        }
      >
        {!rota ? (
          <div className="flex justify-center py-12 text-brand-blue"><Spinner label="Loading" /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-sm">
              <thead>
                <tr>
                  <th scope="col" className="w-44 border-b border-line py-2 pr-3 text-left font-semibold text-ink-muted">Staff</th>
                  {days.map((day) => (
                    <th key={day.toISOString()} scope="col" className={`border-b border-line px-1.5 py-2 text-left font-semibold ${dayKey(day) === dayKey(new Date()) ? "text-brand-blue" : "text-ink-muted"}`}>
                      {day.toLocaleDateString([], { weekday: "short", day: "numeric" })}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rota.staff.map((person) => (
                  <tr key={person.id} className="align-top">
                    <th scope="row" className="border-b border-line py-2 pr-3 text-left font-normal">
                      <span className="block font-semibold text-ink">{person.name}</span>
                      <span className="text-xs text-ink-muted">{ROLE_LABELS[person.role as ApiRole] ?? person.role}</span>
                    </th>
                    {days.map((day) => {
                      const leave = offOn(person.id, day);
                      return (
                        <td key={day.toISOString()} className="border-b border-line px-1.5 py-2">
                          <div className="space-y-1">
                            {leave && <div className="rounded-md bg-amber-100 px-2 py-1 text-xs font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">Away · {KIND_LABEL[leave.kind] ?? leave.kind}</div>}
                            {shiftsFor(person.id, day).map((shift) => (
                              <ShiftChip key={shift.id} shift={shift} canManage={rota.canManage} onRemove={() => void act(() => removeShift(shift.id))} />
                            ))}
                            {rota.canManage && (
                              <button
                                type="button"
                                aria-label={`Plan a shift for ${person.name} on ${day.toDateString()}`}
                                className="flex w-full items-center justify-center rounded-md border border-dashed border-line py-0.5 text-ink-muted hover:border-brand-blue/50 hover:text-brand-blue"
                                onClick={() => setPlanning({ userId: person.id, date: dayKey(day) })}
                              >
                                <Plus className="size-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="My time off" className="mt-6">
        {!mine.length ? <p className="text-sm text-ink-muted">You haven&apos;t requested any time off.</p> : (
          <ul className="divide-y divide-line text-sm">
            {mine.map((leave) => (
              <li key={leave.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <span className="text-ink">
                  {KIND_LABEL[leave.kind] ?? leave.kind} · {formatDate(leave.startDate, { utc: true })}
                  {leave.endDate !== leave.startDate ? ` – ${formatDate(leave.endDate, { utc: true })}` : ""}
                  {leave.reason ? <span className="text-ink-muted"> · {leave.reason}</span> : null}
                </span>
                <span className="flex items-center gap-2">
                  <StatusBadge tone={STATUS_TONE[leave.status]}>{leave.status.charAt(0) + leave.status.slice(1).toLowerCase()}</StatusBadge>
                  {(leave.status === "PENDING" || leave.status === "APPROVED") && leave.endDate.slice(0, 10) >= dayKey(new Date()) && (
                    <Button size="sm" variant="ghost" onClick={() => void act(() => cancelTimeOff(leave.id))}>Withdraw</Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {planning && rota && (
        <PlanShiftDialog
          person={rota.staff.find((person) => person.id === planning.userId)?.name ?? "Staff member"}
          userId={planning.userId}
          date={planning.date}
          onClose={() => setPlanning(null)}
          onSaved={() => {
            setPlanning(null);
            setReload((value) => value + 1);
          }}
        />
      )}
      {requesting && (
        <RequestTimeOffDialog
          onClose={() => setRequesting(false)}
          onSaved={() => {
            setRequesting(false);
            setReload((value) => value + 1);
          }}
        />
      )}
    </>
  );
}

function ShiftChip({ shift, canManage, onRemove }: { shift: StaffShift; canManage: boolean; onRemove: () => void }) {
  return (
    <div className="group flex items-start justify-between gap-1 rounded-md bg-teal/10 px-2 py-1 text-xs text-ink" title={shift.note ?? undefined}>
      <span>
        <span className="font-semibold">{timeOf(shift.startsAt)}–{timeOf(shift.endsAt)}</span>
        {shift.note && <span className="block text-ink-muted">{shift.note}</span>}
      </span>
      {canManage && (
        <button type="button" aria-label="Remove shift" className="text-ink-muted hover:text-red-600" onClick={onRemove}>
          <Trash2 className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function PlanShiftDialog({ person, userId, date, onClose, onSaved }: { person: string; userId: string; date: string; onClose: () => void; onSaved: () => void }) {
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("17:00");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Shift for ${person}`}
      description={formatDate(`${date}T12:00:00`)}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            loading={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const startsAt = new Date(`${date}T${start}`);
                let endsAt = new Date(`${date}T${end}`);
                if (endsAt <= startsAt) endsAt = new Date(endsAt.getTime() + 86_400_000); // overnight shift
                await addShift({ userId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), note: note.trim() || undefined });
                onSaved();
              } catch (saveError) {
                setError(saveError instanceof Error ? saveError.message : "The shift could not be saved.");
                setBusy(false);
              }
            }}
          >
            Save shift
          </Button>
        </>
      }
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Starts" type="time" value={start} onChange={(event) => setStart(event.target.value)} />
        <TextField label="Ends" type="time" value={end} onChange={(event) => setEnd(event.target.value)} />
        <div className="sm:col-span-2"><TextField label="Note (optional)" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Front desk, Main St clinic" /></div>
      </div>
    </Dialog>
  );
}

function RequestTimeOffDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const today = dayKey(new Date());
  const [form, setForm] = useState({ startDate: today, endDate: today, kind: "VACATION", reason: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      onClose={onClose}
      title="Request time off"
      description="Your manager is notified and can approve or deny it."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            loading={busy}
            disabled={!form.startDate || !form.endDate}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await requestTimeOff({ startDate: form.startDate, endDate: form.endDate, kind: form.kind, reason: form.reason.trim() || undefined });
                onSaved();
              } catch (saveError) {
                setError(saveError instanceof Error ? saveError.message : "The request could not be sent.");
                setBusy(false);
              }
            }}
          >
            Send request
          </Button>
        </>
      }
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="First day" type="date" min={today} value={form.startDate} onChange={(event) => setForm({ ...form, startDate: event.target.value, endDate: form.endDate < event.target.value ? event.target.value : form.endDate })} />
        <TextField label="Last day" type="date" min={form.startDate} value={form.endDate} onChange={(event) => setForm({ ...form, endDate: event.target.value })} />
        <label className="block text-sm font-semibold text-ink">
          Type
          <select className={`${fieldControlClass} mt-1.5`} value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>
            {Object.entries(KIND_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <TextField label="Reason (optional)" value={form.reason} maxLength={300} onChange={(event) => setForm({ ...form, reason: event.target.value })} />
      </div>
    </Dialog>
  );
}
