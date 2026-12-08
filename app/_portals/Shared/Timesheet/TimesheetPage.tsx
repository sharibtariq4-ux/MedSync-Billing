// Shared by several portals › Timesheet · route /dashboard/timesheet
// Page: Clock in and out; recent shifts and hours.
"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import TextField from "@/app/components/ui/TextField";
import { formatDate, formatDateTime, formatMoney } from "@/app/lib/labels";
import { clockIn, clockOut, getMyTimesheet, type Shift } from "@/app/lib/practice-client";
import { getMyEarnings, localDate, type EarningsRow } from "@/app/lib/business-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/** Clock in and out; recent shifts and hours. */
export default function TimesheetPage() {
  const [data, setData] = useState<{ open: Shift | null; recent: Shift[] } | null>(null);
  const [breakMinutes, setBreakMinutes] = useState("0");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    getMyTimesheet()
      .then((result) => !cancelled && setData(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Your timesheet could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
      setReload((value) => value + 1);
    } catch (actError) {
      setError(actError instanceof Error ? actError.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  }

  const elapsed = data?.open ? Math.floor((now - new Date(data.open.clockIn).getTime()) / 60_000) : 0;
  const weekStart = new Date();
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  weekStart.setHours(0, 0, 0, 0);
  const weekHours = (data?.recent ?? []).filter((shift) => new Date(shift.clockIn) >= weekStart).reduce((total, shift) => total + (shift.hours ?? 0), 0);

  return (
    <>
      <PageHeader eyebrow="My work" title="Timesheet" description="Clock in when you start and out when you finish. Your manager can correct a shift if you forget." />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!data ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[380px_minmax(0,1fr)]">
          <Card title={data.open ? "You're clocked in" : "You're clocked out"}>
            <div className="space-y-3 text-sm">
              <p className="flex items-center gap-2 text-2xl font-bold text-ink">
                <Clock className="size-6 text-teal" aria-hidden="true" />
                {data.open ? `${Math.floor(elapsed / 60)}h ${elapsed % 60}m` : `${Math.round(weekHours * 10) / 10} h this week`}
              </p>
              {data.open ? (
                <>
                  <p className="text-ink-muted">Since {formatDateTime(data.open.clockIn)}</p>
                  <TextField label="Unpaid break (minutes)" type="number" min={0} max={600} value={breakMinutes} onChange={(event) => setBreakMinutes(event.target.value)} />
                  <TextField label="Note (optional)" value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} />
                  <Button fullWidth onClick={() => act(async () => { await clockOut(Number(breakMinutes) || 0, note.trim() || undefined); setNote(""); setBreakMinutes("0"); })} loading={busy}>Clock out</Button>
                </>
              ) : (
                <Button fullWidth onClick={() => act(clockIn)} loading={busy}>Clock in</Button>
              )}
            </div>
          </Card>
          <Card title="Recent shifts">
            {!data.recent.length ? <p className="text-sm text-ink-muted">No shifts yet.</p> : (
              <ul className="divide-y divide-line">
                {data.recent.map((shift) => (
                  <li key={shift.id} className="flex justify-between gap-3 py-2.5 text-sm">
                    <span className="text-ink">
                      {formatDate(shift.clockIn)} · {new Date(shift.clockIn).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}–{shift.clockOut ? new Date(shift.clockOut).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "now"}
                      {shift.breakMinutes ? ` · ${shift.breakMinutes} min break` : ""}{shift.editedById ? " · edited by manager" : ""}
                    </span>
                    <span className="font-semibold text-ink">{shift.hours === null ? "Open" : `${shift.hours} h`}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
      <div className="mt-6">
        <MyEarningsCard />
      </div>
    </>
  );
}

/** This month's commission for staff with a pay plan; hidden for everyone else. */
function MyEarningsCard() {
  const [month, setMonth] = useState(() => localDate().slice(0, 7));
  const [earnings, setEarnings] = useState<{ hasPlan: boolean; row: EarningsRow | null } | null>(null);

  useEffect(() => {
    const [year, monthIndex] = month.split("-").map(Number);
    if (!year || !monthIndex) return;
    const from = `${month}-01`;
    const to = localDate(new Date(year, monthIndex, 0));
    let cancelled = false;
    getMyEarnings(from, to)
      .then((result) => !cancelled && setEarnings(result))
      .catch(() => !cancelled && setEarnings(null));
    return () => {
      cancelled = true;
    };
  }, [month]);

  const row = earnings?.row;
  if (!earnings || (!earnings.hasPlan && !(row && Number(row.tips) > 0))) return null;
  return (
    <Card
      title="My earnings"
      description="Commission and tips worked out from this month's records. Final pay is confirmed by your manager."
      actions={<input type="month" aria-label="Month" className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink" value={month} onChange={(event) => setMonth(event.target.value)} />}
    >
      {row && (
        <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-5">
          <div><dt className="text-ink-muted">Signed visits</dt><dd className="text-lg font-semibold text-ink">{row.visits}</dd></div>
          <div><dt className="text-ink-muted">Services pay</dt><dd className="text-lg font-semibold text-ink">{formatMoney(Number(row.serviceCommission) + Number(row.visitPay))}</dd></div>
          <div><dt className="text-ink-muted">Sales pay</dt><dd className="text-lg font-semibold text-ink">{formatMoney(Number(row.productCommission) + Number(row.packageCommission))}</dd></div>
          <div><dt className="text-ink-muted">Tips</dt><dd className="text-lg font-semibold text-ink">{formatMoney(row.tips)}</dd></div>
          <div><dt className="text-ink-muted">Total</dt><dd className="text-lg font-bold text-ink">{formatMoney(row.total)}</dd></div>
        </dl>
      )}
    </Card>
  );
}
