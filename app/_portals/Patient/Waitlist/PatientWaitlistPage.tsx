// Patient portal › Waitlist · route /dashboard/patient/waitlist
// Page: Patient portal: shows the patient's waitlist entries and their status.
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { listBookableProviders, type BookableProvider } from "@/app/lib/api-client";
import { formatDate, formatDateTime } from "@/app/lib/labels";
import { leaveWaitlist, listMyWaitlist, type WaitlistEntry } from "@/app/lib/records-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import TodayQueueCard from "@/app/_portals/Shared/components/TodayQueueCard";

/** Patient portal: shows the patient's waitlist entries and their status. Only the front desk adds patients to the waitlist. */
export default function MyWaitlistPage() {
  const [entries, setEntries] = useState<WaitlistEntry[] | null>(null);
  const [providers, setProviders] = useState<BookableProvider[]>([]);
  const [error, setError] = useState("");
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
      <PageHeader eyebrow="Appointments" title="Waitlist" description="Want to be seen sooner? Ask the front desk to add you to the waitlist. Your waitlist entries and their status show here." />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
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
                    <Button size="sm" variant="ghost" onClick={() => leave(entry)}>Withdraw</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="How the waitlist works">
          <ol className="list-decimal space-y-2 pl-5 text-sm text-ink-muted">
            <li>Book or request an appointment under <Link href="/dashboard/appointments" className="font-semibold text-brand-blue hover:underline">Appointments</Link>.</li>
            <li>If you&apos;d like to be seen sooner, ask the front desk (call, or send a <Link href="/dashboard/messages" className="font-semibold text-brand-blue hover:underline">message</Link>).</li>
            <li>The front desk adds you to the waitlist. It shows here, with its status.</li>
            <li>When an earlier time opens up, the front desk offers it to you.</li>
          </ol>
        </Card>
      </div>
    </>
  );
}
