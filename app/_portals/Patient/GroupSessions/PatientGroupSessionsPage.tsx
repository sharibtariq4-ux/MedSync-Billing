// Patient portal › Group Sessions · route /dashboard/patient/classes
// Page: Group sessions the clinic runs (classes, group visits): see them and book a place.
"use client";

import { useEffect, useState } from "react";
import { CalendarCheck } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatCalendarDate, formatTime, zonedParts } from "@/app/lib/zoned-time";
import { joinGroup, listGroups, type GroupSession } from "@/app/lib/practice-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/** Patient portal: group sessions the clinic runs. Booking a place adds an appointment. Times are the clinic's. */
export default function PatientClassesPage() {
  const { user } = useAuth();
  const timeZone = user.organization.timezone;
  const timeOf = (iso: string) => formatTime(iso, timeZone);
  const dayOf = (iso: string) => formatCalendarDate(zonedParts(new Date(iso), timeZone).date, { weekday: "long", month: "long", day: "numeric" });
  const [sessions, setSessions] = useState<GroupSession[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listGroups()
      .then((result) => !cancelled && setSessions(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Group sessions could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function join(session: GroupSession) {
    setBusy(session.id);
    setError("");
    setNotice("");
    try {
      await joinGroup(session.id);
      setNotice(`You're booked into ${session.title} on ${dayOf(session.startsAt)} at ${timeOf(session.startsAt)}. It's now in your appointments.`);
      setReload((value) => value + 1);
    } catch (joinError) {
      setError(joinError instanceof Error ? joinError.message : "We couldn't book you in.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHeader eyebrow="My care" title="Group sessions" description="Classes and group visits your clinic runs. Book a place and it appears in your appointments; cancel from there if your plans change." />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {notice && <div className="mb-6"><Alert tone="success">{notice}</Alert></div>}
      {!sessions ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>
      ) : !sessions.length ? (
        <EmptyState title="No group sessions open right now" description="When your clinic schedules a session you can join, it will show up here." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {sessions.map((session) => (
            <Card
              key={session.id}
              title={session.title}
              description={`${dayOf(session.startsAt)} · ${timeOf(session.startsAt)}–${timeOf(session.endsAt)}${session.provider ? ` · with ${session.provider.fullName}` : ""}`}
              actions={session.myAppointmentId ? <StatusBadge tone="success">You&apos;re booked</StatusBadge> : <StatusBadge tone={session.spotsLeft ? "info" : "warning"}>{session.spotsLeft ? `${session.spotsLeft} place${session.spotsLeft === 1 ? "" : "s"} left` : "Full"}</StatusBadge>}
            >
              {session.description && <p className="mb-3 text-sm leading-6 text-ink-muted">{session.description}</p>}
              {session.myAppointmentId ? (
                <a href="/dashboard/appointments" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-blue hover:underline">
                  <CalendarCheck className="size-4" aria-hidden="true" /> View in my appointments
                </a>
              ) : (
                <Button size="sm" disabled={!session.spotsLeft || Boolean(busy)} loading={busy === session.id} onClick={() => void join(session)}>
                  {session.spotsLeft ? "Book my place" : "Full"}
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
