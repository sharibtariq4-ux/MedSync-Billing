// Receptionist portal › Patient QR Code · route /dashboard/patient-qr
// Page: The "Generate Patient QR Code" page. The patient scans it to join this hospital with the right doctor and appointment.
"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, IdCard, Printer, QrCode, Share2, UserPlus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { createPatientId, createPatientQr, type PatientQr } from "@/app/lib/accounts-client";
import PhoneField, { phoneError } from "@/app/components/ui/PhoneField";
import {
  getProviderAvailability,
  listAppointments,
  listBookableProviders,
  listPatientsFromApi,
  type ApiPatientRecord,
  type Appointment,
  type Availability,
  type BookableProvider,
} from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { Localized, useT } from "@/app/lib/language";
import { formatDateTimeIn, todayIn } from "@/app/lib/zoned-time";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import ShareIdButtons, { LockedButton, useFeature } from "@/app/_portals/Shared/components/ShareIdButtons";
import QueueLinkCard, { PhoneWarning } from "@/app/_portals/Shared/components/QueueLinkCard";
import { createQueueLink, type QueueLink } from "@/app/lib/frontdesk-client";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");
type Visit = "existing" | "new" | "none";

export default function PatientQrPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>}>
      <Localized><PatientQrMaker /></Localized>
    </Suspense>
  );
}

/** Makes a private QR code for a patient. It links them to the hospital, doctor and appointment. */
function PatientQrMaker() {
  const t = useT();
  const { user } = useAuth();
  const timeZone = user.organization.timezone;
  const requested = useSearchParams().get("patient") ?? "";
  const [patients, setPatients] = useState<ApiPatientRecord[] | null>(null);
  const [providers, setProviders] = useState<BookableProvider[]>([]);
  const [q, setQ] = useState("");
  const [patientId, setPatientId] = useState(requested);
  const [choice, setChoice] = useState<Visit>("new");
  const [visits, setVisits] = useState<{ patientId: string; rows: Appointment[] } | null>(null);
  const [visitId, setVisitId] = useState("");
  const [providerId, setProviderId] = useState("");
  const [date, setDate] = useState(todayIn(timeZone));
  const [times, setTimes] = useState<{ key: string; result: Availability } | null>(null);
  const [slot, setSlot] = useState("");
  const [busy, setBusy] = useState(false);
  const canQr = useFeature("QR_CODES");
  const [error, setError] = useState("");
  const [qr, setQr] = useState<PatientQr | null>(null);
  const [newId, setNewId] = useState<{ firstName: string; lastName: string; phone: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listPatientsFromApi(), listBookableProviders()])
      .then(([people, doctors]) => {
        if (cancelled) return;
        setPatients(people.filter((person) => person.status === "ACTIVE"));
        setProviders(doctors);
      })
      .catch((loadError: unknown) => !cancelled && setError(messageOf(loadError)));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!patientId) return;
    let cancelled = false;
    listAppointments({ patientId, from: new Date().toISOString(), status: ["SCHEDULED", "CONFIRMED"] })
      .then((rows) => !cancelled && setVisits({ patientId, rows }))
      .catch((loadError: unknown) => !cancelled && setError(messageOf(loadError)));
    return () => {
      cancelled = true;
    };
  }, [patientId]);

  const timesKey = `${providerId}/${date}`;
  useEffect(() => {
    if (!providerId || !date) return;
    let cancelled = false;
    getProviderAvailability(providerId, date, { visitType: "NEW_PATIENT" })
      .then((result) => !cancelled && setTimes({ key: `${providerId}/${date}`, result }))
      .catch((loadError: unknown) => !cancelled && setError(messageOf(loadError)));
    return () => {
      cancelled = true;
    };
  }, [providerId, date]);

  const patient = patients?.find((row) => row.id === patientId) ?? null;
  const patientVisits = visits?.patientId === patientId ? visits.rows : [];
  const available = times?.key === timesKey ? times.result : null;
  const matches = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return [];
    return (patients ?? []).filter((row) => `${row.firstName} ${row.lastName} ${row.memberCode ?? ""} ${row.phone ?? ""}`.toLowerCase().includes(term)).slice(0, 8);
  }, [patients, q]);

  const ready = Boolean(patient) && (choice === "none" || (choice === "existing" ? visitId : providerId && slot));
  const noTimes = choice === "new" && Boolean(providerId && available && !available.slots.length);
  // Says what's still needed, so a grey button never looks broken.
  const missing = ready ? "" :
    !patient ? "Choose the patient first (step 1)."
    : choice === "existing" ? (patientVisits.length ? "Choose the appointment." : "This patient has no upcoming appointments. Choose Book a new appointment, or No appointment.")
    : !providers.length ? "No doctor can take bookings yet. Choose No appointment to make the QR code now."
    : !providerId ? "Choose a doctor."
    : noTimes ? "No free times on this day. Try another date, or choose No appointment."
    : "Choose a time.";

  /** The day after the chosen date (dates are YYYY-MM-DD in the hospital's time zone). */
  function nextDay() {
    const day = new Date(`${date}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() + 1);
    setDate(day.toISOString().slice(0, 10));
    setSlot("");
  }

  async function generate() {
    setBusy(true);
    setError("");
    try {
      setQr(await createPatientQr({
        patientId,
        ...(choice === "existing" ? { appointmentId: visitId } : choice === "new" ? { providerId, startsAt: slot, visitType: "NEW_PATIENT" } : {}),
      }));
    } catch (createError) {
      setError(messageOf(createError));
      // The time may have just been taken, so show the current ones.
      if (choice === "new") {
        setSlot("");
        getProviderAvailability(providerId, date, { visitType: "NEW_PATIENT" }).then((result) => setTimes({ key: timesKey, result })).catch(() => undefined);
      }
    } finally {
      setBusy(false);
    }
  }

  /** A new chart with only an ID (name and phone are optional), then picked for the QR code. */
  async function makePatientId() {
    if (!newId) return;
    const phoneProblem = newId.phone ? phoneError(newId.phone) : undefined;
    if (phoneProblem) return setError(phoneProblem);
    setBusy(true);
    setError("");
    try {
      const made = await createPatientId({
        firstName: newId.firstName.trim() || undefined, lastName: newId.lastName.trim() || undefined, phone: newId.phone || undefined,
      });
      setPatients((await listPatientsFromApi()).filter((person) => person.status === "ACTIVE"));
      setPatientId(made.id);
      setNewId(null);
    } catch (createError) {
      setError(messageOf(createError));
    } finally {
      setBusy(false);
    }
  }

  if (qr) {
    return <QrCard qr={qr} timeZone={timeZone} onAgain={() => { setQr(null); setPatientId(""); setVisitId(""); setSlot(""); setQ(""); }} />;
  }

  return (
    <>
      <PageHeader
        eyebrow={user.organization.name}
        title={t("Generate Patient QR Code")}
        description={t("The patient scans it to join this hospital with the right doctor and appointment.")}
        actions={
          <Link href="/dashboard/patients?add=1" className="inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-muted">
            <UserPlus className="size-4" aria-hidden="true" /> {t("Add New Patient")}
          </Link>
        }
      />
      {error && <div className="mb-4"><Alert tone="error">{t(error)}</Alert></div>}
      <div className="max-w-3xl space-y-5">
        <Card title={t("1. Patient")}>
          {patient ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-semibold text-ink" dir="auto">{patient.firstName} {patient.lastName} <span className="font-mono text-sm font-normal text-ink-muted" dir="ltr">{patient.memberCode}</span></p>
              <Button size="sm" variant="secondary" onClick={() => { setPatientId(""); setVisitId(""); }}>{t("Change")}</Button>
            </div>
          ) : !patients ? !error && <div className="text-brand-blue"><Spinner label={t("Patients")} /></div> : (
            <>
              <TextField label={t("Search by name, ID or phone")} value={q} maxLength={80} autoComplete="off" onChange={(event) => setQ(event.target.value)} />
              {q.trim() && (
                <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
                  {!matches.length && <li className="p-3 text-sm text-ink-muted">{t("No patients found. Add the patient first, or create a Patient ID below.")}</li>}
                  {matches.map((row) => (
                    <li key={row.id}>
                      <button type="button" onClick={() => { setPatientId(row.id); setVisitId(""); }} className="flex w-full justify-between gap-3 p-3 text-start text-sm hover:bg-surface-muted">
                        <span className="font-semibold text-ink" dir="auto">{row.firstName} {row.lastName}</span>
                        <span className="font-mono text-ink-muted" dir="ltr">{row.memberCode}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {newId ? (
                <div className="mt-4 space-y-3 rounded-xl border border-line p-4">
                  <p className="text-sm text-ink-muted">{t("Name and phone are optional. The patient fills in the rest when they sign up.")}</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField label={t("First name (optional)")} maxLength={80} value={newId.firstName} onChange={(event) => setNewId({ ...newId, firstName: event.target.value })} />
                    <TextField label={t("Last name (optional)")} maxLength={80} value={newId.lastName} onChange={(event) => setNewId({ ...newId, lastName: event.target.value })} />
                  </div>
                  <PhoneField label={t("Phone (optional)")} value={newId.phone} onChange={(phone) => setNewId({ ...newId, phone })} autoComplete="off" />
                  <div className="flex gap-2">
                    <Button loading={busy} onClick={() => void makePatientId()}>{t("Create Patient ID")}</Button>
                    <Button variant="ghost" disabled={busy} onClick={() => setNewId(null)}>{t("Cancel")}</Button>
                  </div>
                </div>
              ) : (
                <Button className="mt-4" variant="secondary" icon={<IdCard className="size-4" aria-hidden="true" />} onClick={() => setNewId({ firstName: "", lastName: "", phone: "" })}>{t("Create Patient ID")}</Button>
              )}
            </>
          )}
          {patient?.hasPortalAccount && <p className="mt-3 text-sm text-ink-muted">{t("This patient already has an account. They can scan the code under My Hospitals.")}</p>}
        </Card>

        <Card title={t("2. Doctor and time")} description={`${t("Hospital")}: ${user.organization.name}`}>
          <div className="space-y-4">
            <fieldset className="flex flex-wrap gap-2">
              <legend className="sr-only">{t("2. Doctor and time")}</legend>
              {([["new", "Book a new appointment"], ["existing", "Use an existing appointment"], ["none", "No appointment"]] as const).map(([key, label]) => (
                <label key={key} className={`cursor-pointer rounded-xl border px-4 py-2.5 text-sm font-semibold has-focus-visible:ring-2 has-focus-visible:ring-brand-blue ${choice === key ? "border-brand-blue bg-brand-blue/10 text-brand-blue" : "border-line text-ink-muted"}`}>
                  <input type="radio" name="visit" className="sr-only" checked={choice === key} onChange={() => setChoice(key)} />
                  {t(label)}
                </label>
              ))}
            </fieldset>
            {choice === "existing" && (
              <label className="block text-sm font-semibold text-ink">
                {t("Appointment")}
                <select className={`${fieldControlClass} mt-1.5`} value={visitId} disabled={!patient} onChange={(event) => setVisitId(event.target.value)}>
                  <option value="">{patient && !patientVisits.length ? t("No upcoming appointments") : t("Choose")}</option>
                  {patientVisits.map((visit) => <option key={visit.id} value={visit.id}>{visit.provider.fullName} · {formatDateTimeIn(visit.startsAt, timeZone)}</option>)}
                </select>
              </label>
            )}
            {choice === "new" && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-semibold text-ink">
                    {t("Doctor")}
                    <select className={`${fieldControlClass} mt-1.5`} value={providerId} onChange={(event) => { setProviderId(event.target.value); setSlot(""); }}>
                      <option value="">{t("Choose")}</option>
                      {providers.map((row) => <option key={row.id} value={row.id}>{row.fullName} · {row.specialty}</option>)}
                    </select>
                  </label>
                  <TextField label={t("Date")} type="date" min={todayIn(timeZone)} value={date} onChange={(event) => { setDate(event.target.value); setSlot(""); }} />
                </div>
                {providerId && date && (!available ? !error && <div className="text-brand-blue"><Spinner label={t("Time")} /></div>
                  : !available.slots.length ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="text-sm text-ink-muted">{available.unavailableReason ?? t("No free times on this day.")}</p>
                      <Button size="sm" variant="secondary" onClick={nextDay}>{t("Try the next day")}</Button>
                    </div>
                  )
                    : (
                      <div role="group" aria-label={t("Time")} className="flex flex-wrap gap-2" dir="ltr">
                        {available.slots.map((row) => (
                          <button key={row.startsAt} type="button" aria-pressed={slot === row.startsAt} onClick={() => setSlot(row.startsAt)}
                            className={`rounded-xl border px-3 py-2 text-sm font-semibold ${slot === row.startsAt ? "border-brand-blue bg-brand-blue/10 text-brand-blue" : "border-line text-ink"}`}>
                            {row.time}
                          </button>
                        ))}
                      </div>
                    ))}
              </>
            )}
          </div>
        </Card>
        {canQr
          ? (
            <div className="space-y-2">
              <Button size="lg" icon={<QrCode className="size-5" aria-hidden="true" />} loading={busy} disabled={!ready} onClick={() => void generate()}>{t("Generate QR code")}</Button>
              {missing && <p className="text-sm text-ink-muted" role="status" data-qr-missing>{t(missing)}</p>}
            </div>
          )
          : <div className="space-y-2"><LockedButton size="md">{t("Generate QR code")}</LockedButton><p className="text-sm text-ink-muted">{t("Patient QR codes aren't in your hospital's plan. Upgrade your plan to use them.")}</p></div>}
        <WaitingListQr patientId={patient?.id ?? null} />
      </div>
    </>
  );
}

/** A second kind of code: joins today's waiting list (for this patient, or a poster for anyone). */
function WaitingListQr({ patientId }: { patientId: string | null }) {
  const t = useT();
  const [invite, setInvite] = useState<QueueLink | null>(null);
  const [busy, setBusy] = useState<"" | "patient" | "hospital">("");
  const [error, setError] = useState("");

  async function make(kind: "patient" | "hospital") {
    setBusy(kind);
    setError("");
    try {
      setInvite(await createQueueLink(kind === "patient" ? patientId : null));
    } catch (makeError) {
      setError(messageOf(makeError));
    } finally {
      setBusy("");
    }
  }

  return (
    <Card
      title={t("Waiting-list QR code")}
      description={t("The patient scans it, confirms their last name, date of birth and patient ID, and joins today's queue. They see their place in the line on their phone.")}
    >
      {error && <div className="mb-3"><Alert tone="error">{t(error)}</Alert></div>}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" icon={<QrCode className="size-4" aria-hidden="true" />} disabled={!patientId} loading={busy === "patient"} onClick={() => void make("patient")}>{t("For this patient (today)")}</Button>
        <Button variant="secondary" icon={<QrCode className="size-4" aria-hidden="true" />} loading={busy === "hospital"} onClick={() => void make("hospital")}>{t("For any patient (poster)")}</Button>
        <Link href="/dashboard/queue" className="inline-flex h-11 items-center px-2 text-sm font-semibold text-brand-blue">{t("Open the waiting list")}</Link>
      </div>
      {invite && <div className="mt-5"><QueueLinkCard invite={invite} /></div>}
    </Card>
  );
}

function QrCard({ qr, timeZone, onAgain }: { qr: PatientQr; timeZone: string; onAgain: () => void }) {
  const t = useT();
  const [error, setError] = useState("");

  async function share() {
    setError("");
    try {
      const blob = await (await fetch(qr.qrDataUrl)).blob();
      const file = new File([blob], `${qr.patient.memberCode ?? "patient"}-qr.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: qr.hospital.name });
      else if (navigator.share) await navigator.share({ title: qr.hospital.name, text: qr.code, url: qr.link });
      else setError(t("This browser can't share. Download the picture instead."));
    } catch (shareError) {
      // Closing the share window isn't an error.
      if (!(shareError instanceof DOMException && shareError.name === "AbortError")) setError(t("Sharing didn't work. Download the picture instead."));
    }
  }

  return (
    <div className="mx-auto max-w-md text-center">
      {qr.phoneReady === false && <div className="mb-4 text-start print:hidden"><PhoneWarning /></div>}
      <div className="rounded-3xl border border-line bg-white p-6 text-slate-900">
        <p className="text-lg font-bold" dir="auto">{qr.hospital.name}</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- A generated picture that's already in the page. */}
        <img src={qr.qrDataUrl} alt={t("Patient QR code")} className="mx-auto my-4 size-64" />
        <p className="font-mono text-lg font-bold" dir="ltr">{qr.code}</p>
        <p className="mt-3 font-semibold" dir="auto">{qr.patient.name}</p>
        <p className="font-mono text-sm" dir="ltr">{qr.patient.memberCode}</p>
        {qr.appointment && (
          <div className="mt-3 border-t border-slate-200 pt-3 text-sm">
            <p dir="auto">{qr.appointment.doctor}</p>
            <p dir="ltr">{formatDateTimeIn(qr.appointment.startsAt, timeZone)}</p>
            <p className="mt-1 break-all font-mono text-xs" dir="ltr">{qr.appointment.code}</p>
          </div>
        )}
        <p className="mt-3 text-xs text-slate-600">{t("Works once, until")} <span dir="ltr">{formatDateTimeIn(qr.expiresAt, timeZone)}</span></p>
      </div>
      <div className="print:hidden">
        <p className="mt-4 text-sm text-ink-muted">{t("Give this only to the patient. Anyone who has it can open their record. A new code replaces this one.")}</p>
        {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
        <div className="mt-5 grid gap-2 sm:grid-cols-3">
          <a href={qr.qrDataUrl} download={`${qr.patient.memberCode ?? "patient"}-qr.png`} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-muted">
            <Download className="size-4" aria-hidden="true" /> {t("Download")}
          </a>
          <Button variant="secondary" icon={<Printer className="size-4" aria-hidden="true" />} onClick={() => window.print()}>{t("Print")}</Button>
          <Button variant="secondary" icon={<Share2 className="size-4" aria-hidden="true" />} onClick={() => void share()}>{t("Share")}</Button>
        </div>
        {qr.patient.memberCode && (
          <div className="mt-3 flex justify-center">
            <ShareIdButtons code={qr.patient.memberCode} link={qr.link} size="md" />
          </div>
        )}
        <Button fullWidth className="mt-3" onClick={onAgain}>{t("Make another")}</Button>
      </div>
    </div>
  );
}
