"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Dialog from "../../components/ui/Dialog";
import StatusBadge from "../../components/ui/StatusBadge";
import { fieldControlClass } from "../../components/ui/TextField";
import { changeAppointmentStatus, startEncounter, type Appointment, type AppointmentStatus } from "../../lib/api-client";
import { useAuth } from "../../lib/auth/AuthProvider";
import { APPOINTMENT_STATUS, TRANSITION_ACTION, VISIT_TYPE_LABEL } from "../../lib/labels";
import { exactMoney, formatMoney } from "../../lib/money";
import { formatDateTimeIn, formatTime } from "../../lib/zoned-time";
import { getVideoLink } from "../../lib/practice-client";
import { cancelAppointmentSeries } from "../../lib/records-client";
import { Video } from "lucide-react";
import PackagePanel from "./PackagePanel";
import { getAttendance, getMissedVisitFees, type Attendance } from "../../lib/scheduling-client";

const DESTRUCTIVE: AppointmentStatus[] = ["CANCELLED", "NO_SHOW"];

/** Status buttons for an appointment, limited to what the server says the caller may do. */
export function StatusActions({
  appointment,
  onChanged,
  onReschedule,
  size = "sm",
  compact = false,
}: {
  appointment: Appointment;
  onChanged: (appointment: Appointment) => void;
  onReschedule?: () => void;
  size?: "sm" | "md";
  compact?: boolean;
}) {
  const [pending, setPending] = useState<AppointmentStatus | null>(null);
  const [error, setError] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [noShowing, setNoShowing] = useState(false);
  const { user } = useAuth();
  const chargesFees = user.role !== "DOCTOR" && user.role !== "PATIENT";
  const [fees, setFees] = useState<{ noShow: string | null; lateCancel: string | null; lateCancelHours: number } | null>(null);
  useEffect(() => {
    if (!chargesFees) return;
    let cancelled = false;
    getMissedVisitFees().then((value) => !cancelled && setFees(value));
    return () => {
      cancelled = true;
    };
  }, [chargesFees]);
  const lateWindow = (fees?.lateCancelHours ?? 24) * 3_600_000;
  // Worked out when Cancel is pressed (the window depends on the current time).
  const [lateFee, setLateFee] = useState<string | null>(null);
  const noShowFee = chargesFees && fees?.noShow ? fees.noShow : null;
  const primary = appointment.allowedTransitions.filter((status) => !DESTRUCTIVE.includes(status));
  const destructive = appointment.allowedTransitions.filter((status) => DESTRUCTIVE.includes(status));

  async function change(status: AppointmentStatus, reason?: string, waiveFee?: boolean, series?: boolean) {
    setPending(status);
    setError("");
    try {
      onChanged(await changeAppointmentStatus(appointment.id, status, reason, waiveFee));
      if (series) {
        try {
          await cancelAppointmentSeries(appointment.id, reason ?? "Series cancelled");
        } catch {
          throw new Error("This visit was cancelled, but not all the later ones. Cancel any that remain on the calendar.");
        } finally {
          window.dispatchEvent(new Event("medsync:appointments-changed"));
        }
      }
      setCancelling(false);
      setNoShowing(false);
    } catch (changeError) {
      setError(changeError instanceof Error ? changeError.message : "The appointment could not be updated.");
    } finally {
      setPending(null);
    }
  }

  const video = appointment.isVideoVisit && !["CANCELLED", "COMPLETED", "NO_SHOW"].includes(appointment.status);
  if (!appointment.allowedTransitions.length && !appointment.canReschedule && !video) return null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {video && <JoinVideoButton appointmentId={appointment.id} size={size} />}
        {primary.map((status) => (
          <Button key={status} size={size} variant={status === "CHECKED_IN" || status === "IN_PROGRESS" ? "primary" : "secondary"} loading={pending === status} disabled={pending !== null} onClick={() => void change(status)}>
            {TRANSITION_ACTION[status]}
          </Button>
        ))}
        {appointment.canReschedule && onReschedule && (
          <Button size={size} variant="secondary" disabled={pending !== null} onClick={onReschedule}>Reschedule</Button>
        )}
        {!compact && destructive.filter((status) => status !== "CANCELLED").map((status) => (
          <Button key={status} size={size} variant="ghost" loading={pending === status} disabled={pending !== null} onClick={() => (status === "NO_SHOW" && noShowFee ? setNoShowing(true) : void change(status))}>
            {TRANSITION_ACTION[status]}
          </Button>
        ))}
        {destructive.includes("CANCELLED") && (
          <Button size={size} variant="ghost" className="text-red-600" disabled={pending !== null} onClick={() => {
            setLateFee(chargesFees && fees?.lateCancel && new Date(appointment.startsAt).getTime() - Date.now() < lateWindow ? fees.lateCancel : null);
            setCancelling(true);
          }}>Cancel</Button>
        )}
      </div>
      {error && <p role="alert" className="text-sm font-medium text-red-600">{error}</p>}
      <CancelDialog
        open={cancelling}
        appointment={appointment}
        loading={pending === "CANCELLED"}
        onClose={() => setCancelling(false)}
        lateFee={lateFee}
        canCancelSeries={Boolean(appointment.seriesId) && user.permissions.includes("appointments.write")}
        onConfirm={(reason, waiveFee, series) => void change("CANCELLED", reason, waiveFee, series)}
      />
      {noShowFee && (
        <NoShowDialog
          open={noShowing}
          fee={noShowFee}
          loading={pending === "NO_SHOW"}
          onClose={() => setNoShowing(false)}
          onConfirm={(waiveFee) => void change("NO_SHOW", undefined, waiveFee)}
        />
      )}
    </div>
  );
}

function NoShowDialog({ open, fee, loading, onClose, onConfirm }: { open: boolean; fee: string; loading: boolean; onClose: () => void; onConfirm: (waiveFee: boolean) => void }) {
  const [charge, setCharge] = useState(true);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title="Mark as no-show?"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>Back</Button>
          <Button variant="danger" loading={loading} onClick={() => onConfirm(!charge)}>Mark no-show</Button>
        </>
      }
    >
      <label className="flex items-start gap-2 text-sm text-ink">
        <input type="checkbox" className="mt-1" checked={charge} onChange={(event) => setCharge(event.target.checked)} />
        <span>Charge the {exactMoney(fee)} no-show fee to the patient&apos;s account. Untick if there was a good reason (an emergency, bad weather).</span>
      </label>
    </Dialog>
  );
}

function CancelDialog({
  open,
  appointment,
  loading,
  lateFee,
  canCancelSeries,
  onClose,
  onConfirm,
}: {
  open: boolean;
  appointment: Appointment;
  loading: boolean;
  lateFee: string | null;
  canCancelSeries: boolean;
  onClose: () => void;
  onConfirm: (reason: string, waiveFee: boolean, series: boolean) => void;
}) {
  const [reason, setReason] = useState("");
  const [charge, setCharge] = useState(true);
  const [series, setSeries] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title="Cancel this appointment?"
      description={`${appointment.patient.firstName} ${appointment.patient.lastName} with ${appointment.provider.fullName}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>Keep appointment</Button>
          <Button
            variant="danger"
            loading={loading}
            onClick={() => {
              if (!reason.trim()) return setError("Add a short reason.");
              onConfirm(reason.trim(), !lateFee || !charge, canCancelSeries && series);
            }}
          >
            {canCancelSeries && series ? "Cancel visits" : "Cancel appointment"}
          </Button>
        </>
      }
    >
      <label htmlFor="cancel-reason" className="mb-1.5 block text-sm font-semibold text-ink">Reason</label>
      <textarea id="cancel-reason" data-autofocus rows={3} maxLength={300} className={fieldControlClass} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Patient requested a different day" />
      {error && <p role="alert" className="mt-2 text-sm font-medium text-red-600">{error}</p>}
      {lateFee && (
        <label className="mt-3 flex items-start gap-2 text-sm text-ink">
          <input type="checkbox" className="mt-1" checked={charge} onChange={(event) => setCharge(event.target.checked)} />
          <span>This is a late cancellation by the patient: charge the {exactMoney(lateFee)} fee. Untick if the practice is cancelling.</span>
        </label>
      )}
      {canCancelSeries && (
        <label className="mt-3 flex items-start gap-2 text-sm text-ink">
          <input type="checkbox" className="mt-1" checked={series} onChange={(event) => setSeries(event.target.checked)} />
          <span>Also cancel all later visits in this series. No late fees are charged for those.</span>
        </label>
      )}
      <p className="mt-3 text-xs text-ink-muted">The patient and provider are notified in MedSync. The time becomes available to book again.</p>
    </Dialog>
  );
}

export function AppointmentDetailsDialog({
  appointment,
  timeZone,
  onClose,
  onChanged,
  onReschedule,
  showPatientLink,
}: {
  appointment: Appointment | null;
  timeZone: string;
  onClose: () => void;
  onChanged: (appointment: Appointment) => void;
  onReschedule?: (appointment: Appointment) => void;
  showPatientLink: boolean;
}) {
  const { user, can } = useAuth();
  if (!appointment) return null;
  const status = APPOINTMENT_STATUS[appointment.status];
  const timeline: Array<[string, string | null]> = [
    ["Booked", appointment.createdAt],
    ["Confirmed", appointment.confirmedAt],
    ["Checked in", appointment.checkedInAt],
    ["Visit started", appointment.startedAt],
    ["Completed", appointment.completedAt],
    ["Cancelled", appointment.cancelledAt],
  ];

  return (
    <Dialog open onClose={onClose} title={`${appointment.patient.firstName} ${appointment.patient.lastName}`} description={formatDateTimeIn(appointment.startsAt, timeZone)}>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
        {appointment.bookedVia === "PORTAL" && <StatusBadge tone="info">Booked online</StatusBadge>}
      </div>
      <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
        <Detail term="Time">{formatTime(appointment.startsAt, timeZone)} – {formatTime(appointment.endsAt, timeZone)}</Detail>
        <Detail term="Appointment ID"><span className="break-all font-mono text-xs">{appointment.code ?? "—"}</span></Detail>
        {appointment.consultationFee && (
          <Detail term="Consultation fee">
            <Link href={`/dashboard/sales/${appointment.consultationFee.saleId}`} className="font-semibold text-brand-blue hover:underline">
              {formatMoney(appointment.consultationFee.total)} · {appointment.consultationFee.status === "PAID" ? "Paid" : appointment.consultationFee.status === "VOID" ? "Cancelled" : "Not paid"}
            </Link>
          </Detail>
        )}
        <Detail term="Provider">{appointment.provider.fullName} · {appointment.provider.specialty}</Detail>
        <Detail term="Visit type">{VISIT_TYPE_LABEL[appointment.visitType]}</Detail>
        <Detail term="Location">{appointment.location ?? "—"}</Detail>
        {appointment.patient.phone !== undefined && <Detail term="Patient phone">{appointment.patient.phone ?? "Not on file"}</Detail>}
        <Detail term="Reason">{appointment.reason ?? "—"}</Detail>
        {appointment.cancellationReason && <Detail term="Cancellation reason">{appointment.cancellationReason}</Detail>}
        {appointment.feeSaleId && (
          <Detail term="Missed-visit fee">
            Charged to the patient&apos;s account ·{" "}
            <Link href={`/dashboard/patients/${appointment.patient.id}/wallet`} className="font-semibold text-brand-blue hover:text-teal">view or waive</Link>
          </Detail>
        )}
        {appointment.addOns && appointment.addOns.length > 0 && (
          <Detail term="Add-ons">{appointment.addOns.map((addOn) => `${addOn.name}${addOn.minutes ? ` (+${addOn.minutes} min)` : ""}`).join(", ")}</Detail>
        )}
        {user.role !== "PATIENT" && <AttendanceDetail key={appointment.patient.id} patientId={appointment.patient.id} />}
      </dl>

      <ol className="mt-5 space-y-1.5 border-l-2 border-line pl-4 text-xs text-ink-muted">
        {timeline.filter(([, at]) => at).map(([label, at]) => (
          <li key={label}><span className="font-semibold text-ink">{label}</span> · {formatDateTimeIn(at!, timeZone)}</li>
        ))}
      </ol>

      {showPatientLink && (
        <Link href={`/dashboard/patients/${appointment.patient.id}`} className="mt-5 inline-block text-sm font-semibold text-brand-blue hover:text-teal">
          Open patient record →
        </Link>
      )}

      {user.role !== "PATIENT" && (can("sales.write") || can("appointments.write")) && (
        <PackagePanel key={appointment.id} appointmentId={appointment.id} cancelled={appointment.status === "CANCELLED"} />
      )}

      <div className="mt-6 border-t border-line pt-4">
        <EncounterButton appointment={appointment} />
        <StatusActions
          appointment={appointment}
          size="md"
          onChanged={onChanged}
          onReschedule={onReschedule ? () => onReschedule(appointment) : undefined}
        />
        {!appointment.allowedTransitions.length && !appointment.canReschedule && (
          <Alert tone="info">No further actions are available for this appointment.</Alert>
        )}
      </div>
    </Dialog>
  );
}

/** No-shows and late cancellations, so the front desk can plan reminders. */
function AttendanceDetail({ patientId }: { patientId: string }) {
  const [attendance, setAttendance] = useState<Attendance | null>(null);
  useEffect(() => {
    let cancelled = false;
    getAttendance(patientId).then((result) => !cancelled && setAttendance(result)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [patientId]);
  if (!attendance) return null;
  const flagged = attendance.noShowsLastYear > 0 || attendance.lateCancellations > 1;
  return (
    <Detail term="Attendance">
      <span className={flagged ? "font-semibold text-amber-700 dark:text-amber-300" : undefined}>
        {attendance.noShows} no-show{attendance.noShows === 1 ? "" : "s"} ({attendance.noShowRate}%) · {attendance.lateCancellations} late cancellation{attendance.lateCancellations === 1 ? "" : "s"} · {attendance.completed} completed
      </span>
    </Detail>
  );
}

const DOCUMENTABLE: AppointmentStatus[] = ["CHECKED_IN", "IN_PROGRESS", "COMPLETED"];

/** For the visit's own clinician: opens the visit's encounter note, starting it if needed. */
function EncounterButton({ appointment }: { appointment: Appointment }) {
  const { user } = useAuth();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  if (user.role !== "DOCTOR" || user.provider?.id !== appointment.provider.id || !DOCUMENTABLE.includes(appointment.status)) return null;

  async function open() {
    setPending(true);
    setError("");
    try {
      const encounter = await startEncounter({ appointmentId: appointment.id });
      router.push(`/dashboard/encounters/${encounter.id}`);
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : "The encounter could not be opened.");
      setPending(false);
    }
  }

  return (
    <div className="mb-3">
      <Button size="md" loading={pending} onClick={() => void open()}>Open encounter note</Button>
      {error && <p role="alert" className="mt-2 text-sm font-medium text-red-600">{error}</p>}
    </div>
  );
}

function Detail({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{term}</dt>
      <dd className="mt-0.5 text-ink">{children}</dd>
    </div>
  );
}

/** Opens the visit's private video room (from 30 minutes before the start). */
export function JoinVideoButton({ appointmentId, size = "sm" }: { appointmentId: string; size?: "sm" | "md" | "lg" }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  async function join() {
    setPending(true);
    setMessage("");
    try {
      const link = await getVideoLink(appointmentId);
      window.open(link.url, "_blank", "noopener,noreferrer");
      if (link.publicServer) setMessage("Opened on the public Jitsi Meet server. For patient care, your practice should use a self-hosted server covered by an agreement.");
    } catch (joinError) {
      setMessage(joinError instanceof Error ? joinError.message : "The video room couldn't be opened.");
    } finally {
      setPending(false);
    }
  }
  return (
    <span className="flex flex-col gap-1">
      <Button size={size} loading={pending} onClick={() => void join()} icon={<Video className="size-4" aria-hidden="true" />}>Join video visit</Button>
      {message && <span className="max-w-xs text-xs text-ink-muted">{message}</span>}
    </span>
  );
}
