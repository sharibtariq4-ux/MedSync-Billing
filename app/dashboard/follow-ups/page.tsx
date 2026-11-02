"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import EmptyState from "../../components/ui/EmptyState";
import Spinner from "../../components/ui/Spinner";
import StatusBadge from "../../components/ui/StatusBadge";
import { listFollowUps, listProviders, updateFollowUp, type FollowUp, type FollowUpStatus, type Provider } from "../../lib/api-client";
import { useAuth } from "../../lib/auth/AuthProvider";
import { FOLLOW_UP_STATUS, formatDate } from "../../lib/labels";
import { formatDateTimeIn, todayIn } from "../../lib/zoned-time";
import BookingDialog from "../appointments/BookingDialog";
import { PageHeader } from "../components/WorkspacePage";

const TABS: Array<{ key: FollowUpStatus; label: string }> = [
  { key: "OPEN", label: "To book" },
  { key: "SCHEDULED", label: "Booked" },
  { key: "COMPLETED", label: "Done" },
  { key: "CANCELLED", label: "Cancelled" },
];

/** Return visits clinicians asked for. The front desk books them; booking links the visit here. */
export default function FollowUpsPage() {
  const { user, can } = useAuth();
  const timeZone = user.organization.timezone;
  const isDoctor = user.role === "DOCTOR";
  const canManage = can("appointments.write");
  const [tab, setTab] = useState<FollowUpStatus>("OPEN");
  const [rows, setRows] = useState<FollowUp[] | null>(null);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [booking, setBooking] = useState<FollowUp | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listFollowUps({ status: [tab] })
      .then((result) => !cancelled && setRows(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Follow-ups could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [tab, reload]);

  useEffect(() => {
    if (!canManage) return;
    let cancelled = false;
    listProviders()
      .then((list) => !cancelled && setProviders(list.filter((provider) => provider.availability === "AVAILABLE")))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [canManage]);

  async function change(followUp: FollowUp, status: FollowUpStatus, appointmentId?: string) {
    setPending(followUp.id);
    setError("");
    try {
      await updateFollowUp(followUp.id, status, appointmentId);
      setReload((value) => value + 1);
    } catch (changeError) {
      setError(changeError instanceof Error ? changeError.message : "The follow-up could not be updated.");
    } finally {
      setPending(null);
    }
  }

  const bookableProviders = (followUp: FollowUp) => {
    const own = isDoctor ? providers.filter((provider) => provider.id === user.provider?.id) : providers;
    // The requesting clinician first; the patient may still see someone else.
    return [...own].sort((a, b) => Number(b.id === followUp.provider.id) - Number(a.id === followUp.provider.id));
  };

  return (
    <>
      <PageHeader
        eyebrow={isDoctor ? "Clinical" : "Front desk"}
        title="Follow-ups"
        description={
          isDoctor
            ? "Return visits you've requested and whether they're booked."
            : "Return visits clinicians have requested. Book each one and it's linked here automatically."
        }
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}

      <Card
        actions={
          <div role="tablist" aria-label="Follow-up status" className="flex flex-wrap gap-1 rounded-xl bg-surface-muted p-1">
            {TABS.map((item) => (
              <button
                key={item.key}
                role="tab"
                aria-selected={tab === item.key}
                onClick={() => {
                  setRows(null);
                  setTab(item.key);
                }}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${tab === item.key ? "bg-surface text-ink shadow-sm" : "text-ink-muted hover:text-ink"}`}
              >
                {item.label}
              </button>
            ))}
          </div>
        }
      >
        {!rows ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading follow-ups" /></div>
        ) : !rows.length ? (
          <EmptyState
            title={tab === "OPEN" ? "No follow-ups to book" : "Nothing here"}
            description={tab === "OPEN" ? "Clinicians request follow-ups from a patient's encounter." : undefined}
          />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((followUp) => (
              <li key={followUp.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm">
                  <p className="font-semibold text-ink">
                    {isDoctor ? (
                      `${followUp.patient.firstName} ${followUp.patient.lastName}`
                    ) : (
                      <Link href={`/dashboard/patients/${followUp.patient.id}`} className="hover:text-brand-blue">
                        {followUp.patient.firstName} {followUp.patient.lastName}
                      </Link>
                    )}
                  </p>
                  <p className="text-ink">{followUp.reason}</p>
                  <p className="text-xs text-ink-muted">
                    With {followUp.provider.fullName} · due {formatDate(followUp.dueDate, { utc: true })}
                    {followUp.patient.phone ? ` · ${followUp.patient.phone}` : ""}
                    {followUp.appointment ? ` · booked for ${formatDateTimeIn(followUp.appointment.startsAt, timeZone)}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {followUp.overdue ? <StatusBadge tone="danger">Overdue</StatusBadge> : <StatusBadge tone={FOLLOW_UP_STATUS[followUp.status].tone}>{FOLLOW_UP_STATUS[followUp.status].label}</StatusBadge>}
                  {canManage && followUp.status === "OPEN" && (
                    <Button size="sm" disabled={pending !== null || !providers.length} onClick={() => setBooking(followUp)}>Book visit</Button>
                  )}
                  {canManage && followUp.status === "SCHEDULED" && (
                    <Button size="sm" variant="secondary" loading={pending === followUp.id} disabled={pending !== null} onClick={() => void change(followUp, "COMPLETED")}>Mark done</Button>
                  )}
                  {canManage && (followUp.status === "OPEN" || followUp.status === "SCHEDULED") && (
                    <Button size="sm" variant="ghost" disabled={pending !== null} onClick={() => void change(followUp, "CANCELLED")}>Cancel</Button>
                  )}
                  {canManage && followUp.status === "CANCELLED" && (
                    <Button size="sm" variant="ghost" disabled={pending !== null} onClick={() => void change(followUp, "OPEN")}>Reopen</Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {booking && (
        <BookingDialog
          open
          mode="staff"
          timeZone={timeZone}
          providers={bookableProviders(booking)}
          patients={[{ id: booking.patient.id, firstName: booking.patient.firstName, lastName: booking.patient.lastName, dateOfBirth: null }]}
          defaultPatientId={booking.patient.id}
          defaultReason={booking.reason}
          defaultVisitType="FOLLOW_UP"
          defaultDate={booking.dueDate > todayIn(timeZone) ? booking.dueDate : undefined}
          onClose={() => setBooking(null)}
          onSaved={(appointment) => {
            const followUp = booking;
            setBooking(null);
            void change(followUp, "SCHEDULED", appointment.id);
          }}
        />
      )}
    </>
  );
}
