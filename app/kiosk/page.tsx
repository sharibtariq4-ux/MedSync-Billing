"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { kioskCheckIn, kioskInfo } from "../lib/scheduling-client";

const STORAGE_KEY = "medsync-kiosk-token";

function readStoredToken() {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Self check-in for a tablet in the waiting room. It has no signed-in session:
 * the link the front desk created carries a device token (in the #fragment, so
 * it never reaches server logs), kept on this tablet only. Patients type their
 * last name and date of birth; the screen shows only their first name.
 */
export default function KioskPage() {
  const [token, setToken] = useState<string | null>(null);
  const [practice, setPractice] = useState("");
  const [setupError, setSetupError] = useState("");
  const [lastName, setLastName] = useState("");
  const [dob, setDob] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ firstName: string; alreadyCheckedIn: boolean; time: string | null; provider: string | null; formsOutstanding: number } | null>(null);
  const idle = useRef<number | undefined>(undefined);

  useEffect(() => {
    const fromLink = new URLSearchParams(window.location.hash.slice(1)).get("t");
    if (fromLink) {
      try {
        window.localStorage.setItem(STORAGE_KEY, fromLink);
      } catch {
        // Private mode: the token lives only in this page.
      }
      window.history.replaceState(null, "", window.location.pathname);
    }
    const current = fromLink ?? readStoredToken();
    const timer = window.setTimeout(() => {
      if (!current) {
        setSetupError("This screen isn't set up for check-in yet. Ask the front desk to open the kiosk link on this tablet.");
        return;
      }
      setToken(current);
      kioskInfo(current)
        .then((info) => setPractice(info.practice))
        .catch((infoError: unknown) => setSetupError(infoError instanceof Error ? infoError.message : "This screen isn't set up for check-in."));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Clear the screen after a short while so the next patient never sees the last one.
  useEffect(() => {
    window.clearTimeout(idle.current);
    if (done || lastName || dob || error) {
      idle.current = window.setTimeout(() => {
        setDone(null);
        setLastName("");
        setDob("");
        setError("");
      }, done ? 10_000 : 60_000);
    }
    return () => window.clearTimeout(idle.current);
  }, [done, lastName, dob, error]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      setDone(await kioskCheckIn(token, { lastName: lastName.trim(), dateOfBirth: dob }));
      setLastName("");
      setDob("");
    } catch (checkError) {
      setError(checkError instanceof Error ? checkError.message : "We couldn't check you in. Please see the front desk.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-10 text-slate-900">
      <div className="w-full max-w-xl rounded-3xl bg-white p-8 shadow-xl ring-1 ring-slate-200 sm:p-12">
        {setupError ? (
          <p className="text-center text-lg text-slate-700">{setupError}</p>
        ) : done ? (
          <div className="text-center" role="status">
            <CheckCircle2 className="mx-auto size-16 text-emerald-600" aria-hidden="true" />
            <p className="mt-4 text-3xl font-bold">Thanks, {done.firstName}!</p>
            <p className="mt-3 text-lg text-slate-700">
              {done.alreadyCheckedIn ? "You're already checked in." : `You're checked in for ${done.time}${done.provider ? ` with ${done.provider}` : ""}.`} Please take a seat; we&apos;ll call you shortly.
            </p>
            {done.formsOutstanding > 0 && (
              <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-base text-amber-900">
                You have {done.formsOutstanding} form{done.formsOutstanding === 1 ? "" : "s"} to complete. Please ask the front desk, or finish {done.formsOutstanding === 1 ? "it" : "them"} in the patient portal.
              </p>
            )}
            <button type="button" className="mt-8 h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white" onClick={() => setDone(null)}>Done</button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-6">
            <div className="text-center">
              <p className="text-sm font-semibold uppercase tracking-wider text-slate-500">{practice || "Welcome"}</p>
              <h1 className="mt-2 text-3xl font-bold">Check in for your visit</h1>
            </div>
            <label className="block text-lg font-semibold">
              Last name
              <input className="mt-2 h-16 w-full rounded-2xl border border-slate-300 px-5 text-2xl" autoComplete="off" autoCapitalize="words" spellCheck={false} maxLength={80} value={lastName} onChange={(event) => setLastName(event.target.value)} required />
            </label>
            <label className="block text-lg font-semibold">
              Date of birth
              <input type="date" className="mt-2 h-16 w-full rounded-2xl border border-slate-300 px-5 text-2xl" value={dob} onChange={(event) => setDob(event.target.value)} required />
            </label>
            {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-base text-red-800">{error}</p>}
            <button type="submit" disabled={busy || !token || !lastName.trim() || !dob} className="h-16 w-full rounded-2xl bg-teal-700 text-xl font-semibold text-white disabled:opacity-50">
              {busy ? "Checking in…" : "Check in"}
            </button>
            <p className="text-center text-sm text-slate-500">Your details are only used to find today&apos;s visit.</p>
          </form>
        )}
      </div>
    </main>
  );
}
