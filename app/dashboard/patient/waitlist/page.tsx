"use client";

import { useEffect, useState } from "react";
import Alert from "../../../components/ui/Alert";
import Button from "../../../components/ui/Button";
import Card from "../../../components/ui/Card";
import Spinner from "../../../components/ui/Spinner";
import StatusBadge from "../../../components/ui/StatusBadge";
import TextField, { fieldControlClass } from "../../../components/ui/TextField";
import { listBookableProviders, type BookableProvider } from "../../../lib/api-client";
import { formatDate, formatDateTime } from "../../../lib/labels";
import { joinWaitlist, leaveWaitlist, listMyWaitlist, type WaitlistEntry } from "../../../lib/records-client";
import { PageHeader } from "../../components/WorkspacePage";
import TodayQueueCard from "../../components/TodayQueueCard";

/** Patients ask to be told when an earlier appointment opens up. */
export default function MyWaitlistPage() {
  const [entries, setEntries] = useState<WaitlistEntry[] | null>(null);
  const [providers, setProviders] = useState<BookableProvider[]>([]);
  const [form, setForm] = useState({ providerId: "", earliestDate: "", latestDate: "", preferredTimes: "", notes: "" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listMyWaitlist(), listBookableProviders()])
      .then(([mine, bookable]) => {
        if (cancelled) return;
        setEntries(mine);
        setProviders(bookable);
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The waitlist could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function join() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await joinWaitlist({
        providerId: form.providerId || null,
        earliestDate: form.earliestDate || null,
        latestDate: form.latestDate || null,
        preferredTimes: form.preferredTimes.trim() || null,
        notes: form.notes.trim() || null,
      });
      setForm({ providerId: "", earliestDate: "", latestDate: "", preferredTimes: "", notes: "" });
      setNotice("You're on the waitlist. We'll let you know if an earlier time opens up.");
      setReload((value) => value + 1);
    } catch (joinError) {
      setError(joinError instanceof Error ? joinError.message : "You couldn't be added.");
    } finally {
      setBusy(false);
    }
  }

  async function leave(entry: WaitlistEntry) {
    try {
      await leaveWaitlist(entry.id);
      setReload((value) => value + 1);
    } catch (leaveError) {
      setError(leaveError instanceof Error ? leaveError.message : "That didn't work.");
    }
  }

  const providerName = (id: string | null) => providers.find((provider) => provider.id === id)?.fullName ?? "Any provider";

  return (
    <>
      <PageHeader eyebrow="Appointments" title="Waitlist" description="Want to be seen sooner? Join the waitlist and the practice will contact you when an earlier time opens up." />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {notice && <div className="mb-6"><Alert tone="success">{notice}</Alert></div>}
      <TodayQueueCard />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card title="You're waiting for">
          {!entries ? (
            <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div>
          ) : !entries.length ? (
            <p className="text-sm text-ink-muted">You&apos;re not on the waitlist.</p>
          ) : (
            <ul className="divide-y divide-line">
              {entries.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div>
                    <p className="font-semibold text-ink">{providerName(entry.providerId)}</p>
                    <p className="text-xs text-ink-muted">
                      {entry.earliestDate || entry.latestDate ? `${formatDate(entry.earliestDate, { utc: true })} – ${formatDate(entry.latestDate, { utc: true })}` : "Any date"}
                      {entry.preferredTimes ? ` · ${entry.preferredTimes}` : ""} · joined {formatDate(entry.createdAt)}
                    </p>
                    {entry.status === "OFFERED" && entry.offeredSlot && (
                      <p className="mt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">Offered: {formatDateTime(entry.offeredSlot)}. Call the practice or send a message to take it.</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge tone={entry.status === "OFFERED" ? "success" : "info"}>{entry.status === "OFFERED" ? "Time offered" : "Waiting"}</StatusBadge>
                    <Button size="sm" variant="ghost" onClick={() => leave(entry)}>Leave</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Join the waitlist">
          <div className="space-y-3 text-sm">
            <label className="block">
              <span className="mb-1 block font-semibold text-ink">Provider</span>
              <select className={fieldControlClass} value={form.providerId} onChange={(event) => setForm({ ...form, providerId: event.target.value })}>
                <option value="">Any provider</option>
                {providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.fullName}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <TextField label="From" type="date" value={form.earliestDate} onChange={(event) => setForm({ ...form, earliestDate: event.target.value })} />
              <TextField label="Until" type="date" value={form.latestDate} onChange={(event) => setForm({ ...form, latestDate: event.target.value })} />
            </div>
            <TextField label="Best times (optional)" placeholder="Mornings, or Tue/Thu after 3pm" value={form.preferredTimes} maxLength={200} onChange={(event) => setForm({ ...form, preferredTimes: event.target.value })} />
            <TextField label="Anything else? (optional)" value={form.notes} maxLength={1000} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
            <Button fullWidth onClick={join} loading={busy} loadingLabel="Adding…">Join the waitlist</Button>
          </div>
        </Card>
      </div>
    </>
  );
}
