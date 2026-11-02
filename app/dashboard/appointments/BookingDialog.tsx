"use client";

import { useEffect, useMemo, useState } from "react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Dialog from "../../components/ui/Dialog";
import Spinner from "../../components/ui/Spinner";
import { fieldControlClass } from "../../components/ui/TextField";
import Toggle from "../../components/ui/Toggle";
import {
  createAppointment,
  getProviderAvailability,
  updateAppointment,
  type Appointment,
  type Availability,
  type VisitType,
} from "../../lib/api-client";
import { VISIT_TYPE_LABEL } from "../../lib/labels";
import { formatCalendarDate, todayIn, zonedTimeToUtc } from "../../lib/zoned-time";

export type ProviderOption = { id: string; fullName: string; specialty: string; defaultVisitMinutes: number };
export type PatientOption = { id: string; firstName: string; lastName: string; dateOfBirth: string | null };

const VISIT_TYPES = Object.keys(VISIT_TYPE_LABEL) as VisitType[];
const PATIENT_VISIT_TYPES: VisitType[] = ["NEW_PATIENT", "FOLLOW_UP", "ANNUAL_WELLNESS", "SICK_VISIT", "TELEHEALTH"];

function Label({ htmlFor, children }: { htmlFor: string; children: React.ReactNode }) {
  return <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-semibold text-ink">{children}</label>;
}

/**
 * Book (or reschedule) an appointment from real availability. Staff may choose
 * a custom time outside working hours; the server enforces every rule again.
 */
export default function BookingDialog({
  open,
  onClose,
  onSaved,
  mode,
  timeZone,
  providers,
  patients = [],
  fixedProviderId,
  defaultDate,
  reschedule,
  defaultPatientId,
  defaultReason,
  defaultVisitType,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (appointment: Appointment) => void;
  mode: "staff" | "patient";
  timeZone: string;
  providers: ProviderOption[];
  patients?: PatientOption[];
  fixedProviderId?: string;
  defaultDate?: string;
  reschedule?: Appointment;
  /** Pre-fill for a new booking, e.g. from a follow-up request. */
  defaultPatientId?: string;
  defaultReason?: string;
  defaultVisitType?: VisitType;
}) {
  const today = todayIn(timeZone);
  const [patientQuery, setPatientQuery] = useState("");
  const [patientId, setPatientId] = useState(reschedule?.patient.id ?? defaultPatientId ?? "");
  const [providerId, setProviderId] = useState(reschedule?.provider.id ?? fixedProviderId ?? providers[0]?.id ?? "");
  const [visitType, setVisitType] = useState<VisitType>(reschedule?.visitType ?? defaultVisitType ?? "FOLLOW_UP");
  const [date, setDate] = useState(defaultDate && defaultDate >= today ? defaultDate : today);
  const [slot, setSlot] = useState<string | null>(null);
  const [custom, setCustom] = useState(false);
  const [customTime, setCustomTime] = useState("09:00");
  const [customMinutes, setCustomMinutes] = useState(30);
  const [reason, setReason] = useState(reschedule?.reason ?? defaultReason ?? "");
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [availabilityError, setAvailabilityError] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const provider = providers.find((option) => option.id === providerId);
  const filteredPatients = useMemo(() => {
    const term = patientQuery.trim().toLowerCase();
    return patients
      .filter((patient) => !term || `${patient.firstName} ${patient.lastName}`.toLowerCase().includes(term))
      .slice(0, 200);
  }, [patients, patientQuery]);

  useEffect(() => {
    if (!open || !providerId || !date) return;
    let cancelled = false;
    getProviderAvailability(providerId, date)
      .then((result) => {
        if (cancelled) return;
        setAvailability(result);
        setAvailabilityError("");
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setAvailability(null);
        setAvailabilityError(loadError instanceof Error ? loadError.message : "Availability could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [open, providerId, date]);

  const loadingSlots = Boolean(providerId && date) && !availability && !availabilityError;
  const slotsForDate = availability?.date === date ? availability.slots : [];

  async function submit() {
    setError("");
    if (mode === "staff" && !reschedule && !patientId) return setError("Choose a patient.");
    if (!providerId) return setError("Choose a provider.");

    let startsAt: string;
    let endsAt: string | undefined;
    if (custom) {
      const start = zonedTimeToUtc(date, customTime, timeZone);
      startsAt = start.toISOString();
      endsAt = new Date(start.getTime() + customMinutes * 60_000).toISOString();
    } else {
      const chosen = slotsForDate.find((option) => option.startsAt === slot);
      if (!chosen) return setError("Choose an available time.");
      startsAt = chosen.startsAt;
      endsAt = chosen.endsAt;
    }

    setSaving(true);
    try {
      const saved = reschedule
        ? await updateAppointment(reschedule.id, {
            providerId,
            startsAt,
            endsAt,
            visitType,
            reason: reason.trim(),
            overrideWorkingHours: custom || undefined,
          })
        : await createAppointment({
            patientId: mode === "staff" ? patientId : undefined,
            providerId,
            startsAt,
            endsAt,
            visitType,
            reason: reason.trim() || undefined,
            overrideWorkingHours: custom || undefined,
          });
      onSaved(saved);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The appointment could not be saved.");
      // A conflict usually means the slot was just taken: refresh availability.
      setAvailability(null);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={reschedule ? "Reschedule appointment" : mode === "patient" ? "Book an appointment" : "New appointment"}
      description={
        reschedule
          ? `${reschedule.patient.firstName} ${reschedule.patient.lastName} · changing the time asks the patient to confirm again.`
          : `Times are shown in the practice's time zone (${timeZone.replaceAll("_", " ")}).`
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void submit()} loading={saving} loadingLabel="Saving…">
            {reschedule ? "Save new time" : mode === "patient" ? "Request this time" : "Book appointment"}
          </Button>
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-2">
        {mode === "staff" && !reschedule && (
          <div className="md:col-span-2">
            <Label htmlFor="booking-patient-search">Patient</Label>
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
              <input
                id="booking-patient-search"
                data-autofocus
                className={fieldControlClass}
                placeholder="Filter by name…"
                value={patientQuery}
                onChange={(event) => setPatientQuery(event.target.value)}
              />
              <select aria-label="Patient" className={fieldControlClass} value={patientId} onChange={(event) => setPatientId(event.target.value)}>
                <option value="">Select a patient ({filteredPatients.length})</option>
                {filteredPatients.map((patient) => (
                  <option key={patient.id} value={patient.id}>
                    {patient.lastName}, {patient.firstName}
                    {patient.dateOfBirth ? ` · DOB ${new Date(patient.dateOfBirth).toLocaleDateString("en-US", { timeZone: "UTC" })}` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div>
          <Label htmlFor="booking-provider">Provider</Label>
          <select
            id="booking-provider"
            className={fieldControlClass}
            value={providerId}
            disabled={Boolean(fixedProviderId)}
            onChange={(event) => {
              setProviderId(event.target.value);
              setSlot(null);
              setAvailability(null);
            }}
          >
            {!providers.length && <option value="">No providers are accepting appointments</option>}
            {providers.map((option) => (
              <option key={option.id} value={option.id}>{option.fullName} · {option.specialty}</option>
            ))}
          </select>
        </div>

        <div>
          <Label htmlFor="booking-type">Visit type</Label>
          <select id="booking-type" className={fieldControlClass} value={visitType} onChange={(event) => setVisitType(event.target.value as VisitType)}>
            {(mode === "patient" ? PATIENT_VISIT_TYPES : VISIT_TYPES).map((type) => (
              <option key={type} value={type}>{VISIT_TYPE_LABEL[type]}</option>
            ))}
          </select>
        </div>

        <div>
          <Label htmlFor="booking-date">Date</Label>
          <input
            id="booking-date"
            type="date"
            min={today}
            className={fieldControlClass}
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              setSlot(null);
              setAvailability(null);
            }}
          />
        </div>

        {mode === "staff" && (
          <div className="flex items-end pb-1">
            <Toggle
              label="Custom time"
              description="Book outside the provider's working hours (recorded in the audit log)."
              checked={custom}
              onChange={setCustom}
            />
          </div>
        )}

        <div className="md:col-span-2">
          {custom ? (
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <Label htmlFor="booking-time">Start time</Label>
                <input id="booking-time" type="time" step={300} className={fieldControlClass} value={customTime} onChange={(event) => setCustomTime(event.target.value)} />
              </div>
              <div>
                <Label htmlFor="booking-length">Length</Label>
                <select id="booking-length" className={fieldControlClass} value={customMinutes} onChange={(event) => setCustomMinutes(Number(event.target.value))}>
                  {[10, 15, 20, 30, 45, 60, 90, 120].map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
                </select>
              </div>
            </div>
          ) : (
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-ink">
                Available times · {formatCalendarDate(date, { weekday: "long", month: "long", day: "numeric" })}
                {provider && <span className="font-normal text-ink-muted"> · {provider.defaultVisitMinutes}-minute visits</span>}
              </legend>
              {loadingSlots && <p role="status" className="flex items-center gap-2 text-sm text-ink-muted"><Spinner size="sm" /> Checking availability…</p>}
              {availabilityError && <Alert tone="error">{availabilityError}</Alert>}
              {availability && !slotsForDate.length && (
                <p className="rounded-xl border border-dashed border-line bg-surface-muted px-4 py-6 text-center text-sm text-ink-muted">
                  {availability.unavailableReason ?? "No open times on this day."} Try another date{mode === "staff" ? " or use a custom time" : ""}.
                </p>
              )}
              {slotsForDate.length > 0 && (
                <div role="radiogroup" aria-label="Available times" className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
                  {slotsForDate.map((option) => {
                    const selected = slot === option.startsAt;
                    const [hour, minute] = option.time.split(":").map(Number);
                    const label = `${((hour + 11) % 12) + 1}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
                    return (
                      <button
                        key={option.startsAt}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setSlot(option.startsAt)}
                        className={`rounded-xl border px-2 py-2 text-sm font-medium transition ${
                          selected ? "border-brand-blue bg-brand-blue text-white" : "border-line text-ink hover:border-brand-blue/50 hover:bg-brand-blue/5"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}
            </fieldset>
          )}
        </div>

        <div className="md:col-span-2">
          <Label htmlFor="booking-reason">{mode === "patient" ? "What's the visit for? (optional)" : "Reason for visit"}</Label>
          <textarea
            id="booking-reason"
            rows={2}
            maxLength={500}
            className={fieldControlClass}
            placeholder={mode === "patient" ? "e.g. Follow-up on blood pressure" : "Chief complaint or purpose"}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          {mode === "patient" && (
            <p className="mt-1.5 text-xs text-ink-muted">Don&apos;t include anything urgent here. For emergencies, call 911.</p>
          )}
        </div>
      </div>

      {error && <div className="mt-5"><Alert tone="error">{error}</Alert></div>}
    </Dialog>
  );
}
