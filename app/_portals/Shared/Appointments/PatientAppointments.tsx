// Shared by several portals › Appointments
// Part of this tab: The "My appointments" page.
"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { CalendarPlus, CreditCard, Lock, MapPin, MessageCircle } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { listAppointments, listBookableProviders, type Appointment, type BookableProvider } from "@/app/lib/api-client";
import { getChatContacts, type ChatContacts } from "@/app/lib/accounts-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { APPOINTMENT_STATUS, VISIT_TYPE_LABEL } from "@/app/lib/labels";
import { formatMoney } from "@/app/lib/money";
import { formatDateTimeIn, formatTime } from "@/app/lib/zoned-time";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import { StatusActions } from "@/app/_portals/Shared/Appointments/AppointmentDetails";
import BookingDialog from "@/app/_portals/Shared/Appointments/BookingDialog";

export default function PatientAppointments() {
  return (
    <Suspense fallback={<p role="status" className="flex items-center gap-2 text-sm text-ink-muted"><Spinner size="sm" /> Loading your appointments…</p>}>
      <MyAppointments />
    </Suspense>
  );
}

/** With ?book=, the booking window opens for that doctor. */
function MyAppointments() {
  const { user } = useAuth();
  const requestedDoctor = useSearchParams().get("book");
  const [bookFor, setBookFor] = useState(requestedDoctor);
  const [moving, setMoving] = useState<Appointment | null>(null);
  const [chats, setChats] = useState<ChatContacts["appointments"]>([]);
  const timeZone = user.organization.timezone;
  const [appointments, setAppointments] = useState<Appointment[] | null>(null);
  // Captured when data loads so "upcoming" is stable across re-renders.
  const [loadedAt, setLoadedAt] = useState(0);
  const [providers, setProviders] = useState<BookableProvider[]>([]);
  const [error, setError] = useState("");
  const [booking, setBooking] = useState(false);
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      listAppointments({ status: undefined }),
      listBookableProviders(),
      // Appointments still load if the chat details can't.
      getChatContacts().catch(() => ({ people: [], appointments: [] })),
    ])
      .then(([list, bookable, contacts]) => {
        if (cancelled) return;
        setChats(contacts.appointments);
        setAppointments(list);
        setLoadedAt(Date.now());
        setProviders(bookable);
        setError("");
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Your appointments could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const { upcoming, past } = useMemo(() => {
    const now = loadedAt;
    const list = appointments ?? [];
    const active = (appointment: Appointment) => !["CANCELLED", "NO_SHOW", "COMPLETED"].includes(appointment.status);
    return {
      upcoming: list.filter((appointment) => active(appointment) && new Date(appointment.endsAt).getTime() > now),
      past: list.filter((appointment) => !active(appointment) || new Date(appointment.endsAt).getTime() <= now).reverse(),
    };
  }, [appointments, loadedAt]);

  // Reads everything again, because a change can also affect the fee and chat.
  function refresh() {
    setReloadKey((key) => key + 1);
  }

  const doctorToBook = bookFor && providers.some((provider) => provider.id === bookFor) ? bookFor : null;

  return (
    <>
      <PageHeader
        title="My appointments"
        description={`Upcoming and past visits with ${user.organization.name}. Times are in ${timeZone.replaceAll("_", " ")}.`}
        actions={
          user.patientId && (
            <Button icon={<CalendarPlus className="size-4" aria-hidden="true" />} onClick={() => setBooking(true)} disabled={!providers.length}>
              Book an appointment
            </Button>
          )
        }
      />

      {!user.patientId && (
        <Alert tone="warning" title="Your portal account isn't linked to a patient record yet">
          Contact {user.organization.name} to book, or ask the front desk to link your account.
        </Alert>
      )}
      {notice && <div className="mb-4"><Alert tone="success">{notice}</Alert></div>}
      {error && <Alert tone="error">{error}</Alert>}
      {!appointments && !error && <p role="status" className="flex items-center gap-2 text-sm text-ink-muted"><Spinner size="sm" /> Loading your appointments…</p>}

      {appointments && (
        <div className="space-y-6">
          <Card title="Upcoming" description="You can change or cancel a visit online up to 24 hours before it. After that, please call the hospital.">
            {upcoming.length === 0 ? (
              <EmptyState
                title="No upcoming visits"
                description={providers.length ? "Book a time that works for you." : "Online booking isn't available right now. Please call the practice."}
                action={providers.length && user.patientId ? <Button size="sm" onClick={() => setBooking(true)}>Book an appointment</Button> : undefined}
              />
            ) : (
              <ul className="space-y-3">
                {upcoming.map((appointment) => (
                  <li key={appointment.id} className="rounded-2xl border border-line p-4">
                    <AppointmentSummary appointment={appointment} timeZone={timeZone} ownPatientId={user.patientId} />
                    <div className="mt-3">
                      <VisitLinks appointment={appointment} chat={chats.find((row) => row.id === appointment.id)} />
                      <StatusActions appointment={appointment} onChanged={refresh} onReschedule={() => setMoving(appointment)} />
                      {!appointment.allowedTransitions.includes("CANCELLED") && (
                        <p className="text-xs text-ink-muted">Need to change this visit? Call {user.organization.name}.</p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Past & cancelled">
            {past.length === 0 ? (
              <p className="text-sm text-ink-muted">No past visits yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {past.map((appointment) => (
                  <li key={appointment.id} className="py-3">
                    <AppointmentSummary appointment={appointment} timeZone={timeZone} ownPatientId={user.patientId} />
                    <div className="mt-2">
                      <VisitLinks appointment={appointment} chat={chats.find((row) => row.id === appointment.id)} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {moving && (
        <BookingDialog
          open
          mode="patient"
          timeZone={timeZone}
          // Their doctor stays in the list even if they can't take new patients right now.
          providers={providers.some((row) => row.id === moving.provider.id) ? providers : [...providers, { ...moving.provider, defaultVisitMinutes: 30, location: null }]}
          fixedProviderId={moving.provider.id}
          reschedule={moving}
          onClose={() => setMoving(null)}
          onSaved={(saved) => {
            setMoving(null);
            setNotice(`Your visit is now ${formatDateTimeIn(saved.startsAt, timeZone)}. The hospital needs to confirm the new time.`);
            refresh();
          }}
        />
      )}

      {user.patientId && (booking || doctorToBook) && (
        <BookingDialog
          key={doctorToBook ?? "any"}
          open
          mode="patient"
          timeZone={timeZone}
          providers={doctorToBook ? [...providers].sort((a, b) => Number(b.id === doctorToBook) - Number(a.id === doctorToBook)) : providers}
          onClose={() => { setBooking(false); setBookFor(null); }}
          onSaved={(saved) => {
            setBooking(false);
            setBookFor(null);
            setNotice(`You're booked with ${saved.provider.fullName} on ${formatDateTimeIn(saved.startsAt, timeZone)}. The practice may contact you to confirm.`);
            setReloadKey((key) => key + 1);
          }}
        />
      )}
    </>
  );
}

/** The consultation fee, and the chat or why it's locked. */
function VisitLinks({ appointment, chat }: { appointment: Appointment; chat?: ChatContacts["appointments"][number] }) {
  const fee = appointment.consultationFee;
  const unpaid = fee?.status === "OPEN";
  if (!unpaid && !chat) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      {unpaid && (
        <Link href="/dashboard/patient/wallet" className="medsync-primary-action inline-flex h-9 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-white">
          <CreditCard className="size-4" aria-hidden="true" /> Consultation fee: {formatMoney(fee!.owed)}
        </Link>
      )}
      {chat && !chat.lockedReason && (
        <Link href={`/dashboard/chat?appointment=${appointment.id}`} className="inline-flex h-9 items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-ink hover:bg-surface-muted">
          <MessageCircle className="size-4" aria-hidden="true" /> Chat with doctor
        </Link>
      )}
      {chat?.lockedReason && <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted"><Lock className="size-3.5" aria-hidden="true" /> {chat.lockedReason}</span>}
    </div>
  );
}

function AppointmentSummary({ appointment, timeZone, ownPatientId }: { appointment: Appointment; timeZone: string; ownPatientId: string | null }) {
  const status = APPOINTMENT_STATUS[appointment.status];
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="font-semibold text-ink">{formatDateTimeIn(appointment.startsAt, timeZone)} – {formatTime(appointment.endsAt, timeZone)}</p>
        {ownPatientId && appointment.patient.id !== ownPatientId && (
          <p className="mt-0.5 text-sm font-semibold text-brand-blue">For {appointment.patient.firstName} {appointment.patient.lastName}</p>
        )}
        <p className="mt-0.5 text-sm text-ink-muted">
          {appointment.provider.fullName} · {appointment.provider.specialty} · {VISIT_TYPE_LABEL[appointment.visitType]}
        </p>
        <p className="mt-1 break-all font-mono text-xs text-ink-muted">{appointment.code}</p>
        {appointment.location && (
          <p className="mt-1 flex items-center gap-1 text-xs text-ink-muted"><MapPin className="size-3.5" aria-hidden="true" /> {appointment.location}</p>
        )}
        {appointment.cancellationReason && <p className="mt-1 text-xs text-ink-muted">Reason: {appointment.cancellationReason}</p>}
      </div>
      <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
    </div>
  );
}
