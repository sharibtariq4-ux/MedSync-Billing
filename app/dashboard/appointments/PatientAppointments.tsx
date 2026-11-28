"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarPlus, MapPin } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import EmptyState from "../../components/ui/EmptyState";
import Spinner from "../../components/ui/Spinner";
import StatusBadge from "../../components/ui/StatusBadge";
import { listAppointments, listBookableProviders, type Appointment, type BookableProvider } from "../../lib/api-client";
import { useAuth } from "../../lib/auth/AuthProvider";
import { APPOINTMENT_STATUS, VISIT_TYPE_LABEL } from "../../lib/labels";
import { formatDateTimeIn, formatTime } from "../../lib/zoned-time";
import { PageHeader } from "../components/WorkspacePage";
import { StatusActions } from "./AppointmentDetails";
import BookingDialog from "./BookingDialog";

export default function PatientAppointments() {
  const { user } = useAuth();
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
    Promise.all([listAppointments({ status: undefined }), listBookableProviders()])
      .then(([list, bookable]) => {
        if (cancelled) return;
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

  function replace(updated: Appointment) {
    setAppointments((current) => current?.map((item) => (item.id === updated.id ? updated : item)) ?? null);
  }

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
          <Card title="Upcoming" description="You can cancel online up to 24 hours before a visit. After that, please call the practice.">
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
                      <StatusActions appointment={appointment} onChanged={replace} />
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
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {booking && (
        <BookingDialog
          open
          mode="patient"
          timeZone={timeZone}
          providers={providers}
          onClose={() => setBooking(false)}
          onSaved={(saved) => {
            setBooking(false);
            setNotice(`You're booked with ${saved.provider.fullName} on ${formatDateTimeIn(saved.startsAt, timeZone)}. The practice may contact you to confirm.`);
            setReloadKey((key) => key + 1);
          }}
        />
      )}
    </>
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
        {appointment.location && (
          <p className="mt-1 flex items-center gap-1 text-xs text-ink-muted"><MapPin className="size-3.5" aria-hidden="true" /> {appointment.location}</p>
        )}
        {appointment.cancellationReason && <p className="mt-1 text-xs text-ink-muted">Reason: {appointment.cancellationReason}</p>}
      </div>
      <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
    </div>
  );
}
