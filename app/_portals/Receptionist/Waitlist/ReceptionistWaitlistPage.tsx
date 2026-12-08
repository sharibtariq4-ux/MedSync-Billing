// Receptionist portal › Waitlist · route /dashboard/waitlist
// Page: Patients waiting for an earlier appointment, longest-waiting first.
"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { listBookableProviders, listPatientsFromApi, type ApiPatientRecord, type BookableProvider } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDate, formatDateTime, VISIT_TYPE_LABEL } from "@/app/lib/labels";
import { addToWaitlist, listWaitlist, updateWaitlist, type WaitlistEntry } from "@/app/lib/records-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/**
 * Patients waiting for an earlier appointment, longest-waiting first. When a visit is
 * cancelled the front desk is notified of anyone who fits; offer them the slot here.
 */
export default function WaitlistPage() {
  const { can } = useAuth();
  const canWrite = can("appointments.write");
  const [entries, setEntries] = useState<WaitlistEntry[] | null>(null);
  const [providers, setProviders] = useState<BookableProvider[]>([]);
  const [adding, setAdding] = useState(false);
  const [offering, setOffering] = useState<WaitlistEntry | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listWaitlist(), listBookableProviders()])
      .then(([list, bookable]) => {
        if (cancelled) return;
        setEntries(list);
        setProviders(bookable);
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The waitlist could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function setStatus(entry: WaitlistEntry, status: WaitlistEntry["status"]) {
    try {
      await updateWaitlist(entry.id, { status });
      setReload((value) => value + 1);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "That didn't work.");
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Scheduling"
        title="Waitlist"
        description="Patients who want an earlier appointment. When someone cancels you're notified of anyone who fits the freed time."
        actions={canWrite ? <Button onClick={() => setAdding(true)} icon={<Plus className="size-4" aria-hidden="true" />}>Add patient</Button> : undefined}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      <Card>
        {!entries ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div>
        ) : !entries.length ? (
          <p className="text-sm text-ink-muted">No one is waiting.</p>
        ) : (
          <ul className="divide-y divide-line">
            {entries.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <Link href={`/dashboard/patients/${entry.patientId}`} className="font-semibold text-ink hover:text-brand-blue">
                    {entry.patient?.firstName} {entry.patient?.lastName}
                  </Link>
                  <span className="ml-2 text-xs text-ink-muted">{entry.patient?.phone ?? entry.patient?.email ?? ""}</span>
                  <p className="text-xs text-ink-muted">
                    {entry.providerName ?? "Any provider"}
                    {entry.visitType ? ` · ${VISIT_TYPE_LABEL[entry.visitType as keyof typeof VISIT_TYPE_LABEL] ?? entry.visitType}` : ""}
                    {entry.earliestDate || entry.latestDate ? ` · ${formatDate(entry.earliestDate, { utc: true })} – ${formatDate(entry.latestDate, { utc: true })}` : ""}
                    {entry.preferredTimes ? ` · ${entry.preferredTimes}` : ""} · waiting {entry.waitingDays ?? 0} day{entry.waitingDays === 1 ? "" : "s"}
                  </p>
                  {entry.notes && <p className="text-xs text-ink-muted">“{entry.notes}”</p>}
                  {entry.status === "OFFERED" && entry.offeredSlot && <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Offered {formatDateTime(entry.offeredSlot)}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge tone={entry.status === "OFFERED" ? "success" : "info"}>{entry.status === "OFFERED" ? "Offered" : "Waiting"}</StatusBadge>
                  {canWrite && (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => setOffering(entry)}>Offer a time</Button>
                      <Button size="sm" variant="ghost" onClick={() => setStatus(entry, "BOOKED")}>Booked</Button>
                      <Button size="sm" variant="ghost" onClick={() => setStatus(entry, "REMOVED")}>Remove</Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {adding && <AddDialog providers={providers} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); setReload((value) => value + 1); }} />}
      {offering && (
        <OfferDialog
          entry={offering}
          onClose={() => setOffering(null)}
          onSaved={() => {
            setOffering(null);
            setReload((value) => value + 1);
          }}
        />
      )}
    </>
  );
}

function AddDialog({ providers, onClose, onSaved }: { providers: BookableProvider[]; onClose: () => void; onSaved: () => void }) {
  const [patients, setPatients] = useState<ApiPatientRecord[]>([]);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState({ patientId: "", providerId: "", visitType: "", earliestDate: "", latestDate: "", preferredTimes: "", notes: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listPatientsFromApi().then((result) => !cancelled && setPatients(result)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    return patients.filter((patient) => !term || `${patient.firstName} ${patient.lastName}`.toLowerCase().includes(term)).slice(0, 6);
  }, [patients, search]);

  async function save() {
    setSaving(true);
    setError("");
    try {
      await addToWaitlist({
        patientId: form.patientId,
        providerId: form.providerId || null,
        visitType: form.visitType || null,
        earliestDate: form.earliestDate || null,
        latestDate: form.latestDate || null,
        preferredTimes: form.preferredTimes.trim() || null,
        notes: form.notes.trim() || null,
      });
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The patient couldn't be added.");
      setSaving(false);
    }
  }

  return (
    <Dialog open title="Add to the waitlist" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving} disabled={!form.patientId}>Add</Button></>}>
      <div className="space-y-3 text-sm">
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Patient" placeholder="Search by name" value={search} onChange={(event) => setSearch(event.target.value)} />
        <ul className="max-h-36 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {matches.map((patient) => (
            <li key={patient.id}>
              <button type="button" onClick={() => setForm({ ...form, patientId: patient.id })} className={`w-full px-3 py-2 text-left hover:bg-surface-muted ${form.patientId === patient.id ? "bg-brand-blue/10 font-semibold" : ""}`}>
                {patient.firstName} {patient.lastName}
              </button>
            </li>
          ))}
        </ul>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block font-semibold text-ink">Provider</span>
            <select className={fieldControlClass} value={form.providerId} onChange={(event) => setForm({ ...form, providerId: event.target.value })}>
              <option value="">Any provider</option>
              {providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.fullName}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold text-ink">Visit type</span>
            <select className={fieldControlClass} value={form.visitType} onChange={(event) => setForm({ ...form, visitType: event.target.value })}>
              <option value="">Any</option>
              {Object.entries(VISIT_TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <TextField label="From" type="date" value={form.earliestDate} onChange={(event) => setForm({ ...form, earliestDate: event.target.value })} />
          <TextField label="Until" type="date" value={form.latestDate} onChange={(event) => setForm({ ...form, latestDate: event.target.value })} />
        </div>
        <TextField label="Best times" placeholder="Mornings, Tue/Thu…" value={form.preferredTimes} maxLength={200} onChange={(event) => setForm({ ...form, preferredTimes: event.target.value })} />
        <TextField label="Notes" value={form.notes} maxLength={1000} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
      </div>
    </Dialog>
  );
}

function OfferDialog({ entry, onClose, onSaved }: { entry: WaitlistEntry; onClose: () => void; onSaved: () => void }) {
  const [slot, setSlot] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setSaving(true);
    setError("");
    try {
      await updateWaitlist(entry.id, { status: "OFFERED", offeredSlot: new Date(slot).toISOString() });
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The offer couldn't be saved.");
      setSaving(false);
    }
  }
  return (
    <Dialog
      open
      title={`Offer a time to ${entry.patient?.firstName ?? "the patient"}`}
      description="They're notified in the portal. Book the appointment once they accept, then mark them booked."
      onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving} disabled={!slot}>Send offer</Button></>}
    >
      {error && <div className="mb-3"><Alert tone="error">{error}</Alert></div>}
      <TextField label="Date and time" type="datetime-local" value={slot} onChange={(event) => setSlot(event.target.value)} />
    </Dialog>
  );
}
