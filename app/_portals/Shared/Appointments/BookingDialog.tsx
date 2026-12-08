// Shared by several portals › Appointments
// Part of this tab: Book (or reschedule) an appointment from real availability.
"use client";

import { useEffect, useMemo, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import {
  createAppointment,
  getProviderAvailability,
  updateAppointment,
  type Appointment,
  type Availability,
  type VisitType,
} from "@/app/lib/api-client";
import { VISIT_TYPE_LABEL } from "@/app/lib/labels";
import { createAppointmentSeries } from "@/app/lib/records-client";
import { listResources, type Location, type Room } from "@/app/lib/practice-client";
import { formatCalendarDate, todayIn, zonedTimeToUtc } from "@/app/lib/zoned-time";
import { getMyFamily, type MyFamily } from "@/app/lib/clinical-client";
import { getAttendance, getSchedulingSettings, type Attendance, type PatientSchedulingSettings, type StaffSchedulingSettings } from "@/app/lib/scheduling-client";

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
  /** Goes up after a failed save, to load the free times again. */
  const [availabilityVersion, setAvailabilityVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [repeat, setRepeat] = useState<"" | "WEEKLY" | "BIWEEKLY" | "MONTHLY">("");
  const [locations, setLocations] = useState<Location[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [locationId, setLocationId] = useState(reschedule?.locationId ?? "");
  const [roomId, setRoomId] = useState(reschedule?.roomId ?? "");
  const [equipmentIds, setEquipmentIds] = useState<string[]>(reschedule?.equipmentIds ?? []);
  const [settings, setSettings] = useState<StaffSchedulingSettings | PatientSchedulingSettings | null>(null);
  const [addOnIds, setAddOnIds] = useState<string[]>(reschedule?.addOns?.map((addOn) => addOn.id) ?? []);
  const [attendance, setAttendance] = useState<Attendance | null>(null);
  // Portal: family members this patient books for.
  const [family, setFamily] = useState<MyFamily | null>(null);
  const [bookFor, setBookFor] = useState("");

  useEffect(() => {
    if (!open || mode !== "patient" || reschedule) return;
    let cancelled = false;
    getMyFamily().then((result) => !cancelled && setFamily(result)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, mode, reschedule]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    getSchedulingSettings<StaffSchedulingSettings | PatientSchedulingSettings>().then((result) => !cancelled && setSettings(result)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Warn the front desk about patients who often miss visits.
  useEffect(() => {
    if (mode !== "staff" || !patientId) return;
    let cancelled = false;
    getAttendance(patientId).then((result) => !cancelled && setAttendance(result)).catch(() => !cancelled && setAttendance(null));
    return () => {
      cancelled = true;
    };
  }, [mode, patientId]);

  // A patient can change only the time, so the visit keeps its add-ons and their length.
  const timeOnly = mode === "patient" && Boolean(reschedule);
  const addOnChoices = timeOnly ? [] : (settings?.addOns ?? []);
  const extraMinutes = (timeOnly ? (reschedule?.addOns ?? []) : addOnChoices.filter((addOn) => addOnIds.includes(addOn.id)))
    .reduce((total, addOn) => total + addOn.minutes, 0);
  const visitTypeChoices: VisitType[] = mode === "patient"
    ? settings && "visitTypes" in settings ? settings.visitTypes.map((entry) => entry.type) : PATIENT_VISIT_TYPES
    : VISIT_TYPES;

  useEffect(() => {
    if (mode !== "staff") return;
    let cancelled = false;
    listResources()
      .then((result) => {
        if (cancelled) return;
        setLocations(result.locations.filter((location) => location.active));
        setRooms(result.rooms.filter((room) => room.active));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [mode]);
  const resourceFields = mode === "staff" ? { locationId: locationId || null, roomId: roomId || null, equipmentIds } : {};
  const [occurrences, setOccurrences] = useState(6);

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
    getProviderAvailability(providerId, date, { visitType, extraMinutes })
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
  }, [open, providerId, date, visitType, extraMinutes, availabilityVersion]);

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
      endsAt = new Date(start.getTime() + (customMinutes + extraMinutes) * 60_000).toISOString();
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
            ...(timeOnly ? {} : { providerId }),
            startsAt,
            endsAt,
            visitType,
            reason: reason.trim(),
            overrideWorkingHours: custom || undefined,
            addOnIds,
            ...resourceFields,
          })
        : repeat && mode === "staff"
          ? await bookSeries(startsAt, endsAt)
          : await createAppointment({
              patientId: mode === "staff" ? patientId : bookFor || undefined,
              providerId,
              startsAt,
              endsAt,
              visitType,
              reason: reason.trim() || undefined,
              overrideWorkingHours: custom || undefined,
              addOnIds: addOnIds.length ? addOnIds : undefined,
              ...resourceFields,
            });
      if (!saved) return;
      onSaved(saved);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The appointment could not be saved.");
      // A conflict usually means the slot was just taken: refresh availability.
      setAvailability(null);
      setSlot(null);
      setAvailabilityVersion((version) => version + 1);
    } finally {
      setSaving(false);
    }
  }

  /** Books the visit repeatedly; occurrences that clash are skipped and listed. */
  async function bookSeries(startsAt: string, endsAt: string) {
    const result = await createAppointmentSeries({
      patientId,
      providerId,
      startsAt,
      endsAt,
      visitType,
      reason: reason.trim() || undefined,
      overrideWorkingHours: custom || undefined,
      addOnIds: addOnIds.length ? addOnIds : undefined,
      ...resourceFields,
      frequency: repeat as "WEEKLY" | "BIWEEKLY" | "MONTHLY",
      occurrences,
    });
    if (!result.booked.length) {
      setError(`None of the visits could be booked: ${result.skipped[0]?.reason ?? "every time clashed."}`);
      return null;
    }
    if (result.skipped.length) {
      window.alert(
        `Booked ${result.booked.length} of ${occurrences} visits. These were skipped:\n` +
          result.skipped.map((row) => `• ${new Date(row.startsAt).toLocaleString()}: ${row.reason}`).join("\n"),
      );
    }
    return result.booked[0] as unknown as Parameters<typeof onSaved>[0];
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={reschedule ? "Reschedule appointment" : mode === "patient" ? "Book an appointment" : "New appointment"}
      description={
        reschedule
          ? `${reschedule.patient.firstName} ${reschedule.patient.lastName} · ${timeOnly ? "the hospital needs to confirm the new time." : "changing the time asks the patient to confirm again."}`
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

        {mode === "patient" && !reschedule && family?.self && family.members.length > 0 && (
          <div className="md:col-span-2">
            <Label htmlFor="booking-for">Who is this visit for?</Label>
            <select id="booking-for" className={fieldControlClass} value={bookFor} onChange={(event) => setBookFor(event.target.value)}>
              <option value="">Me ({family.self.name})</option>
              {family.members.map((member) => (
                <option key={member.id} value={member.id}>{member.name} · {member.relationshipLabel}</option>
              ))}
            </select>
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
          <select
            id="booking-type"
            className={fieldControlClass}
            value={visitType}
            disabled={timeOnly}
            onChange={(event) => {
              setVisitType(event.target.value as VisitType);
              setSlot(null);
              setAvailability(null);
            }}
          >
            {(visitTypeChoices.includes(visitType) ? visitTypeChoices : [visitType, ...visitTypeChoices]).map((type) => (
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
                {provider && <span className="font-normal text-ink-muted"> · {availability?.minutes ?? provider.defaultVisitMinutes}-minute visits</span>}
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

        {addOnChoices.length > 0 && (
          <fieldset className="md:col-span-2">
            <legend className="mb-1.5 block text-sm font-semibold text-ink">Add-on treatments <span className="font-normal text-ink-muted">(optional)</span></legend>
            <div className="flex flex-wrap gap-2">
              {addOnChoices.map((addOn) => (
                <label key={addOn.id} className="flex items-center gap-1.5 rounded-lg border border-line px-2 py-1 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={addOnIds.includes(addOn.id)}
                    onChange={(event) => {
                      setAddOnIds((current) => (event.target.checked ? [...current, addOn.id] : current.filter((id) => id !== addOn.id)));
                      setSlot(null);
                      setAvailability(null);
                    }}
                  />
                  {addOn.name}{addOn.minutes ? <span className="text-ink-muted"> +{addOn.minutes} min</span> : null}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {mode === "staff" && patientId && attendance && (attendance.noShowsLastYear > 0 || attendance.lateCancellations > 1) && (
          <div className="md:col-span-2">
            <Alert tone="warning">
              This patient missed {attendance.noShowsLastYear} visit{attendance.noShowsLastYear === 1 ? "" : "s"} in the last year
              {attendance.lateCancellations ? ` and cancelled late ${attendance.lateCancellations} time${attendance.lateCancellations === 1 ? "" : "s"}` : ""}. Consider a reminder call.
            </Alert>
          </div>
        )}

        <div className="md:col-span-2">
          <Label htmlFor="booking-reason">{mode === "patient" ? "What's the visit for? (optional)" : "Reason for visit"}</Label>
          <textarea
            id="booking-reason"
            rows={2}
            maxLength={500}
            className={fieldControlClass}
            placeholder={mode === "patient" ? "e.g. Follow-up on blood pressure" : "Chief complaint or purpose"}
            value={reason}
            disabled={timeOnly}
            onChange={(event) => setReason(event.target.value)}
          />
          {mode === "patient" && (
            <p className="mt-1.5 text-xs text-ink-muted">Don&apos;t include anything urgent here. For emergencies, call 911.</p>
          )}
        </div>

        {mode === "staff" && (locations.length > 0 || rooms.length > 0) && (
          <div className="md:col-span-2 grid gap-3 sm:grid-cols-3">
            {locations.length > 0 && (
              <div>
                <Label htmlFor="booking-location">Location</Label>
                <select id="booking-location" className={fieldControlClass} value={locationId} onChange={(event) => setLocationId(event.target.value)}>
                  <option value="">Not set</option>
                  {locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
                </select>
              </div>
            )}
            {rooms.some((room) => room.kind === "ROOM") && (
              <div>
                <Label htmlFor="booking-room">Room</Label>
                <select id="booking-room" className={fieldControlClass} value={roomId} onChange={(event) => setRoomId(event.target.value)}>
                  <option value="">No room</option>
                  {rooms.filter((room) => room.kind === "ROOM" && (!locationId || !room.locationId || room.locationId === locationId)).map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
                </select>
              </div>
            )}
            {rooms.some((room) => room.kind === "EQUIPMENT") && (
              <fieldset>
                <legend className="mb-1.5 block text-sm font-semibold text-ink">Equipment</legend>
                <div className="flex flex-wrap gap-2">
                  {rooms.filter((room) => room.kind === "EQUIPMENT" && (!locationId || !room.locationId || room.locationId === locationId)).map((room) => (
                    <label key={room.id} className="flex items-center gap-1.5 rounded-lg border border-line px-2 py-1 text-sm">
                      <input type="checkbox" checked={equipmentIds.includes(room.id)} onChange={(event) => setEquipmentIds((current) => (event.target.checked ? [...current, room.id] : current.filter((id) => id !== room.id)))} />
                      {room.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </div>
        )}

        {mode === "staff" && !reschedule && (
          <div className="md:col-span-2 grid gap-3 sm:grid-cols-[1fr_160px]">
            <div>
              <Label htmlFor="booking-repeat">Repeat</Label>
              <select id="booking-repeat" className={fieldControlClass} value={repeat} onChange={(event) => setRepeat(event.target.value as typeof repeat)}>
                <option value="">Doesn&apos;t repeat</option>
                <option value="WEEKLY">Every week</option>
                <option value="BIWEEKLY">Every two weeks</option>
                <option value="MONTHLY">Every month</option>
              </select>
            </div>
            {repeat && (
              <div>
                <Label htmlFor="booking-occurrences">Number of visits</Label>
                <input
                  id="booking-occurrences"
                  type="number"
                  min={2}
                  max={52}
                  className={fieldControlClass}
                  value={occurrences}
                  onChange={(event) => setOccurrences(Math.min(52, Math.max(2, Number(event.target.value) || 2)))}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {error && <div className="mt-5"><Alert tone="error">{error}</Alert></div>}
    </Dialog>
  );
}
