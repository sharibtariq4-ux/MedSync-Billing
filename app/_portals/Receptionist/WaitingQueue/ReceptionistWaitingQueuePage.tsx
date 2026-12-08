// Receptionist portal › Waiting Queue · route /dashboard/queue
// Page: Today's waiting room: who's waiting, in order, for each doctor.
"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, BellRing, ChevronsUp, Megaphone, Plus, QrCode, RefreshCw } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge, { type StatusTone } from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { listBookableProviders, listPatientsFromApi, type ApiPatientRecord, type BookableProvider } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import {
  addToQueue,
  callNextPatient,
  createQueueLink,
  getQueue,
  moveQueueEntry,
  updateQueueEntry,
  type QueueDay,
  type QueueEntry,
  type QueueLink,
  type QueueStatus,
} from "@/app/lib/frontdesk-client";
import { formatTime } from "@/app/lib/zoned-time";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import QueueLinkCard from "@/app/_portals/Shared/components/QueueLinkCard";

const REFRESH_MS = 10_000;
const STATUS: Record<QueueStatus, { label: string; tone: StatusTone }> = {
  WAITING: { label: "Waiting", tone: "info" },
  CALLED: { label: "Called", tone: "warning" },
  IN_SERVICE: { label: "With doctor", tone: "pending" },
  SERVED: { label: "Served", tone: "success" },
  REMOVED: { label: "Removed", tone: "neutral" },
  NO_SHOW: { label: "Didn't come", tone: "danger" },
};
const NOTICE: Record<string, string> = { JOINED: "Told they joined", NEXT: "Told they're next", CALLED: "Told to come in", APPROACHING: "Told it's almost time" };
const message = (error: unknown) => (error instanceof Error ? error.message : "That didn't work. Please try again.");

/**
 * Today's waiting room: who's waiting, in order, for each doctor. Updates by itself every few
 * seconds, so patients who join with their own link or QR code appear without a reload.
 */
export default function QueuePage() {
  const { user, can } = useAuth();
  const timeZone = user.organization.timezone;
  const desk = can("patients.write");
  const [day, setDay] = useState<QueueDay | null>(null);
  const [providers, setProviders] = useState<BookableProvider[]>([]);
  const [lane, setLane] = useState<string>("all");
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [adding, setAdding] = useState(false);
  const [linkFor, setLinkFor] = useState<{ patientId: string | null } | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(async () => {
    try {
      setDay(await getQueue());
      setUpdatedAt(new Date());
    } catch (loadError) {
      setError(message(loadError));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const tick = () => { if (!cancelled && document.visibilityState === "visible") void load(); };
    const timer = window.setTimeout(tick, 0);
    const every = window.setInterval(tick, REFRESH_MS);
    window.addEventListener("focus", tick);
    listBookableProviders().then((rows) => !cancelled && setProviders(rows)).catch(() => undefined);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearInterval(every);
      window.removeEventListener("focus", tick);
    };
  }, [load]);

  async function act(key: string, work: () => Promise<unknown>) {
    setBusy(key);
    setError("");
    try {
      await work();
      await load();
    } catch (actError) {
      setError(message(actError));
    } finally {
      setBusy("");
    }
  }

  const rows = useMemo(() => {
    const all = day?.entries ?? [];
    return all.filter((row) => (lane === "all" || (lane === "general" ? !row.provider : row.provider?.id === lane)) && (showDone || ["WAITING", "CALLED", "IN_SERVICE"].includes(row.status)));
  }, [day, lane, showDone]);
  const laneValue = lane === "all" ? undefined : lane === "general" ? "" : lane;

  return (
    <>
      <PageHeader
        eyebrow="Front desk"
        title="Waiting List"
        description="Today's queue. Patients can join by themselves with a link or QR code after confirming their last name, date of birth and patient ID."
        actions={
          <div className="flex flex-wrap gap-2">
            {desk && <Button variant="secondary" icon={<QrCode className="size-4" aria-hidden="true" />} onClick={() => setLinkFor({ patientId: null })}>Waiting-list QR</Button>}
            {desk && <Button variant="secondary" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setAdding(true)}>Add patient</Button>}
            <Button icon={<Megaphone className="size-4" aria-hidden="true" />} loading={busy === "next"} onClick={() => void act("next", () => callNextPatient(desk ? laneValue : undefined))}>Call next patient</Button>
          </div>
        }
      />
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}

      {day && (
        <div className="mb-4 grid gap-3 sm:grid-cols-4">
          {(["WAITING", "CALLED", "IN_SERVICE", "SERVED"] as const).map((status) => (
            <div key={status} className="medsync-premium-card p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{STATUS[status].label}</p>
              <p className="mt-1 text-2xl font-bold text-ink" data-count={status}>{day.counts[status] ?? 0}</p>
            </div>
          ))}
        </div>
      )}

      <Card
        title={`Queue for ${day?.date ?? "today"}`}
        description={day?.averageMinutes ? `About ${day.averageMinutes} min per patient today (from finished visits).` : "Wait times appear after a few patients have been seen today."}
        actions={
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {desk && (
              <select aria-label="Doctor" className={`${fieldControlClass} h-10 w-auto`} value={lane} onChange={(event) => setLane(event.target.value)}>
                <option value="all">All doctors</option>
                <option value="general">No doctor chosen</option>
                {providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.fullName}</option>)}
              </select>
            )}
            <label className="inline-flex items-center gap-2 text-ink-muted"><input type="checkbox" checked={showDone} onChange={(event) => setShowDone(event.target.checked)} /> Show finished</label>
            <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-brand-blue" aria-label="Refresh now">
              <RefreshCw className="size-3.5" aria-hidden="true" /> {updatedAt ? updatedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" }) : ""}
            </button>
          </div>
        }
      >
        {!day ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div>
        ) : !rows.length ? (
          <p className="py-6 text-center text-sm text-ink-muted">Nobody is waiting{lane !== "all" ? " for this doctor" : ""}.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[60rem] text-left text-sm" data-queue-table>
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                  <th className="py-2 pr-3">No.</th>
                  <th className="py-2 pr-3">Patient</th>
                  <th className="py-2 pr-3">Joined</th>
                  <th className="py-2 pr-3">Appointment / expected</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Notification</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => (
                  <QueueRow key={row.id} row={row} timeZone={timeZone} desk={desk} busy={busy} act={act} onLink={() => setLinkFor({ patientId: row.patient.id })} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {adding && <AddDialog providers={providers} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void load(); }} onLink={(patientId) => { setAdding(false); setLinkFor({ patientId }); }} />}
      {linkFor && <LinkDialog patientId={linkFor.patientId} onClose={() => setLinkFor(null)} />}
    </>
  );
}

function QueueRow({ row, timeZone, desk, busy, act, onLink }: {
  row: QueueEntry; timeZone: string; desk: boolean; busy: string;
  act: (key: string, work: () => Promise<unknown>) => Promise<void>; onLink: () => void;
}) {
  const set = (status: QueueStatus) => act(`${row.id}:${status}`, () => updateQueueEntry(row.id, { status }));
  const move = (direction: "up" | "down" | "top") => act(`${row.id}:${direction}`, () => moveQueueEntry(row.id, direction));
  const status = STATUS[row.status];
  const expected = row.appointmentAt ?? row.expectedAt;
  return (
    <tr data-queue-row={row.patient.memberCode ?? row.patient.id} className={row.status === "CALLED" ? "bg-amber-500/5" : undefined}>
      <td className="py-3 pr-3 text-lg font-bold text-ink">{row.position ?? "—"}</td>
      <td className="py-3 pr-3">
        <Link href={`/dashboard/patients/${row.patient.id}`} className="font-semibold text-ink hover:text-brand-blue">{row.patient.name}</Link>
        <p className="font-mono text-xs text-ink-muted" dir="ltr">{row.patient.memberCode ?? ""}</p>
        <p className="text-xs text-ink-muted">{row.provider?.name ?? "Any doctor"}{row.source === "LINK" ? " · joined by link" : ""}</p>
        {row.note && <p className="text-xs text-ink-muted">“{row.note}”</p>}
      </td>
      <td className="py-3 pr-3 text-ink">{formatTime(row.joinedAt, timeZone)}</td>
      <td className="py-3 pr-3 text-ink">
        {expected ? formatTime(expected, timeZone) : "Walk-in"}
        {row.position && row.estimatedMinutes !== null && <p className="text-xs text-ink-muted">about {row.estimatedMinutes} min wait</p>}
      </td>
      <td className="py-3 pr-3"><StatusBadge tone={status.tone}>{status.label}</StatusBadge></td>
      <td className="py-3 pr-3 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1"><BellRing className="size-3.5" aria-hidden="true" />{row.notice.last ? NOTICE[row.notice.last] : "Nothing yet"}</span>
        <p>{row.notice.inApp ? "In-app notifications on" : "No portal account: sees it on their link page"}</p>
      </td>
      <td className="py-3 text-right">
        <div className="flex flex-wrap justify-end gap-1.5">
          {row.status === "WAITING" && <Button size="sm" loading={busy === `${row.id}:CALLED`} onClick={() => void set("CALLED")}>Call</Button>}
          {row.status === "CALLED" && <Button size="sm" variant="secondary" onClick={() => void set("IN_SERVICE")}>With doctor</Button>}
          {["CALLED", "IN_SERVICE"].includes(row.status) && <Button size="sm" onClick={() => void set("SERVED")}>Mark served</Button>}
          {["CALLED", "IN_SERVICE", "SERVED", "REMOVED", "NO_SHOW"].includes(row.status) && desk && <Button size="sm" variant="ghost" onClick={() => void set("WAITING")}>Back to waiting</Button>}
          {row.status === "CALLED" && <Button size="sm" variant="ghost" onClick={() => void set("NO_SHOW")}>Didn&apos;t come</Button>}
          {desk && row.status === "WAITING" && (
            <>
              <Button size="sm" variant="ghost" aria-label="Move to the front" title="Move to the front" onClick={() => void move("top")}><ChevronsUp className="size-4" aria-hidden="true" /></Button>
              <Button size="sm" variant="ghost" aria-label="Move up" title="Move up" onClick={() => void move("up")}><ArrowUp className="size-4" aria-hidden="true" /></Button>
              <Button size="sm" variant="ghost" aria-label="Move down" title="Move down" onClick={() => void move("down")}><ArrowDown className="size-4" aria-hidden="true" /></Button>
            </>
          )}
          {desk && ["WAITING", "CALLED"].includes(row.status) && <Button size="sm" variant="ghost" onClick={() => void set("REMOVED")}>Remove</Button>}
          {desk && row.status === "WAITING" && <Button size="sm" variant="ghost" onClick={onLink}>Link</Button>}
        </div>
      </td>
    </tr>
  );
}

function AddDialog({ providers, onClose, onSaved, onLink }: { providers: BookableProvider[]; onClose: () => void; onSaved: () => void; onLink: (patientId: string) => void }) {
  const [patients, setPatients] = useState<ApiPatientRecord[] | null>(null);
  const [search, setSearch] = useState("");
  const [patientId, setPatientId] = useState("");
  const [providerId, setProviderId] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listPatientsFromApi().then((rows) => !cancelled && setPatients(rows.filter((row) => row.status === "ACTIVE"))).catch((loadError: unknown) => !cancelled && setError(message(loadError)));
    return () => {
      cancelled = true;
    };
  }, []);
  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return [];
    return (patients ?? []).filter((row) => `${row.firstName} ${row.lastName} ${row.memberCode ?? ""} ${row.phone ?? ""}`.toLowerCase().includes(term)).slice(0, 8);
  }, [patients, search]);
  const chosen = patients?.find((row) => row.id === patientId);

  async function save() {
    setSaving(true);
    setError("");
    try {
      await addToQueue({ patientId, providerId: providerId || null, note: note.trim() || null });
      onSaved();
    } catch (saveError) {
      setError(message(saveError));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title="Add to today's waiting list"
      description="Or give the patient a link or QR code, so they add themselves from their phone."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="secondary" disabled={!patientId} onClick={() => onLink(patientId)}>Make their link / QR</Button>
          <Button onClick={() => void save()} loading={saving} disabled={!patientId}>Add to queue</Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        {error && <Alert tone="error">{error}</Alert>}
        {chosen ? (
          <div className="flex items-center justify-between rounded-xl border border-line p-3">
            <span className="font-semibold text-ink">{chosen.firstName} {chosen.lastName} <span className="font-mono text-xs text-ink-muted">{chosen.memberCode}</span></span>
            <Button size="sm" variant="ghost" onClick={() => setPatientId("")}>Change</Button>
          </div>
        ) : (
          <>
            <TextField label="Patient" placeholder="Search by name, ID or phone" value={search} maxLength={80} onChange={(event) => setSearch(event.target.value)} />
            {!patients ? <Spinner label="Patients" /> : search.trim() && (
              <ul className="max-h-44 divide-y divide-line overflow-y-auto rounded-xl border border-line">
                {!matches.length && <li className="p-3 text-ink-muted">No patients found.</li>}
                {matches.map((row) => (
                  <li key={row.id}>
                    <button type="button" onClick={() => setPatientId(row.id)} className="flex w-full justify-between px-3 py-2 text-left hover:bg-surface-muted">
                      <span>{row.firstName} {row.lastName}</span><span className="font-mono text-ink-muted">{row.memberCode}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <label className="block">
          <span className="mb-1 block font-semibold text-ink">Doctor</span>
          <select className={fieldControlClass} value={providerId} onChange={(event) => setProviderId(event.target.value)}>
            <option value="">Their appointment&apos;s doctor, or any doctor</option>
            {providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.fullName}</option>)}
          </select>
        </label>
        <TextField label="Note (optional)" value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} />
      </div>
    </Dialog>
  );
}

function LinkDialog({ patientId, onClose }: { patientId: string | null; onClose: () => void }) {
  const [invite, setInvite] = useState<QueueLink | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    createQueueLink(patientId).then((result) => !cancelled && setInvite(result)).catch((makeError: unknown) => !cancelled && setError(message(makeError)));
    return () => {
      cancelled = true;
    };
  }, [patientId]);
  return (
    <Dialog
      open
      title={patientId ? "Patient's waiting-list link" : "Hospital waiting-list QR code"}
      description={patientId ? "Works for one day. A new link replaces this one." : "Print it for the front desk or a poster. Any patient can use it with their own details."}
      onClose={onClose}
      footer={<Button onClick={onClose}>Done</Button>}
    >
      {error ? <Alert tone="error">{error}</Alert> : !invite ? <div className="flex justify-center py-8 text-brand-blue"><Spinner label="Making the link" /></div> : <QueueLinkCard invite={invite} />}
    </Dialog>
  );
}
