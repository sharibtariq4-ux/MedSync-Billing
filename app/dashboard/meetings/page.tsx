"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarPlus, Copy, MessageCircle, Mic, Phone, Video, X } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import Dialog from "../../components/ui/Dialog";
import SegmentedTabs from "../../components/ui/SegmentedTabs";
import Spinner from "../../components/ui/Spinner";
import StatusBadge from "../../components/ui/StatusBadge";
import TextField, { fieldControlClass } from "../../components/ui/TextField";
import { listBookableProviders, listPatientsFromApi, type ApiPatientRecord, type BookableProvider } from "../../lib/api-client";
import { useAuth } from "../../lib/auth/AuthProvider";
import { copyText } from "../../lib/clipboard";
import {
  cancelMeeting,
  joinMeeting,
  listMeetings,
  scheduleMeeting,
  startCall,
  type CallMode,
  type Meeting,
} from "../../lib/frontdesk-client";
import { formatDateTimeIn, todayIn, zonedTimeToUtc } from "../../lib/zoned-time";
import { PageHeader } from "../components/WorkspacePage";

const message = (error: unknown) => (error instanceof Error ? error.message : "That didn't work. Please try again.");
const OPEN_BEFORE_MS = 15 * 60_000;
const OPEN_AFTER_MS = 60 * 60_000;

/**
 * Audio and video meetings between a patient and a doctor. The front desk schedules them (or starts
 * a call right now); patients and doctors see theirs here and join with one button. Everyone gets a
 * notice when it's booked and a reminder 15 minutes before.
 */
export default function MeetingsPage() {
  const { user, can } = useAuth();
  const timeZone = user.organization.timezone;
  const desk = can("patients.write");
  const [scope, setScope] = useState<"upcoming" | "past">("upcoming");
  const [data, setData] = useState<{ provider: string; meetings: Meeting[] } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [dialog, setDialog] = useState<"" | "schedule" | "call">("");
  const [highlight, setHighlight] = useState("");
  const [callUrl, setCallUrl] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await listMeetings(scope));
    } catch (loadError) {
      setError(message(loadError));
    }
  }, [scope]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setHighlight(new URLSearchParams(window.location.search).get("open") ?? "");
      void load();
    }, 0);
    const every = window.setInterval(() => document.visibilityState === "visible" && void load(), 30_000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(every);
    };
  }, [load]);

  async function join(meeting: Meeting) {
    setBusy(`join:${meeting.id}`);
    setError("");
    // Open the tab first: browsers block windows opened after an await.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const room = await joinMeeting(meeting.id);
      if (tab) tab.location.href = room.joinUrl;
      else window.location.assign(room.joinUrl);
    } catch (joinError) {
      tab?.close();
      setError(message(joinError));
    } finally {
      setBusy("");
    }
  }

  async function cancel(meeting: Meeting) {
    if (!window.confirm(`Cancel "${meeting.title}"? The patient and the doctor will be told.`)) return;
    setBusy(`cancel:${meeting.id}`);
    setError("");
    try {
      await cancelMeeting(meeting.id);
      setCallUrl("");
      setNotice("Meeting cancelled. The patient and the doctor were told.");
      await load();
    } catch (cancelError) {
      setError(message(cancelError));
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <PageHeader
        eyebrow={desk ? "Front desk" : "Care"}
        title="Online Meetings"
        description={desk ? "Schedule audio or video meetings between a patient and a doctor, or start a call now. Both get the link and a reminder." : "Your audio and video meetings. The Join button works from 15 minutes before the start."}
        actions={desk && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" icon={<Phone className="size-4" aria-hidden="true" />} onClick={() => setDialog("call")}>Call now</Button>
            <Button icon={<CalendarPlus className="size-4" aria-hidden="true" />} onClick={() => setDialog("schedule")}>Schedule meeting</Button>
          </div>
        )}
      />
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      {notice && (
        <div className="mb-4">
          <Alert
            tone="success"
            action={callUrl && (
              <a href={callUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-2 rounded-xl bg-brand-blue px-3 text-sm font-semibold text-white">
                <Phone className="size-4" aria-hidden="true" /> Join the call
              </a>
            )}
          >
            {notice}
          </Alert>
        </div>
      )}

      <Card
        title={scope === "upcoming" ? "Upcoming" : "Past and cancelled"}
        description={data ? `Calls use ${data.provider}.` : undefined}
        actions={<SegmentedTabs label="Meetings" value={scope} onChange={setScope} options={[{ key: "upcoming", label: "Upcoming" }, { key: "past", label: "Past" }]} />}
      >
        {!data ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div>
        ) : !data.meetings.length ? (
          <p className="py-6 text-center text-sm text-ink-muted">No {scope === "upcoming" ? "upcoming" : "past"} meetings.</p>
        ) : (
          <ul className="divide-y divide-line">
            {data.meetings.map((meeting) => (
              <MeetingRow
                key={meeting.id}
                meeting={meeting}
                timeZone={timeZone}
                desk={desk}
                busy={busy}
                highlighted={meeting.id === highlight}
                onJoin={() => void join(meeting)}
                onCancel={() => void cancel(meeting)}
              />
            ))}
          </ul>
        )}
      </Card>

      {dialog === "schedule" && (
        <ScheduleDialog
          timeZone={timeZone}
          onClose={() => setDialog("")}
          onSaved={(meeting) => {
            setDialog("");
            setCallUrl("");
            setNotice(`Meeting booked for ${formatDateTimeIn(meeting.startsAt, timeZone)}. ${shareNote(meeting)}`);
            setScope("upcoming");
            void load();
          }}
        />
      )}
      {dialog === "call" && (
        <CallDialog
          onClose={() => setDialog("")}
          onStarted={(meeting, joinUrl) => {
            setDialog("");
            setNotice(`Call started. ${shareNote(meeting)}`);
            setCallUrl(joinUrl);
            void load();
          }}
        />
      )}
    </>
  );
}

function shareNote(meeting: Meeting) {
  const missing = [meeting.patient && !meeting.patient.hasAccount ? "the patient" : null, meeting.doctor && !meeting.doctor.hasAccount ? "the doctor" : null].filter(Boolean);
  return missing.length ? `${missing.join(" and ")} ha${missing.length > 1 ? "ve" : "s"} no MedSync account, so share the link with them (Copy link or WhatsApp).` : "Both were sent a notice with the link.";
}

function MeetingRow({ meeting, timeZone, desk, busy, highlighted, onJoin, onCancel }: {
  meeting: Meeting; timeZone: string; desk: boolean; busy: string; highlighted: boolean; onJoin: () => void; onCancel: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [now] = useState(() => Date.now());
  const start = new Date(meeting.startsAt).getTime();
  const end = new Date(meeting.endsAt).getTime();
  const open = meeting.status === "SCHEDULED" && now >= start - OPEN_BEFORE_MS && now <= end + OPEN_AFTER_MS;
  const shareText = meeting.joinUrl
    ? `${meeting.title}\n${formatDateTimeIn(meeting.startsAt, timeZone)} (${meeting.mode === "VIDEO" ? "video" : "audio"} call)\nJoin: ${meeting.joinUrl}`
    : "";
  const phoneDigits = meeting.patient?.phone?.replace(/[^\d]/g, "") ?? "";
  return (
    <li className={`flex flex-wrap items-start justify-between gap-3 py-4 text-sm ${highlighted ? "rounded-xl bg-brand-blue/5 px-3" : ""}`} data-meeting={meeting.id}>
      <div className="min-w-0">
        <p className="flex items-center gap-2 font-semibold text-ink">
          {meeting.mode === "VIDEO" ? <Video className="size-4 text-brand-blue" aria-label="Video call" /> : <Mic className="size-4 text-brand-blue" aria-label="Audio call" />}
          {meeting.title}
        </p>
        <p className="text-ink-muted">{formatDateTimeIn(meeting.startsAt, timeZone)} · {meeting.durationMinutes} min{meeting.kind === "INSTANT" ? " · instant call" : ""}</p>
        <p className="text-ink-muted">
          {meeting.patient && <>Patient: <span className="text-ink">{meeting.patient.name}</span>{meeting.patient.memberCode ? ` (${meeting.patient.memberCode})` : ""}</>}
          {meeting.patient && meeting.doctor && " · "}
          {meeting.doctor && <>Doctor: <span className="text-ink">{meeting.doctor.name}</span></>}
        </p>
        {meeting.notes && <p className="mt-1 text-xs text-ink-muted">{meeting.notes}</p>}
        {desk && meeting.joinUrl && meeting.status === "SCHEDULED" && (
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" aria-hidden="true" />} onClick={async () => setCopied(await copyText(shareText))}>{copied ? "Copied" : "Copy link"}</Button>
            <a
              className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-ink-muted hover:bg-surface-muted hover:text-ink"
              href={`https://wa.me/${phoneDigits}?text=${encodeURIComponent(shareText)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle className="size-3.5" aria-hidden="true" /> WhatsApp{phoneDigits ? " patient" : ""}
            </a>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={meeting.status === "CANCELLED" ? "danger" : meeting.status === "ENDED" ? "neutral" : open ? "success" : "info"}>
          {meeting.status === "CANCELLED" ? "Cancelled" : meeting.status === "ENDED" ? "Ended" : open ? "Open now" : "Scheduled"}
        </StatusBadge>
        {meeting.status === "SCHEDULED" && (
          <Button size="sm" disabled={!open} title={open ? undefined : "Opens 15 minutes before the start"} loading={busy === `join:${meeting.id}`} onClick={onJoin}>Join</Button>
        )}
        {desk && meeting.status === "SCHEDULED" && (
          <Button size="sm" variant="ghost" icon={<X className="size-3.5" aria-hidden="true" />} loading={busy === `cancel:${meeting.id}`} onClick={onCancel}>Cancel</Button>
        )}
      </div>
    </li>
  );
}

function usePeople() {
  const [patients, setPatients] = useState<ApiPatientRecord[] | null>(null);
  const [providers, setProviders] = useState<BookableProvider[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    Promise.all([listPatientsFromApi(), listBookableProviders()])
      .then(([people, doctors]) => {
        if (cancelled) return;
        setPatients(people.filter((row) => row.status === "ACTIVE"));
        setProviders(doctors);
      })
      .catch((loadError: unknown) => !cancelled && setError(message(loadError)));
    return () => {
      cancelled = true;
    };
  }, []);
  return { patients, providers, error };
}

function PatientPicker({ patients, value, onChange }: { patients: ApiPatientRecord[] | null; value: string; onChange: (id: string) => void }) {
  const [search, setSearch] = useState("");
  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return [];
    return (patients ?? []).filter((row) => `${row.firstName} ${row.lastName} ${row.memberCode ?? ""} ${row.phone ?? ""}`.toLowerCase().includes(term)).slice(0, 8);
  }, [patients, search]);
  const chosen = patients?.find((row) => row.id === value);
  if (chosen) {
    return (
      <div className="flex items-center justify-between rounded-xl border border-line p-3">
        <span className="font-semibold text-ink">{chosen.firstName} {chosen.lastName} <span className="font-mono text-xs text-ink-muted">{chosen.memberCode}</span></span>
        <Button size="sm" variant="ghost" onClick={() => onChange("")}>Change</Button>
      </div>
    );
  }
  return (
    <div>
      <TextField label="Patient" placeholder="Search by name, ID or phone" value={search} maxLength={80} onChange={(event) => setSearch(event.target.value)} />
      {!patients ? <Spinner label="Patients" /> : search.trim() && (
        <ul className="mt-2 max-h-44 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {!matches.length && <li className="p-3 text-ink-muted">No patients found.</li>}
          {matches.map((row) => (
            <li key={row.id}>
              <button type="button" onClick={() => onChange(row.id)} className="flex w-full justify-between px-3 py-2 text-left hover:bg-surface-muted">
                <span>{row.firstName} {row.lastName}</span><span className="font-mono text-ink-muted">{row.memberCode}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ModePicker({ value, onChange }: { value: CallMode; onChange: (mode: CallMode) => void }) {
  return (
    <fieldset className="flex gap-2">
      <legend className="mb-1 block text-sm font-semibold text-ink">Type</legend>
      {(["VIDEO", "AUDIO"] as const).map((mode) => (
        <label key={mode} className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold has-focus-visible:ring-2 has-focus-visible:ring-brand-blue ${value === mode ? "border-brand-blue bg-brand-blue/10 text-brand-blue" : "border-line text-ink-muted"}`}>
          <input type="radio" name="mode" className="sr-only" checked={value === mode} onChange={() => onChange(mode)} />
          {mode === "VIDEO" ? <Video className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
          {mode === "VIDEO" ? "Video" : "Audio only"}
        </label>
      ))}
    </fieldset>
  );
}

function ScheduleDialog({ timeZone, onClose, onSaved }: { timeZone: string; onClose: () => void; onSaved: (meeting: Meeting) => void }) {
  const { patients, providers, error: loadError } = usePeople();
  const [form, setForm] = useState({ patientId: "", providerId: "", date: todayIn(timeZone), time: "", duration: 30, mode: "VIDEO" as CallMode, title: "", notes: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setSaving(true);
    setError("");
    try {
      onSaved(await scheduleMeeting({
        patientId: form.patientId,
        providerId: form.providerId,
        startsAt: zonedTimeToUtc(form.date, form.time, timeZone).toISOString(),
        durationMinutes: form.duration,
        mode: form.mode,
        ...(form.title.trim() ? { title: form.title.trim() } : {}),
        ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      }));
    } catch (saveError) {
      setError(message(saveError));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title="Schedule an online meeting"
      description="The patient and the doctor get a notice with the link now, and a reminder 15 minutes before."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void save()} loading={saving} disabled={!form.patientId || !form.providerId || !form.date || !form.time}>Schedule</Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        {(error || loadError) && <Alert tone="error">{error || loadError}</Alert>}
        <PatientPicker patients={patients} value={form.patientId} onChange={(patientId) => setForm({ ...form, patientId })} />
        <label className="block">
          <span className="mb-1 block font-semibold text-ink">Doctor</span>
          <select className={fieldControlClass} value={form.providerId} onChange={(event) => setForm({ ...form, providerId: event.target.value })}>
            <option value="">Choose</option>
            {providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.fullName} · {provider.specialty}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-3 gap-3">
          <TextField label="Date" type="date" min={todayIn(timeZone)} value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />
          <TextField label="Time" type="time" value={form.time} onChange={(event) => setForm({ ...form, time: event.target.value })} />
          <label className="block">
            <span className="mb-1 block font-semibold text-ink">Length</span>
            <select className={fieldControlClass} value={form.duration} onChange={(event) => setForm({ ...form, duration: Number(event.target.value) })}>
              {[15, 20, 30, 45, 60, 90].map((minutes) => <option key={minutes} value={minutes}>{minutes} min</option>)}
            </select>
          </label>
        </div>
        <ModePicker value={form.mode} onChange={(mode) => setForm({ ...form, mode })} />
        <TextField label="Title (optional)" placeholder="Follow-up consultation" value={form.title} maxLength={120} onChange={(event) => setForm({ ...form, title: event.target.value })} />
        <TextField label="Notes (optional)" value={form.notes} maxLength={1000} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
        <p className="text-xs text-ink-muted">Times are in the hospital&apos;s time zone ({timeZone}).</p>
      </div>
    </Dialog>
  );
}

function CallDialog({ onClose, onStarted }: { onClose: () => void; onStarted: (meeting: Meeting, joinUrl: string) => void }) {
  const { patients, providers, error: loadError } = usePeople();
  const [target, setTarget] = useState<"PATIENT" | "DOCTOR">("PATIENT");
  const [patientId, setPatientId] = useState("");
  const [providerId, setProviderId] = useState("");
  const [mode, setMode] = useState<CallMode>("VIDEO");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function start() {
    setSaving(true);
    setError("");
    try {
      const meeting = await startCall(target === "PATIENT" ? { with: "PATIENT", patientId, mode } : { with: "DOCTOR", providerId, mode });
      const room = meeting.joinUrl ? { joinUrl: meeting.joinUrl } : await joinMeeting(meeting.id);
      onStarted(meeting, room.joinUrl);
    } catch (startError) {
      setError(message(startError));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title="Start a call now"
      description="They get a notice with the link straight away. You join the call in this window."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void start()} loading={saving} disabled={target === "PATIENT" ? !patientId : !providerId}>Start call</Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        {(error || loadError) && <Alert tone="error">{error || loadError}</Alert>}
        <SegmentedTabs label="Who to call" value={target} onChange={setTarget} options={[{ key: "PATIENT", label: "Call a patient" }, { key: "DOCTOR", label: "Call a doctor" }]} />
        {target === "PATIENT" ? (
          <PatientPicker patients={patients} value={patientId} onChange={setPatientId} />
        ) : (
          <label className="block">
            <span className="mb-1 block font-semibold text-ink">Doctor</span>
            <select className={fieldControlClass} value={providerId} onChange={(event) => setProviderId(event.target.value)}>
              <option value="">Choose</option>
              {providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.fullName}</option>)}
            </select>
          </label>
        )}
        <ModePicker value={mode} onChange={setMode} />
      </div>
    </Dialog>
  );
}
