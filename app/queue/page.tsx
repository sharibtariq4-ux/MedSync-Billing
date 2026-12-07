"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, CheckCircle2, Clock, Users } from "lucide-react";
import { joinQueue, queueLinkInfo, queueStatus, type QueuePlace } from "../lib/frontdesk-client";

const LINK_KEY = "medsync-queue-link";
const STATUS_KEY = "medsync-queue-status";
const REFRESH_MS = 15_000;

function stored(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, value: string | null) {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // Private mode: the value lives only in this page.
  }
}
/** The phone's own calendar day (not UTC), as YYYY-MM-DD. */
const today = () => new Date().toLocaleDateString("en-CA");

/**
 * The page a patient opens from the waiting-list link or QR code. No sign-in: the link's secret
 * (in the #fragment, so it never reaches server logs) lets them confirm who they are with their last
 * name, date of birth and patient ID. Afterwards the phone keeps a separate status key and shows
 * their place in the line, refreshing by itself.
 */
export default function PublicQueuePage() {
  const [token, setToken] = useState<string | null>(null);
  const [statusToken, setStatusToken] = useState<string | null>(null);
  const [hospital, setHospital] = useState("");
  const [setupError, setSetupError] = useState("");
  const [place, setPlace] = useState<QueuePlace | null>(null);
  const [lastName, setLastName] = useState("");
  const [dob, setDob] = useState("");
  const [patientId, setPatientId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const fromLink = window.location.hash.slice(1).trim();
    if (fromLink) {
      store(LINK_KEY, fromLink);
      window.history.replaceState(null, "", window.location.pathname);
    }
    const link = fromLink || stored(LINK_KEY);
    // A status key from an earlier day is useless: the queue starts fresh every morning.
    const savedStatus = stored(STATUS_KEY);
    const [savedDay, savedToken] = savedStatus?.split("|") ?? [];
    const timer = window.setTimeout(() => {
      if (savedDay === today() && savedToken) setStatusToken(savedToken);
      if (!link) {
        if (!(savedDay === today() && savedToken)) setSetupError("Open the waiting-list link or scan the QR code you were given by the hospital.");
        return;
      }
      setToken(link);
      queueLinkInfo(link)
        .then((info) => setHospital(info.hospital))
        .catch((infoError: unknown) => {
          if (!(savedDay === today() && savedToken)) setSetupError(infoError instanceof Error ? infoError.message : "This link isn't valid. Please ask the front desk.");
        });
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const refresh = useCallback(async () => {
    if (!statusToken) return;
    try {
      setPlace(await queueStatus(statusToken));
    } catch (statusError) {
      if ((statusError as { status?: number }).status === 404) {
        store(STATUS_KEY, null);
        setStatusToken(null);
        setPlace(null);
      }
    }
  }, [statusToken]);

  useEffect(() => {
    if (!statusToken) return;
    const tick = () => { if (document.visibilityState === "visible") void refresh(); };
    const first = window.setTimeout(tick, 0);
    const every = window.setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [statusToken, refresh]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const result = await joinQueue(token, { lastName: lastName.trim(), dateOfBirth: dob, patientId: patientId.trim() });
      if (result.statusToken) {
        store(STATUS_KEY, `${today()}|${result.statusToken}`);
        setStatusToken(result.statusToken);
      }
      setPlace(result);
      setLastName("");
      setDob("");
      setPatientId("");
    } catch (joinError) {
      setError(joinError instanceof Error ? joinError.message : "We couldn't add you. Please ask the front desk.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-10 text-slate-900">
      <div className="w-full max-w-lg rounded-3xl bg-white p-7 shadow-xl ring-1 ring-slate-200 sm:p-10">
        {place ? (
          <PlaceView place={place} onRefresh={() => void refresh()} />
        ) : setupError ? (
          <p className="text-center text-lg text-slate-700" role="alert">{setupError}</p>
        ) : (
          <form onSubmit={submit} className="space-y-5" data-queue-join>
            <div className="text-center">
              <p className="text-sm font-semibold uppercase tracking-wider text-slate-500" dir="auto">{hospital || "Welcome"}</p>
              <h1 className="mt-2 text-2xl font-bold sm:text-3xl">Join today&apos;s waiting list</h1>
              <p className="mt-2 text-sm text-slate-600">Confirm your details. We&apos;ll show your place in the line here.</p>
            </div>
            <label className="block font-semibold">
              Last name
              <input name="lastName" className="mt-2 h-14 w-full rounded-2xl border border-slate-300 px-4 text-xl" autoComplete="family-name" autoCapitalize="words" spellCheck={false} maxLength={80} value={lastName} onChange={(event) => setLastName(event.target.value)} required />
            </label>
            <label className="block font-semibold">
              Date of birth
              <input name="dateOfBirth" type="date" className="mt-2 h-14 w-full rounded-2xl border border-slate-300 px-4 text-xl" value={dob} max={today()} onChange={(event) => setDob(event.target.value)} required />
            </label>
            <label className="block font-semibold">
              Patient ID
              <input name="patientId" className="mt-2 h-14 w-full rounded-2xl border border-slate-300 px-4 font-mono text-xl uppercase" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} placeholder="e.g. PAT-0001" value={patientId} onChange={(event) => setPatientId(event.target.value)} required />
              <span className="mt-1 block text-xs font-normal text-slate-500">It&apos;s on your appointment card, your QR card, or ask the front desk.</span>
            </label>
            {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
            <button type="submit" disabled={busy || !token || !lastName.trim() || !dob || !patientId.trim()} className="h-14 w-full rounded-2xl bg-teal-700 text-lg font-semibold text-white disabled:opacity-50">
              {busy ? "Checking…" : "Join the waiting list"}
            </button>
            <p className="text-center text-xs text-slate-500">Your details are only used to find you in the hospital&apos;s records.</p>
          </form>
        )}
      </div>
    </main>
  );
}

function PlaceView({ place, onRefresh }: { place: QueuePlace; onRefresh: () => void }) {
  const waiting = place.status === "WAITING";
  const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null);
  return (
    <div className="text-center" role="status" aria-live="polite" data-queue-place>
      <p className="text-sm font-semibold uppercase tracking-wider text-slate-500" dir="auto">{place.hospital}</p>
      <p className="mt-2 text-2xl font-bold" dir="auto">Hi {place.firstName}</p>
      {waiting ? (
        <>
          <p className="mt-6 text-sm font-semibold uppercase tracking-wider text-slate-500">Your number in the line</p>
          <p className="text-7xl font-black text-teal-700" data-position>{place.position ?? "—"}</p>
          <div className="mt-6 grid grid-cols-2 gap-3 text-left text-sm">
            <div className="rounded-2xl bg-slate-50 p-4">
              <Users className="size-5 text-slate-500" aria-hidden="true" />
              <p className="mt-1 text-slate-500">Ahead of you</p>
              <p className="text-xl font-bold">{place.ahead}</p>
            </div>
            <div className="rounded-2xl bg-slate-50 p-4">
              <Clock className="size-5 text-slate-500" aria-hidden="true" />
              <p className="mt-1 text-slate-500">Estimated wait</p>
              <p className="text-xl font-bold">{place.estimatedMinutes !== null ? `~${place.estimatedMinutes} min` : "Not sure yet"}</p>
            </div>
          </div>
          {place.ahead === 0 && <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-amber-900"><BellRing className="me-1 inline size-4" aria-hidden="true" />You&apos;re next. Please stay close to the front desk.</p>}
        </>
      ) : place.status === "CALLED" ? (
        <div className="mt-6 rounded-2xl bg-amber-50 p-6 text-amber-900">
          <BellRing className="mx-auto size-12" aria-hidden="true" />
          <p className="mt-2 text-2xl font-bold">It&apos;s your turn</p>
          <p className="mt-1">Please go to {place.doctor ? place.doctor : "the front desk"} now.</p>
        </div>
      ) : place.status === "IN_SERVICE" || place.status === "SERVED" ? (
        <div className="mt-6">
          <CheckCircle2 className="mx-auto size-14 text-emerald-600" aria-hidden="true" />
          <p className="mt-2 text-xl font-semibold">{place.status === "SERVED" ? "Your visit is finished. Take care!" : "You're with the doctor."}</p>
        </div>
      ) : (
        <p className="mt-6 text-lg text-slate-700">You&apos;re no longer in today&apos;s waiting list. Please ask the front desk if this is a mistake.</p>
      )}
      <dl className="mt-6 space-y-1 text-sm text-slate-600">
        {place.doctor && <div><dt className="inline">Doctor: </dt><dd className="inline font-semibold">{place.doctor}</dd></div>}
        {place.expectedAt && <div><dt className="inline">Appointment: </dt><dd className="inline font-semibold">{time(place.expectedAt)}</dd></div>}
        <div><dt className="inline">Joined: </dt><dd className="inline">{time(place.joinedAt)}</dd></div>
      </dl>
      <button type="button" onClick={onRefresh} className="mt-6 text-sm font-semibold text-teal-700">Refresh now</button>
      <p className="mt-2 text-xs text-slate-500">This page updates by itself. Keep it open.</p>
    </div>
  );
}
