// Shared by several portals › Group Sessions · route /dashboard/classes
// Page: Group appointments and classes: schedule a class, fill its places, cancel it.
"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, UserPlus, Users, XCircle } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import { listPatientsFromApi, listProviders, type ApiPatientRecord, type Provider } from "@/app/lib/api-client";
import { VISIT_TYPE_LABEL, formatDate } from "@/app/lib/labels";
import { cancelGroup, createGroup, joinGroup, listGroups, listResources, type GroupSession, type Location, type Room } from "@/app/lib/practice-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** Group appointments and classes: schedule a class, fill its places, cancel it. */
export default function ClassesPage() {
  const [sessions, setSessions] = useState<GroupSession[] | null>(null);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [patients, setPatients] = useState<ApiPatientRecord[]>([]);
  const [resources, setResources] = useState<{ locations: Location[]; rooms: Room[] }>({ locations: [], rooms: [] });
  const [showPast, setShowPast] = useState(false);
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
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Classes could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload, showPast]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listProviders(), listPatientsFromApi(), listResources().catch(() => ({ locations: [], rooms: [] }))])
      .then(([providerList, patientList, resourceList]) => {
        if (cancelled) return;
        setProviders(providerList);
        setPatients(patientList.filter((patient) => patient.status === "ACTIVE"));
        setResources(resourceList);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const groupedByDay = useMemo(() => {
    const days = new Map<string, GroupSession[]>();
    for (const session of sessions ?? []) {
      const key = new Date(session.startsAt).toDateString();
      days.set(key, [...(days.get(key) ?? []), session]);
    }
    return [...days.entries()];
  }, [sessions]);

  return (
    <>
      <PageHeader
        eyebrow="Scheduling"
        title="Classes & group visits"
        description="Run one session for several patients: exercise classes, group therapy, education sessions. Each attendee gets their own appointment, so check-in, notes and billing work as usual."
        actions={<Button onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden="true" /> New class</Button>}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      <div className="mb-4 flex items-center gap-3">
        <Toggle checked={showPast} onChange={setShowPast} label="Include the last 30 days" />
      </div>
      {!sessions ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>
      ) : !sessions.length ? (
        <EmptyState title="No classes scheduled" description="Create a class to let several patients book the same session." action={<Button onClick={() => setCreating(true)}>New class</Button>} />
      ) : (
        <div className="space-y-6">
          {groupedByDay.map(([day, list]) => (
            <section key={day}>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-muted">{formatDate(list[0].startsAt)}</h2>
              <div className="grid gap-4 lg:grid-cols-2">
                {list.map((session) => (
                  <Card
                    key={session.id}
                    title={session.title}
                    description={`${timeOf(session.startsAt)}–${timeOf(session.endsAt)} · ${session.provider?.fullName ?? "Provider"} · ${VISIT_TYPE_LABEL[session.visitType as keyof typeof VISIT_TYPE_LABEL] ?? session.visitType}`}
                    actions={
                      session.status === "CANCELLED" ? <StatusBadge tone="danger">Cancelled</StatusBadge> : (
                        <StatusBadge tone={session.spotsLeft ? "success" : "warning"}>{session.spotsLeft ? `${session.spotsLeft} of ${session.capacity} places left` : "Full"}</StatusBadge>
                      )
                    }
                  >
                    {session.description && <p className="mb-3 text-sm text-ink-muted">{session.description}</p>}
                    <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink"><Users className="size-4" aria-hidden="true" /> Attendees ({session.booked})</p>
                    {session.attendees?.length ? (
                      <ul className="mb-3 divide-y divide-line text-sm">
                        {session.attendees.map((attendee) => (
                          <li key={attendee.appointmentId} className="flex justify-between py-1.5">
                            <a className="text-brand-blue hover:underline" href={`/dashboard/patients/${attendee.patient.id}`}>{attendee.patient.firstName} {attendee.patient.lastName}</a>
                            <span className="text-xs text-ink-muted">{attendee.status.replaceAll("_", " ").toLowerCase()}</span>
                          </li>
                        ))}
                      </ul>
                    ) : <p className="mb-3 text-sm text-ink-muted">No one booked yet.{session.openForPortal ? " Patients can sign up from the portal." : ""}</p>}
                    {session.status === "SCHEDULED" && new Date(session.startsAt) > new Date() && (
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="secondary" disabled={!session.spotsLeft} onClick={() => setAdding(session)}><UserPlus className="size-4" aria-hidden="true" /> Add patient</Button>
                        <Button size="sm" variant="ghost" onClick={() => setCancelling(session)}><XCircle className="size-4" aria-hidden="true" /> Cancel class</Button>
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {creating && (
        <CreateClassDialog
          providers={providers}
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

function CreateClassDialog({ providers, resources, onClose, onCreated }: {
  providers: Provider[];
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
      const startsAt = new Date(`${form.date}T${form.start}`);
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
      setError(submitError instanceof Error ? submitError.message : "The class could not be created.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="New class"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={!form.title.trim() || !form.providerId || !form.date} onClick={() => void submit()}>Create class</Button>
        </>
      }
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><TextField label="Class name" value={form.title} maxLength={120} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="e.g. Back care class" /></div>
        <div className="sm:col-span-2">
          <label htmlFor="class-description" className="mb-1.5 block text-sm font-semibold text-ink">Description (shown to patients)</label>
          <textarea id="class-description" rows={2} maxLength={1000} className={fieldControlClass} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
        </div>
        <Select label="Led by" value={form.providerId} onChange={(providerId) => setForm({ ...form, providerId })} options={providers.map((provider) => ({ value: provider.id, label: provider.fullName }))} />
        <Select label="Visit type" value={form.visitType} onChange={(visitType) => setForm({ ...form, visitType })} options={Object.entries(VISIT_TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
        <TextField label="Date" type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />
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
          <Button variant="secondary" onClick={onClose}>Keep class</Button>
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
                setError(cancelError instanceof Error ? cancelError.message : "The class could not be cancelled.");
                setBusy(false);
              }
            }}
          >
            Cancel class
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
