// Shared by several portals › Appointments
// Part of this tab: The staff calendar: day and week schedule, booking and drag-to-reschedule.
"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarPlus, ChevronLeft, ChevronRight, EyeOff } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { inlineFieldClass } from "@/app/components/ui/TextField";
import {
  listAppointments,
  listPatientsFromApi,
  listProviders,
  type Appointment,
  type AppointmentStatus,
} from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { APPOINTMENT_STATUS, VISIT_TYPE_LABEL } from "@/app/lib/labels";
import {
  addDays,
  daysInMonth,
  formatCalendarDate,
  formatTime,
  startOfMonth,
  startOfWeek,
  todayIn,
  zonedDayRange,
  zonedParts,
} from "@/app/lib/zoned-time";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import { AppointmentDetailsDialog, StatusActions } from "@/app/_portals/Shared/Appointments/AppointmentDetails";
import BookingDialog, { type PatientOption, type ProviderOption } from "@/app/_portals/Shared/Appointments/BookingDialog";
import ScheduleColumns, { MoveDialog, type Move } from "@/app/_portals/Shared/Appointments/ScheduleColumns";
import { getSchedulingSettings, type StaffSchedulingSettings } from "@/app/lib/scheduling-client";
import { listResources, type Location } from "@/app/lib/practice-client";
import type { VisitType } from "@/app/lib/api-client";

const PROVIDER_COLORS = ["#2563eb", "#0d9488", "#9333ea", "#ea580c", "#db2777", "#16a34a", "#0891b2", "#ca8a04"];
const PRIVACY_KEY = "medsync-calendar-privacy";

function readPrivacy() {
  try {
    return window.localStorage.getItem(PRIVACY_KEY) === "1";
  } catch {
    return false;
  }
}

type View = "day" | "columns" | "week" | "month";
type StatusFilter = "active" | "all" | AppointmentStatus;

const ACTIVE: AppointmentStatus[] = ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"];

function rangeFor(view: View, anchor: string): { start: string; days: number } {
  if (view === "day" || view === "columns") return { start: anchor, days: 1 };
  if (view === "week") return { start: startOfWeek(anchor), days: 7 };
  return { start: startOfMonth(anchor), days: daysInMonth(anchor) };
}

export default function StaffSchedule() {
  const { user, can } = useAuth();
  const timeZone = user.organization.timezone;
  const isDoctor = user.role === "DOCTOR";
  const canBook = can("appointments.write") && (!isDoctor || Boolean(user.provider));
  const today = todayIn(timeZone);

  const [view, setView] = useState<View>("day");
  const [anchor, setAnchor] = useState(today);
  const [providerFilter, setProviderFilter] = useState<string>(isDoctor ? user.provider?.id ?? "" : "");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [search, setSearch] = useState("");
  const [appointments, setAppointments] = useState<Appointment[] | null>(null);
  const [error, setError] = useState("");
  const [providers, setProviders] = useState<ProviderOption[]>([]);
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [selected, setSelected] = useState<Appointment | null>(null);
  const [booking, setBooking] = useState<{ reschedule?: Appointment; date?: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [locationFilter, setLocationFilter] = useState("");
  const [visitFilter, setVisitFilter] = useState<"" | VisitType>("");
  const [colorBy, setColorBy] = useState<"type" | "provider">("type");
  const [privacy, setPrivacy] = useState(false);
  const [rules, setRules] = useState<StaffSchedulingSettings["rules"] | null>(null);
  const [locations, setLocations] = useState<Location[]>([]);
  const [weekMove, setWeekMove] = useState<Move | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => !cancelled && setPrivacy(readPrivacy()), 0);
    getSchedulingSettings().then((result) => !cancelled && setRules(result.rules)).catch(() => undefined);
    listResources().then((result) => !cancelled && setLocations(result.locations.filter((location) => location.active))).catch(() => undefined);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  function togglePrivacy() {
    setPrivacy((current) => {
      try {
        window.localStorage.setItem(PRIVACY_KEY, current ? "0" : "1");
      } catch {
        // Not saved; still applies to this page.
      }
      return !current;
    });
  }

  /** Privacy mode shows initials only, for screens patients can see. */
  const nameOf = useCallback(
    (appointment: Appointment) => (privacy ? `${appointment.patient.firstName[0] ?? ""}.${appointment.patient.lastName[0] ?? ""}.` : `${appointment.patient.firstName} ${appointment.patient.lastName}`),
    [privacy],
  );
  const colorOf = useCallback(
    (appointment: Appointment) => {
      if (colorBy === "provider") {
        const index = providers.findIndex((provider) => provider.id === appointment.provider.id);
        return PROVIDER_COLORS[(index < 0 ? 0 : index) % PROVIDER_COLORS.length];
      }
      return rules?.[appointment.visitType]?.color ?? "#64748b";
    },
    [colorBy, providers, rules],
  );

  // Cancelling a series changes visits besides the one that's open.
  useEffect(() => {
    const refresh = () => setReloadKey((key) => key + 1);
    window.addEventListener("medsync:appointments-changed", refresh);
    return () => window.removeEventListener("medsync:appointments-changed", refresh);
  }, []);

  const range = rangeFor(view, anchor);
  const rangeStart = zonedDayRange(range.start, timeZone).start.toISOString();
  const rangeEnd = zonedDayRange(addDays(range.start, range.days - 1), timeZone).end.toISOString();

  useEffect(() => {
    let cancelled = false;
    listProviders()
      .then((list) => {
        if (!cancelled) setProviders(list.filter((provider) => provider.availability === "AVAILABLE"));
      })
      .catch(() => undefined);
    if (can("appointments.write")) {
      listPatientsFromApi()
        .then((list) => {
          if (!cancelled) setPatients(list.filter((patient) => patient.status === "ACTIVE"));
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [can]);

  useEffect(() => {
    let cancelled = false;
    listAppointments({
      from: rangeStart,
      to: rangeEnd,
      providerId: providerFilter || undefined,
      status: statusFilter === "all" ? undefined : statusFilter === "active" ? ACTIVE : [statusFilter],
    })
      .then((list) => {
        if (cancelled) return;
        setAppointments(list);
        setError("");
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Appointments could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [rangeStart, rangeEnd, providerFilter, statusFilter, reloadKey]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (appointments ?? []).filter(
      (appointment) =>
        (!term || `${appointment.patient.firstName} ${appointment.patient.lastName}`.toLowerCase().includes(term)) &&
        (!locationFilter || appointment.locationId === locationFilter) &&
        (!visitFilter || appointment.visitType === visitFilter),
    );
  }, [appointments, search, locationFilter, visitFilter]);

  const byDate = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const appointment of visible) {
      const key = zonedParts(new Date(appointment.startsAt), timeZone).date;
      map.set(key, [...(map.get(key) ?? []), appointment]);
    }
    return map;
  }, [visible, timeZone]);

  const counts = useMemo(() => {
    const result: Partial<Record<AppointmentStatus, number>> = {};
    for (const appointment of visible) result[appointment.status] = (result[appointment.status] ?? 0) + 1;
    return result;
  }, [visible]);

  const replace = useCallback((updated: Appointment) => {
    setAppointments((current) => current?.map((item) => (item.id === updated.id ? updated : item)) ?? null);
    setSelected((current) => (current?.id === updated.id ? updated : current));
  }, []);

  function move(direction: -1 | 1) {
    if (view === "day" || view === "columns") setAnchor(addDays(anchor, direction));
    else if (view === "week") setAnchor(addDays(anchor, direction * 7));
    else {
      const [year, month] = anchor.split("-").map(Number);
      const next = new Date(Date.UTC(year, month - 1 + direction, 1));
      setAnchor(next.toISOString().slice(0, 10));
    }
  }

  const title =
    view === "day" || view === "columns"
      ? formatCalendarDate(anchor, { weekday: "long", month: "long", day: "numeric", year: "numeric" })
      : view === "week"
        ? `${formatCalendarDate(range.start, { month: "short", day: "numeric" })} – ${formatCalendarDate(addDays(range.start, 6), { month: "short", day: "numeric", year: "numeric" })}`
        : formatCalendarDate(range.start, { month: "long", year: "numeric" });

  return (
    <>
      <PageHeader
        title={isDoctor ? "My schedule" : "Appointments"}
        description={`Scheduling in ${timeZone.replaceAll("_", " ")} time. Changes are saved to your organization's records.`}
        actions={
          canBook && (
            <Button icon={<CalendarPlus className="size-4" aria-hidden="true" />} onClick={() => setBooking({ date: anchor })}>
              New appointment
            </Button>
          )
        }
      />

      {isDoctor && !user.provider && (
        <div className="mb-6">
          <Alert tone="info" title="Your account isn't linked to a provider record">
            Your schedule appears here once an administrator links your account on the Providers page.
          </Alert>
        </div>
      )}
      {notice && <div className="mb-4"><Alert tone="success">{notice}</Alert></div>}

      <section className="rounded-2xl border border-line bg-surface shadow-(--medsync-shadow)">
        <div className="flex flex-col gap-3 border-b border-line p-4 xl:flex-row xl:items-center">
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" aria-label="Previous" onClick={() => move(-1)} icon={<ChevronLeft className="size-4" aria-hidden="true" />}>
              <span className="sr-only">Previous</span>
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setAnchor(today)}>Today</Button>
            <Button size="sm" variant="secondary" aria-label="Next" onClick={() => move(1)} icon={<ChevronRight className="size-4" aria-hidden="true" />}>
              <span className="sr-only">Next</span>
            </Button>
            <h2 className="ml-2 text-base font-semibold text-ink" aria-live="polite">{title}</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 xl:ml-auto">
            <div role="tablist" aria-label="Calendar view" className="inline-flex rounded-xl border border-line bg-surface-muted p-1">
              {(["day", "columns", "week", "month"] as View[]).map((option) => (
                <button
                  key={option}
                  role="tab"
                  type="button"
                  aria-selected={view === option}
                  onClick={() => setView(option)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium capitalize transition ${view === option ? "bg-surface text-ink shadow-sm" : "text-ink-muted hover:text-ink"}`}
                >
                  {option === "day" ? "List" : option === "columns" ? "Day" : option}
                </button>
              ))}
            </div>
            {!isDoctor && (
              <select aria-label="Provider" className={`${inlineFieldClass} w-auto py-2`} value={providerFilter} onChange={(event) => setProviderFilter(event.target.value)}>
                <option value="">All providers</option>
                {providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.fullName}</option>)}
              </select>
            )}
            <select aria-label="Status" className={`${inlineFieldClass} w-auto py-2`} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}>
              <option value="active">Active &amp; completed</option>
              <option value="all">All statuses</option>
              {(Object.keys(APPOINTMENT_STATUS) as AppointmentStatus[]).map((status) => (
                <option key={status} value={status}>{APPOINTMENT_STATUS[status].label}</option>
              ))}
            </select>
            {locations.length > 0 && (
              <select aria-label="Location" className={`${inlineFieldClass} w-auto py-2`} value={locationFilter} onChange={(event) => setLocationFilter(event.target.value)}>
                <option value="">All locations</option>
                {locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
              </select>
            )}
            <select aria-label="Visit type" className={`${inlineFieldClass} w-auto py-2`} value={visitFilter} onChange={(event) => setVisitFilter(event.target.value as "" | VisitType)}>
              <option value="">All visit types</option>
              {(Object.keys(VISIT_TYPE_LABEL) as VisitType[]).map((type) => <option key={type} value={type}>{VISIT_TYPE_LABEL[type]}</option>)}
            </select>
            <select aria-label="Colour by" className={`${inlineFieldClass} w-auto py-2`} value={colorBy} onChange={(event) => setColorBy(event.target.value as "type" | "provider")}>
              <option value="type">Colour by visit type</option>
              <option value="provider">Colour by provider</option>
            </select>
            <input aria-label="Search patients" className={`${inlineFieldClass} w-44 py-2`} placeholder="Find patient…" value={search} onChange={(event) => setSearch(event.target.value)} />
            <Button size="sm" variant={privacy ? "primary" : "secondary"} aria-pressed={privacy} onClick={togglePrivacy} icon={<EyeOff className="size-4" aria-hidden="true" />}>
              {privacy ? "Privacy on" : "Privacy"}
            </Button>
          </div>
        </div>

        {appointments && visible.length > 0 && (
          <div className="flex flex-wrap gap-2 border-b border-line px-4 py-3 text-xs">
            <span className="font-semibold text-ink">{visible.length} appointments</span>
            {(Object.keys(counts) as AppointmentStatus[]).map((status) => (
              <StatusBadge key={status} tone={APPOINTMENT_STATUS[status].tone}>
                {APPOINTMENT_STATUS[status].label}: {counts[status]}
              </StatusBadge>
            ))}
          </div>
        )}

        <div className="p-4">
          {error && <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={() => setReloadKey((key) => key + 1)}>Retry</Button>}>{error}</Alert>}
          {!appointments && !error && <p role="status" className="flex items-center gap-2 py-8 text-sm text-ink-muted"><Spinner size="sm" /> Loading schedule…</p>}

          {appointments && view === "columns" && (
            <ScheduleColumns
              date={anchor}
              timeZone={timeZone}
              providers={(providerFilter ? providers.filter((provider) => provider.id === providerFilter) : providers).filter((provider) => !isDoctor || provider.id === user.provider?.id)}
              appointments={byDate.get(anchor) ?? []}
              colorOf={colorOf}
              nameOf={nameOf}
              canMove={canBook}
              onOpen={setSelected}
              onMoved={(updated) => {
                replace(updated);
                setNotice(`Moved ${nameOf(updated)} to ${formatTime(updated.startsAt, timeZone)} with ${updated.provider.fullName}.`);
                setReloadKey((key) => key + 1);
              }}
            />
          )}

          {appointments && view === "day" && (
            <DayList
              items={byDate.get(anchor) ?? []}
              nameOf={nameOf}
              colorOf={colorOf}
              timeZone={timeZone}
              onOpen={setSelected}
              onChanged={replace}
              onReschedule={(appointment) => setBooking({ reschedule: appointment })}
              empty={
                <EmptyState
                  title="No appointments on this day"
                  description={canBook ? "Book a visit, or pick another day." : "Pick another day to see its schedule."}
                  action={canBook ? <Button size="sm" onClick={() => setBooking({ date: anchor })}>Book appointment</Button> : undefined}
                />
              }
            />
          )}

          {appointments && view === "week" && (
            <div className="-mx-4 overflow-x-auto px-4">
              <div className="grid min-w-[840px] grid-cols-7 gap-2">
                {Array.from({ length: 7 }, (_, index) => addDays(range.start, index)).map((date) => (
                  <div
                    key={date}
                    className={`min-h-48 rounded-xl border p-2 ${date === today ? "border-brand-blue/50 bg-brand-blue/[0.04]" : "border-line"}`}
                    onDragOver={(event) => {
                      if (canBook && event.dataTransfer.types.includes("text/appointment-id")) event.preventDefault();
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const moving = visible.find((item) => item.id === event.dataTransfer.getData("text/appointment-id"));
                      if (!moving) return;
                      const parts = zonedParts(new Date(moving.startsAt), timeZone);
                      if (parts.date === date) return;
                      const time = `${String(Math.floor(parts.minutes / 60)).padStart(2, "0")}:${String(parts.minutes % 60).padStart(2, "0")}`;
                      setWeekMove({ appointment: moving, date, time, providerId: moving.provider.id, providerName: moving.provider.fullName });
                    }}
                  >
                    <button type="button" onClick={() => { setAnchor(date); setView("day"); }} className="mb-2 w-full text-left text-xs font-semibold text-ink hover:text-brand-blue">
                      {formatCalendarDate(date)}
                    </button>
                    <ul className="space-y-1.5">
                      {(byDate.get(date) ?? []).map((appointment) => (
                        <li key={appointment.id}>
                          <AppointmentChip appointment={appointment} timeZone={timeZone} onOpen={setSelected} nameOf={nameOf} colorOf={colorOf} draggable={canBook && appointment.canReschedule} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}

          {appointments && view === "month" && (
            <MonthGrid
              start={range.start}
              days={range.days}
              today={today}
              byDate={byDate}
              onPick={(date) => { setAnchor(date); setView("day"); }}
            />
          )}
        </div>
      </section>

      {weekMove && (
        <MoveDialog
          move={weekMove}
          timeZone={timeZone}
          nameOf={nameOf}
          onClose={() => setWeekMove(null)}
          onMoved={(updated) => {
            setWeekMove(null);
            setNotice(`Moved ${nameOf(updated)} to ${formatCalendarDate(zonedParts(new Date(updated.startsAt), timeZone).date)} at ${formatTime(updated.startsAt, timeZone)}.`);
            setReloadKey((key) => key + 1);
          }}
        />
      )}

      <AppointmentDetailsDialog
        appointment={selected}
        timeZone={timeZone}
        onClose={() => setSelected(null)}
        onChanged={replace}
        onReschedule={(appointment) => { setSelected(null); setBooking({ reschedule: appointment }); }}
        showPatientLink={can("patients.read")}
      />

      {booking && (
        <BookingDialog
          open
          mode="staff"
          timeZone={timeZone}
          providers={isDoctor ? providers.filter((provider) => provider.id === user.provider?.id) : providers}
          patients={patients}
          fixedProviderId={isDoctor ? user.provider?.id : undefined}
          defaultDate={booking.date}
          reschedule={booking.reschedule}
          onClose={() => setBooking(null)}
          onSaved={(saved) => {
            setBooking(null);
            setNotice(`${booking.reschedule ? "Rescheduled" : "Booked"}: ${saved.patient.firstName} ${saved.patient.lastName} on ${formatCalendarDate(zonedParts(new Date(saved.startsAt), timeZone).date)} at ${formatTime(saved.startsAt, timeZone)}.`);
            setAnchor(zonedParts(new Date(saved.startsAt), timeZone).date);
            setReloadKey((key) => key + 1);
          }}
        />
      )}
    </>
  );
}

function DayList({
  items,
  nameOf,
  colorOf,
  timeZone,
  onOpen,
  onChanged,
  onReschedule,
  empty,
}: {
  items: Appointment[];
  nameOf: (appointment: Appointment) => string;
  colorOf: (appointment: Appointment) => string;
  timeZone: string;
  onOpen: (appointment: Appointment) => void;
  onChanged: (appointment: Appointment) => void;
  onReschedule: (appointment: Appointment) => void;
  empty: React.ReactNode;
}) {
  if (!items.length) return <>{empty}</>;
  return (
    <ul className="divide-y divide-line">
      {items.map((appointment) => {
        const status = APPOINTMENT_STATUS[appointment.status];
        return (
          <li key={appointment.id} className="flex flex-col gap-3 border-l-4 py-3 pl-3 lg:flex-row lg:items-center" style={{ borderLeftColor: colorOf(appointment) }}>
            <div className="w-32 shrink-0">
              <p className="text-sm font-semibold text-ink">{formatTime(appointment.startsAt, timeZone)}</p>
              <p className="text-xs text-ink-muted">until {formatTime(appointment.endsAt, timeZone)}</p>
            </div>
            <button type="button" onClick={() => onOpen(appointment)} className="min-w-0 flex-1 text-left">
              <p className="truncate font-semibold text-ink hover:text-brand-blue">
                {nameOf(appointment)}
                {appointment.bookedVia === "PORTAL" && <span className="ml-2 text-xs font-normal text-ink-muted">booked online</span>}
              </p>
              <p className="truncate text-xs text-ink-muted">
                {VISIT_TYPE_LABEL[appointment.visitType]} · {appointment.provider.fullName}
                {appointment.reason ? ` · ${appointment.reason}` : ""}
              </p>
            </button>
            <div className="flex flex-wrap items-center gap-3 lg:justify-end">
              <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              <StatusActions appointment={appointment} onChanged={onChanged} onReschedule={() => onReschedule(appointment)} compact />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function AppointmentChip({
  appointment,
  timeZone,
  onOpen,
  nameOf,
  colorOf,
  draggable,
}: {
  appointment: Appointment;
  timeZone: string;
  onOpen: (appointment: Appointment) => void;
  nameOf: (appointment: Appointment) => string;
  colorOf: (appointment: Appointment) => string;
  draggable: boolean;
}) {
  const status = APPOINTMENT_STATUS[appointment.status];
  const muted = appointment.status === "CANCELLED" || appointment.status === "NO_SHOW";
  return (
    <button
      type="button"
      onClick={() => onOpen(appointment)}
      draggable={draggable}
      onDragStart={(event) => {
        event.dataTransfer.setData("text/appointment-id", appointment.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      title={draggable ? "Drag to another day to reschedule" : undefined}
      style={{ borderLeftColor: colorOf(appointment) }}
      className={`w-full rounded-lg border border-l-4 border-line bg-surface-muted px-2 py-1.5 text-left text-xs transition hover:border-brand-blue/40 ${draggable ? "cursor-grab" : ""} ${muted ? "opacity-60" : ""}`}
    >
      <span className="block font-semibold text-ink">{formatTime(appointment.startsAt, timeZone)}</span>
      <span className="block truncate text-ink">{nameOf(appointment)}</span>
      <span className="block truncate text-ink-muted">{status.label}</span>
    </button>
  );
}

function MonthGrid({
  start,
  days,
  today,
  byDate,
  onPick,
}: {
  start: string;
  days: number;
  today: string;
  byDate: Map<string, Appointment[]>;
  onPick: (date: string) => void;
}) {
  const leading = (new Date(`${start}T12:00:00Z`).getUTCDay() + 6) % 7;
  const cells = [...Array.from({ length: leading }, () => null), ...Array.from({ length: days }, (_, index) => addDays(start, index))];
  return (
    <div>
      <div className="grid grid-cols-7 gap-1 pb-2 text-center text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => <div key={day}>{day}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((date, index) => {
          if (!date) return <div key={`blank-${index}`} />;
          const items = byDate.get(date) ?? [];
          return (
            <button
              key={date}
              type="button"
              onClick={() => onPick(date)}
              aria-label={`${formatCalendarDate(date, { weekday: "long", month: "long", day: "numeric" })}: ${items.length} appointments`}
              className={`flex min-h-20 flex-col rounded-xl border p-2 text-left transition hover:border-brand-blue/50 ${date === today ? "border-brand-blue/50 bg-brand-blue/[0.05]" : "border-line"}`}
            >
              <span className={`text-sm font-semibold ${date === today ? "text-brand-blue" : "text-ink"}`}>{Number(date.slice(8))}</span>
              {items.length > 0 && (
                <span className="mt-auto inline-flex w-fit rounded-full bg-brand-blue/10 px-2 py-0.5 text-[11px] font-semibold text-brand-blue">
                  {items.length} {items.length === 1 ? "visit" : "visits"}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PatientNameLink({ id, children }: { id: string; children: React.ReactNode }) {
  return <Link href={`/dashboard/patients/${id}`} className="font-semibold text-ink hover:text-brand-blue">{children}</Link>;
}
