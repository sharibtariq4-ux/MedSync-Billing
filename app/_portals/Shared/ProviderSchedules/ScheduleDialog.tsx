// Shared by several portals › Provider Schedules
// Part of this tab: The dialog to edit a provider's weekly working hours and availability tags.
"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import { fieldControlClass, inlineFieldClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import {
  updateProviderSchedule,
  type DateOverride,
  type Provider,
  type TimeWindow,
  type VisitType,
  type Weekday,
  type WeeklySchedule,
} from "@/app/lib/api-client";
import { formatCalendarDate } from "@/app/lib/zoned-time";
import { VISIT_TYPE_LABEL } from "@/app/lib/labels";

export const WEEK: Weekday[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const DEFAULT_WINDOW: TimeWindow = { start: "09:00", end: "17:00" };

const capitalize = (day: string) => day[0].toUpperCase() + day.slice(1);

export default function ScheduleDialog({
  provider,
  timeZone,
  today,
  onClose,
  onSaved,
}: {
  provider: Provider;
  timeZone: string;
  today: string;
  onClose: () => void;
  onSaved: (provider: Provider) => void;
}) {
  const [weekly, setWeekly] = useState<WeeklySchedule>(provider.weeklySchedule);
  const [overrides, setOverrides] = useState<Record<string, DateOverride>>(
    Object.fromEntries(Object.entries(provider.dateOverrides).filter(([date]) => date >= today)),
  );
  const [newDate, setNewDate] = useState("");
  const [newClosed, setNewClosed] = useState(true);
  const [newWindow, setNewWindow] = useState<TimeWindow>({ start: "09:00", end: "13:00" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function setDay(day: Weekday, windows: TimeWindow[]) {
    setWeekly((current) => ({ ...current, [day]: windows }));
  }

  function addOverride() {
    if (!newDate) return setError("Choose a date for the exception.");
    if (!newClosed && newWindow.end <= newWindow.start) return setError("The exception's end time must be after its start time.");
    setError("");
    setOverrides((current) => ({
      ...current,
      [newDate]: newClosed ? { unavailable: true } : { unavailable: false, slots: [newWindow] },
    }));
    setNewDate("");
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      onSaved(await updateProviderSchedule(provider.id, { weeklySchedule: weekly, dateOverrides: overrides }));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The schedule could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      title={`Working hours · ${provider.fullName}`}
      description={`Times are in ${timeZone.replaceAll("_", " ")}. Bookable slots are ${provider.defaultVisitMinutes} minutes unless a visit type has its own length. Use "only" to keep a time range for one kind of visit, e.g. new patients on Monday mornings. Existing appointments are not moved.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void save()} loading={saving} loadingLabel="Saving…">Save schedule</Button>
        </>
      }
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink">Weekly hours</h3>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setWeekly((current) => ({ ...current, ...Object.fromEntries(WEEK.slice(1, 5).map((day) => [day, current.monday])) }))}
        >
          Copy Monday to Tue–Fri
        </Button>
      </div>
      <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
        {WEEK.map((day) => {
          const windows = weekly[day];
          const working = windows.length > 0;
          return (
            <li key={day} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start">
              <div className="w-36 shrink-0 pt-1">
                <Toggle label={capitalize(day)} checked={working} onChange={(on) => setDay(day, on ? [DEFAULT_WINDOW] : [])} />
              </div>
              <div className="flex-1 space-y-2">
                {!working && <p className="pt-1.5 text-sm text-ink-muted">Not working</p>}
                {windows.map((window, index) => (
                  <div key={index} className="flex flex-wrap items-center gap-2">
                    <input aria-label={`${capitalize(day)} start ${index + 1}`} type="time" step={300} className={`${inlineFieldClass} w-32 py-2`} value={window.start}
                      onChange={(event) => setDay(day, windows.map((item, i) => (i === index ? { ...item, start: event.target.value } : item)))} />
                    <span className="text-sm text-ink-muted">to</span>
                    <input aria-label={`${capitalize(day)} end ${index + 1}`} type="time" step={300} className={`${inlineFieldClass} w-32 py-2`} value={window.end}
                      onChange={(event) => setDay(day, windows.map((item, i) => (i === index ? { ...item, end: event.target.value } : item)))} />
                    <select
                      aria-label={`${capitalize(day)} range ${index + 1}: which visits`}
                      title="Availability tag: keep this time for one kind of visit"
                      className={`${inlineFieldClass} w-auto py-2`}
                      value={window.visitTypes?.length === 1 ? window.visitTypes[0] : ""}
                      onChange={(event) =>
                        setDay(day, windows.map((item, i) => (i === index ? { start: item.start, end: item.end, ...(event.target.value ? { visitTypes: [event.target.value as VisitType] } : {}) } : item)))
                      }
                    >
                      <option value="">Any visit</option>
                      {(Object.keys(VISIT_TYPE_LABEL) as VisitType[]).map((type) => <option key={type} value={type}>{VISIT_TYPE_LABEL[type]} only</option>)}
                    </select>
                    {windows.length > 1 && (
                      <button type="button" aria-label="Remove time range" className="rounded-lg p-2 text-ink-muted hover:bg-surface-muted hover:text-red-600" onClick={() => setDay(day, windows.filter((_, i) => i !== index))}>
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
                {working && windows.length < 4 && (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-brand-blue hover:text-teal"
                    onClick={() => setDay(day, [...windows, { start: windows[windows.length - 1].end, end: "17:00" }])}
                  >
                    <Plus className="size-3.5" aria-hidden="true" /> Add a break / second range
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <h3 className="mt-6 text-sm font-semibold text-ink">Date exceptions</h3>
      <p className="mt-1 text-xs text-ink-muted">Days off or special hours. An exception replaces the weekly hours for that date.</p>
      <ul className="mt-3 space-y-2">
        {Object.entries(overrides).sort(([a], [b]) => a.localeCompare(b)).map(([date, override]) => (
          <li key={date} className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-2.5 text-sm">
            <span className="font-medium text-ink">{formatCalendarDate(date, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</span>
            <span className="text-ink-muted">{override.unavailable ? "Closed" : override.slots.map((slot) => `${slot.start}–${slot.end}`).join(", ")}</span>
            <button type="button" aria-label={`Remove exception on ${date}`} className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted hover:text-red-600"
              onClick={() => setOverrides((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== date)))}>
              <Trash2 className="size-4" aria-hidden="true" />
            </button>
          </li>
        ))}
        {!Object.keys(overrides).length && <li className="text-sm text-ink-muted">No upcoming exceptions.</li>}
      </ul>
      <div className="mt-3 flex flex-wrap items-end gap-3 rounded-xl border border-dashed border-line p-3">
        <div>
          <label htmlFor="exception-date" className="mb-1 block text-xs font-semibold text-ink">Date</label>
          <input id="exception-date" type="date" min={today} className={`${fieldControlClass} py-2`} value={newDate} onChange={(event) => setNewDate(event.target.value)} />
        </div>
        <Toggle label="Closed all day" checked={newClosed} onChange={setNewClosed} />
        {!newClosed && (
          <div className="flex items-center gap-2">
            <input aria-label="Exception start" type="time" step={300} className={`${inlineFieldClass} w-28 py-2`} value={newWindow.start} onChange={(event) => setNewWindow({ ...newWindow, start: event.target.value })} />
            <span className="text-sm text-ink-muted">to</span>
            <input aria-label="Exception end" type="time" step={300} className={`${inlineFieldClass} w-28 py-2`} value={newWindow.end} onChange={(event) => setNewWindow({ ...newWindow, end: event.target.value })} />
          </div>
        )}
        <Button size="sm" variant="secondary" onClick={addOverride}>Add exception</Button>
      </div>

      {error && <div className="mt-4"><Alert tone="error">{error}</Alert></div>}
    </Dialog>
  );
}
