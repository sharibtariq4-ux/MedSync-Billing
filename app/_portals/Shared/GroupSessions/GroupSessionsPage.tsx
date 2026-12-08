// Shared by several portals › Group Sessions · route /dashboard/classes
// Page: Group sessions (classes and group visits): schedule one, fill its places, cancel it.
"use client";

import { useEffect, useMemo, useState } from "react";
import { MapPin, Plus, UserPlus, Users, XCircle } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import { listPatientsFromApi, listProviders, type ApiPatientRecord, type AppointmentStatus, type Provider } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { APPOINTMENT_STATUS, VISIT_TYPE_LABEL, formatDate } from "@/app/lib/labels";
import { formatCalendarDate, formatTime, todayIn, zonedParts, zonedTimeToUtc } from "@/app/lib/zoned-time";
import { cancelGroup, createGroup, joinGroup, listGroups, listResources, type GroupSession, type Location, type Room } from "@/app/lib/practice-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/**
 * Group sessions: one session (a class, group therapy, an education session) that several patients
 * attend. Each attendee gets their own appointment, so check-in, notes and billing work as usual.
 * Times are shown in the hospital's time zone, like the rest of scheduling.
 */
export default function ClassesPage() {
  const { user, can } = useAuth();
  const timeZone = user.organization.timezone;
  const canWrite = can("appointments.write");
  const timeOf = (iso: string) => formatTime(iso, timeZone);
  const [sessions, setSessions] = useState<GroupSession[] | null>(null);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [patients, setPatients] = useState<ApiPatientRecord[]>([]);
  const [resources, setResources] = useState<{ locations: Location[]; rooms: Room[] }>({ locations: [], rooms: [] });
  const [showPast, setShowPast] = useState(false);
  const [showCancelled, setShowCancelled] = useState(false);
  const [creating, setCreating] = useState(false);
  const [adding, setAdding] = useState<GroupSession | null>(null);
  const [cancelling, setCancelling] = useState<GroupSession | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const from = new Date(Date.now() - (showPast ? 30 : 1) * 86_400_000).toISOString();
    const to = new Date(Date.now() + 90 * 86_400_000).toISOString();
    listGroups(from, to)
      .then((result) => !cancelled && setSessions(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Group sessions could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload, showPast]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listProviders(), listPatientsFromApi(), listResources().catch(() => ({ locations: [], rooms: [] }))])
      .then(([providerList, patientList, resourceList]) => {
        if (cancelled) return;
        // A doctor can only schedule sessions they lead (the API checks this too).
        setProviders(user.role === "DOCTOR" ? providerList.filter((provider) => provider.user?.id === user.id) : providerList);
        setPatients(patientList.filter((patient) => patient.status === "ACTIVE"));
        setResources(resourceList);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user.id, user.role]);

  // Grouped by the day in the hospital's time zone, not the browser's.
  const groupedByDay = useMemo(() => {
    const days = new Map<string, GroupSession[]>();
    for (const session of sessions ?? []) {
      if (session.status === "CANCELLED" && !showCancelled) continue;
      const key = zonedParts(new Date(session.startsAt), timeZone).date;
      days.set(key, [...(days.get(key) ?? []), session]);
    }
    return [...days.entries()];
  }, [sessions, timeZone, showCancelled]);

  // At a glance: upcoming sessions that still run.
  const upcoming = (sessions ?? []).filter((session) => session.status === "SCHEDULED" && new Date(session.startsAt) > new Date());
  const booked = upcoming.reduce((total, session) => total + session.booked, 0);
  const open = upcoming.reduce((total, session) => total + session.spotsLeft, 0);
  const today = todayIn(timeZone);
  const roomName = (session: GroupSession) => {
    const room = resources.rooms.find((item) => item.id === session.roomId)?.name;
    const location = resources.locations.find((item) => item.id === session.locationId)?.name;
    return [location, room].filter(Boolean).join(" · ");
  };

  return (
    <>
      <PageHeader
        eyebrow="Scheduling"
        title="Group sessions"
        description="One session for several patients: exercise classes, group therapy, education sessions. Each attendee gets their own appointment, so check-in, notes and billing work as usual."
        actions={canWrite ? <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New session</Button> : undefined}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {sessions && sessions.length > 0 && (
        <dl className="mb-6 grid gap-3 sm:grid-cols-3">
          {[
            { label: "Upcoming sessions", value: upcoming.length },
            { label: "Places booked", value: booked },
            { label: "Places still open", value: open },
          ].map((stat) => (
            <div key={stat.label} className="rounded-2xl border border-line bg-surface px-5 py-4">
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{stat.label}</dt>
              <dd className="mt-1 text-2xl font-bold text-ink">{stat.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <Toggle checked={showPast} onChange={setShowPast} label="Also show the last 30 days" />
          <Toggle checked={showCancelled} onChange={setShowCancelled} label="Show cancelled" />
        </div>
        <p className="text-xs text-ink-muted">Times are in {timeZone.replaceAll("_", " ")}.</p>
      </div>
      {!sessions ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading group sessions" /></div>
      ) : !groupedByDay.length ? (
        <EmptyState
          title="No group sessions scheduled"
          description="Create one so several patients can book the same session."
          action={canWrite ? <Button onClick={() => setCreating(true)}>New session</Button> : undefined}
        />
      ) : (
        <div className="space-y-8">
          {groupedByDay.map(([day, list]) => (
            <section key={day} aria-label={formatCalendarDate(day, { weekday: "long", month: "long", day: "numeric" })}>
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-muted">
                {day === today ? "Today · " : ""}{formatCalendarDate(day, { weekday: "long", month: "long", day: "numeric" })}
              </h2>
              <div className="grid gap-4 lg:grid-cols-2">
                {list.map((session) => {
                  const finished = new Date(session.endsAt) <= new Date();
                  const upcomingSession = session.status === "SCHEDULED" && new Date(session.startsAt) > new Date();
                  const place = roomName(session);
                  return (
                    <Card
                      key={session.id}
                      title={session.title}
                      description={`${timeOf(session.startsAt)}–${timeOf(session.endsAt)} · ${session.provider?.fullName ?? "Provider"} · ${VISIT_TYPE_LABEL[session.visitType as keyof typeof VISIT_TYPE_LABEL] ?? session.visitType}`}
                      actions={
                        session.status === "CANCELLED" ? <StatusBadge tone="danger">Cancelled</StatusBadge>
                          : finished ? <StatusBadge tone="neutral">Finished</StatusBadge>
                          : <StatusBadge tone={session.spotsLeft ? "success" : "warning"}>{session.spotsLeft ? `${session.spotsLeft} place${session.spotsLeft === 1 ? "" : "s"} left` : "Full"}</StatusBadge>
                      }
                    >
                      {session.description && <p className="mb-3 text-sm text-ink-muted">{session.description}</p>}
                      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                        {place && <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" aria-hidden="true" /> {place}</span>}
                        <span>{session.openForPortal ? "Patients can book from the portal" : "Staff add patients"}</span>
                      </div>
                      {session.status !== "CANCELLED" && <div className="mb-3">
                        <div className="mb-1 flex justify-between text-xs text-ink-muted">
                          <span>{session.booked} of {session.capacity} places booked</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-surface-muted" role="progressbar" aria-label="Places booked" aria-valuemin={0} aria-valuemax={session.capacity} aria-valuenow={session.booked}>
                          <div className={`h-full rounded-full ${session.spotsLeft ? "bg-brand-blue" : "bg-amber-500"}`} style={{ width: `${Math.min(100, (session.booked / Math.max(1, session.capacity)) * 100)}%` }} />
                        </div>
                      </div>}
                      <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink"><Users className="size-4" aria-hidden="true" /> Attendees</p>
                      {session.attendees?.length ? (
                        <ul className="mb-3 divide-y divide-line text-sm">
                          {session.attendees.map((attendee) => {
                            const status = APPOINTMENT_STATUS[attendee.status as AppointmentStatus];
                            return (
                              <li key={attendee.appointmentId} className="flex items-center justify-between gap-3 py-1.5">
                                <a className="text-brand-blue hover:underline" href={`/dashboard/patients/${attendee.patient.id}`}>{attendee.patient.firstName} {attendee.patient.lastName}</a>
                                {status ? <StatusBadge tone={status.tone}>{status.label}</StatusBadge> : <span className="text-xs text-ink-muted">{attendee.status}</span>}
                              </li>
                            );
                          })}
                        </ul>
                      ) : <p className="mb-3 text-sm text-ink-muted">No one booked yet.</p>}
                      {upcomingSession && canWrite && (
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" variant="secondary" disabled={!session.spotsLeft} onClick={() => setAdding(session)}><UserPlus className="size-4" aria-hidden="true" /> Add patient</Button>
                          <Button size="sm" variant="ghost" onClick={() => setCancelling(session)}><XCircle className="size-4" aria-hidden="true" /> Cancel session</Button>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {creating && (
        <CreateClassDialog
          providers={providers}
          timeZone={timeZone}
          resources={resources}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            setReload((value) => value + 1);
          }}
        />
      )}
      {adding && (
        <AddAttendeeDialog
          session={adding}
          patients={patients.filter((patient) => !adding.attendees?.some((attendee) => attendee.patient.id === patient.id))}
          onClose={() => setAdding(null)}
          onAdded={() => {
            setAdding(null);
            setReload((value) => value + 1);
          }}
        />
      )}
      {cancelling && (
        <CancelClassDialog
          session={cancelling}
          onClose={() => setCancelling(null)}
          onCancelled={() => {
            setCancelling(null);
            setReload((value) => value + 1);
          }}
        />
      )}
    </>
  );
}

function CreateClassDialog({ providers, timeZone, resources, onClose, onCreated }: {
  providers: Provider[];
  timeZone: string;
  resources: { locations: Location[]; rooms: Room[] };
  onClose: () => void;
  onCreated: () => void;
}) {
  const [form, setForm] = useState({
    title: "",
    description: "",
    providerId: providers[0]?.id ?? "",
    visitType: "FOLLOW_UP",
    date: "",
    start: "10:00",
    minutes: "60",
    capacity: "8",
    locationId: "",
    roomId: "",
    openForPortal: true,
    overrideWorkingHours: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rooms = resources.rooms.filter((room) => room.active && room.kind === "ROOM" && (!form.locationId || !room.locationId || room.locationId === form.locationId));

  async function submit() {
    setBusy(true);
    setError("");
    try {
      // The date and time are the hospital's wall clock, whatever time zone this browser is in.
      if (!form.date || !form.start) throw new Error("Choose a date and start time.");
      const startsAt = zonedTimeToUtc(form.date, form.start, timeZone);
      if (Number.isNaN(startsAt.getTime())) throw new Error("Choose a date and start time.");
      const endsAt = new Date(startsAt.getTime() + Number(form.minutes) * 60_000);
      await createGroup({
        title: form.title.trim(),
        description: form.description.trim() || undefined,
        providerId: form.providerId,
        visitType: form.visitType,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        capacity: Number(form.capacity),
        locationId: form.locationId || null,
        roomId: form.roomId || null,
        openForPortal: form.openForPortal,
        overrideWorkingHours: form.overrideWorkingHours,
      });
      onCreated();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "The session could not be created.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="New group session"
      description={`Times are in ${timeZone.replaceAll("_", " ")}.`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={!form.title.trim() || !form.providerId || !form.date} onClick={() => void submit()}>Create session</Button>
        </>
      }
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><TextField label="Session name" value={form.title} maxLength={120} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="e.g. Back care class" /></div>
        <div className="sm:col-span-2">
          <label htmlFor="class-description" className="mb-1.5 block text-sm font-semibold text-ink">Description (shown to patients)</label>
          <textarea id="class-description" rows={2} maxLength={1000} className={fieldControlClass} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
        </div>
        <Select label="Led by" value={form.providerId} onChange={(providerId) => setForm({ ...form, providerId })} options={providers.map((provider) => ({ value: provider.id, label: provider.fullName }))} />
        <Select label="Visit type" value={form.visitType} onChange={(visitType) => setForm({ ...form, visitType })} options={Object.entries(VISIT_TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
        <TextField label="Date" type="date" min={todayIn(timeZone)} value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />
        <TextField label="Start time" type="time" value={form.start} onChange={(event) => setForm({ ...form, start: event.target.value })} />
        <TextField label="Length (minutes)" type="number" min={15} max={480} value={form.minutes} onChange={(event) => setForm({ ...form, minutes: event.target.value })} />
        <TextField label="Places" type="number" min={2} max={100} value={form.capacity} onChange={(event) => setForm({ ...form, capacity: event.target.value })} />
        {resources.locations.length > 0 && (
          <Select label="Location" value={form.locationId} onChange={(locationId) => setForm({ ...form, locationId, roomId: "" })} options={[{ value: "", label: "Not set" }, ...resources.locations.filter((location) => location.active).map((location) => ({ value: location.id, label: location.name }))]} />
        )}
        {rooms.length > 0 && (
          <Select label="Room" value={form.roomId} onChange={(roomId) => setForm({ ...form, roomId })} options={[{ value: "", label: "Not set" }, ...rooms.map((room) => ({ value: room.id, label: room.name }))]} />
        )}
        <div className="sm:col-span-2 space-y-2">
          <Toggle checked={form.openForPortal} onChange={(openForPortal) => setForm({ ...form, openForPortal })} label="Patients can sign up from the portal" />
          <Toggle checked={form.overrideWorkingHours} onChange={(overrideWorkingHours) => setForm({ ...form, overrideWorkingHours })} label="Allow outside the provider's working hours" />
        </div>
      </div>
    </Dialog>
  );
}

function AddAttendeeDialog({ session, patients, onClose, onAdded }: { session: GroupSession; patients: ApiPatientRecord[]; onClose: () => void; onAdded: () => void }) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const matches = patients.filter((patient) => `${patient.firstName} ${patient.lastName}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 20);

  async function add(patientId: string) {
    setBusy(patientId);
    setError("");
    try {
      await joinGroup(session.id, patientId);
      onAdded();
    } catch (addError) {
      setError(addError instanceof Error ? addError.message : "The patient could not be added.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open onClose={onClose} title={`Add a patient to ${session.title}`} description={`${session.spotsLeft} place${session.spotsLeft === 1 ? "" : "s"} left.`}>
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      <TextField label="Search patients" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name" />
      <ul className="mt-3 max-h-72 divide-y divide-line overflow-y-auto text-sm">
        {matches.map((patient) => (
          <li key={patient.id} className="flex items-center justify-between py-2">
            <span className="text-ink">{patient.firstName} {patient.lastName}{patient.dateOfBirth ? <span className="text-ink-muted"> · {formatDate(patient.dateOfBirth, { utc: true })}</span> : null}</span>
            <Button size="sm" variant="secondary" loading={busy === patient.id} disabled={Boolean(busy)} onClick={() => void add(patient.id)}>Add</Button>
          </li>
        ))}
        {!matches.length && <li className="py-3 text-ink-muted">No matching patients.</li>}
      </ul>
    </Dialog>
  );
}

function CancelClassDialog({ session, onClose, onCancelled }: { session: GroupSession; onClose: () => void; onCancelled: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Cancel ${session.title}?`}
      description={session.booked ? `All ${session.booked} attendee appointment${session.booked === 1 ? "" : "s"} will be cancelled too.` : "No one has booked yet."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Keep session</Button>
          <Button
            variant="danger"
            loading={busy}
            disabled={reason.trim().length < 3}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await cancelGroup(session.id, reason.trim());
                onCancelled();
              } catch (cancelError) {
                setError(cancelError instanceof Error ? cancelError.message : "The session could not be cancelled.");
                setBusy(false);
              }
            }}
          >
            Cancel session
          </Button>
        </>
      }
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      <TextField label="Reason" value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} />
    </Dialog>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: Array<{ value: string; label: string }> }) {
  return (
    <label className="block text-sm font-semibold text-ink">
      {label}
      <select className={`${fieldControlClass} mt-1.5`} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}
