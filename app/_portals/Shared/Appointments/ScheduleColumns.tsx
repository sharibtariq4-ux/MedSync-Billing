// Shared by several portals › Appointments
// Part of this tab: One day with a column per provider.
"use client";

import { useMemo, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import Toggle from "@/app/components/ui/Toggle";
import { updateAppointment, type Appointment } from "@/app/lib/api-client";
import { APPOINTMENT_STATUS, VISIT_TYPE_LABEL } from "@/app/lib/labels";
import { formatTime, zonedParts, zonedTimeToUtc } from "@/app/lib/zoned-time";

const SLOT_MINUTES = 15;
const PX_PER_MINUTE = 1.1;
const pad = (value: number) => String(value).padStart(2, "0");
const hhmm = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

export type Move = { appointment: Appointment; date: string; time: string; providerId: string; providerName: string };

/**
 * One day with a column per provider. Drag a visit to another time or provider to
 * reschedule it; every move is confirmed and checked by the server.
 */
export default function ScheduleColumns({
  date,
  timeZone,
  providers,
  appointments,
  colorOf,
  nameOf,
  canMove,
  onOpen,
  onMoved,
}: {
  date: string;
  timeZone: string;
  providers: Array<{ id: string; fullName: string }>;
  appointments: Appointment[];
  colorOf: (appointment: Appointment) => string;
  nameOf: (appointment: Appointment) => string;
  canMove: boolean;
  onOpen: (appointment: Appointment) => void;
  onMoved: (appointment: Appointment) => void;
}) {
  const [move, setMove] = useState<Move | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const placed = useMemo(
    () =>
      appointments.map((appointment) => {
        const start = zonedParts(new Date(appointment.startsAt), timeZone).minutes;
        const length = Math.max(10, (new Date(appointment.endsAt).getTime() - new Date(appointment.startsAt).getTime()) / 60_000);
        return { appointment, start, length };
      }),
    [appointments, timeZone],
  );
  const first = Math.min(7 * 60, ...placed.map((row) => Math.floor(row.start / 60) * 60));
  const last = Math.max(19 * 60, ...placed.map((row) => Math.ceil((row.start + row.length) / 60) * 60));
  const height = (last - first) * PX_PER_MINUTE;
  const hours = Array.from({ length: (last - first) / 60 }, (_, index) => first + index * 60);

  function drop(event: React.DragEvent<HTMLDivElement>, provider: { id: string; fullName: string }) {
    event.preventDefault();
    const id = event.dataTransfer.getData("text/appointment-id");
    const appointment = appointments.find((row) => row.id === id);
    setDragging(null);
    if (!appointment) return;
    const offset = Number(event.dataTransfer.getData("text/offset-minutes")) || 0;
    const rect = event.currentTarget.getBoundingClientRect();
    const raw = first + (event.clientY - rect.top) / PX_PER_MINUTE - offset;
    const minutes = Math.max(first, Math.min(last - SLOT_MINUTES, Math.round(raw / SLOT_MINUTES) * SLOT_MINUTES));
    const time = hhmm(minutes);
    if (time === hhmm(zonedParts(new Date(appointment.startsAt), timeZone).minutes) && provider.id === appointment.provider.id) return;
    setMove({ appointment, date, time, providerId: provider.id, providerName: provider.fullName });
  }

  if (!providers.length) return <p className="py-8 text-sm text-ink-muted">No providers to show.</p>;

  return (
    <>
      <div className="-mx-4 overflow-x-auto px-4">
        <div className="grid" style={{ gridTemplateColumns: `56px repeat(${providers.length}, minmax(180px, 1fr))`, minWidth: 56 + providers.length * 180 }}>
          <div />
          {providers.map((provider) => (
            <div key={provider.id} className="sticky top-0 border-b border-line px-2 pb-2 text-sm font-semibold text-ink">{provider.fullName}</div>
          ))}
          <div className="relative" style={{ height }}>
            {hours.map((minute) => (
              <span key={minute} className="absolute right-2 -translate-y-1/2 text-[11px] text-ink-muted" style={{ top: (minute - first) * PX_PER_MINUTE }}>
                {formatTime(zonedTimeToUtc(date, hhmm(minute), timeZone).toISOString(), timeZone)}
              </span>
            ))}
          </div>
          {providers.map((provider) => (
            <div
              key={provider.id}
              className={`relative border-l border-line ${dragging ? "bg-brand-blue/[0.03]" : ""}`}
              style={{ height }}
              onDragOver={(event) => {
                if (canMove && dragging) event.preventDefault();
              }}
              onDrop={(event) => drop(event, provider)}
            >
              {hours.map((minute) => (
                <div key={minute} className="absolute inset-x-0 border-t border-line/70" style={{ top: (minute - first) * PX_PER_MINUTE }} />
              ))}
              {placed
                .filter((row) => row.appointment.provider.id === provider.id)
                .map(({ appointment, start, length }) => {
                  const movable = canMove && appointment.canReschedule;
                  const muted = appointment.status === "CANCELLED" || appointment.status === "NO_SHOW";
                  return (
                    <button
                      key={appointment.id}
                      type="button"
                      draggable={movable}
                      onDragStart={(event) => {
                        event.dataTransfer.setData("text/appointment-id", appointment.id);
                        const rect = event.currentTarget.getBoundingClientRect();
                        event.dataTransfer.setData("text/offset-minutes", String(Math.round((event.clientY - rect.top) / PX_PER_MINUTE)));
                        event.dataTransfer.effectAllowed = "move";
                        setDragging(appointment.id);
                      }}
                      onDragEnd={() => setDragging(null)}
                      onClick={() => onOpen(appointment)}
                      title={`${nameOf(appointment)} · ${VISIT_TYPE_LABEL[appointment.visitType]} · ${APPOINTMENT_STATUS[appointment.status].label}${movable ? " · drag to move" : ""}`}
                      className={`absolute inset-x-1 overflow-hidden rounded-md border-l-4 bg-surface px-1.5 py-0.5 text-left text-[11px] leading-tight shadow-sm ring-1 ring-line transition hover:ring-brand-blue/50 ${movable ? "cursor-grab active:cursor-grabbing" : ""} ${muted ? "opacity-50" : ""} ${dragging === appointment.id ? "opacity-40" : ""}`}
                      style={{ top: (start - first) * PX_PER_MINUTE + 1, height: length * PX_PER_MINUTE - 2, borderLeftColor: colorOf(appointment) }}
                    >
                      <span className="block font-semibold text-ink">{formatTime(appointment.startsAt, timeZone)} {nameOf(appointment)}</span>
                      <span className="block truncate text-ink-muted">{VISIT_TYPE_LABEL[appointment.visitType]}</span>
                    </button>
                  );
                })}
            </div>
          ))}
        </div>
      </div>
      {canMove && <p className="mt-3 text-xs text-ink-muted">Drag a visit to another time or provider to reschedule it.</p>}
      {move && <MoveDialog move={move} timeZone={timeZone} nameOf={nameOf} onClose={() => setMove(null)} onMoved={(updated) => { setMove(null); onMoved(updated); }} />}
    </>
  );
}

/** Confirms a drag-and-drop reschedule; staff can choose to book outside working hours. */
export function MoveDialog({ move, timeZone, nameOf, onClose, onMoved }: { move: Move; timeZone: string; nameOf: (appointment: Appointment) => string; onClose: () => void; onMoved: (appointment: Appointment) => void }) {
  const [override, setOverride] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const startsAt = zonedTimeToUtc(move.date, move.time, timeZone);
  const length = new Date(move.appointment.endsAt).getTime() - new Date(move.appointment.startsAt).getTime();
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Move this visit?"
      description={`${nameOf(move.appointment)} to ${startsAt.toLocaleString("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} with ${move.providerName}. The patient is told about the new time and asked to confirm again.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            loading={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                onMoved(await updateAppointment(move.appointment.id, {
                  startsAt: startsAt.toISOString(),
                  endsAt: new Date(startsAt.getTime() + length).toISOString(),
                  ...(move.providerId !== move.appointment.provider.id ? { providerId: move.providerId } : {}),
                  overrideWorkingHours: override || undefined,
                }));
              } catch (moveError) {
                setError(moveError instanceof Error ? moveError.message : "The visit could not be moved.");
                setBusy(false);
              }
            }}
          >
            Move visit
          </Button>
        </>
      }
    >
      {error && <div className="mb-3"><Alert tone="error">{error}</Alert></div>}
      <Toggle checked={override} onChange={setOverride} label="Allow outside working hours" description="Recorded in the audit log." />
    </Dialog>
  );
}
