// Shared by several portals › Provider Schedules · route /dashboard/providers
// Page: The providers page: each doctor's profile and working hours. Doctors see only their own schedule.
"use client";

import { useEffect, useMemo, useState } from "react";
import { Clock, Link2, Mail, MapPin, Phone, Plus, ShieldCheck, Stethoscope } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import PhoneField, { phoneError } from "@/app/components/ui/PhoneField";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import {
  createProvider,
  linkProviderUser,
  listProviders,
  listUsers,
  setProviderLicenseVerification,
  updateProvider,
  type LicenseVerification,
  type OrgUser,
  type Provider,
  type ProviderAvailability,
  type ProviderInput,
} from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { LICENSE, personName, PROVIDER_AVAILABILITY_LABEL } from "@/app/lib/labels";
import { todayIn } from "@/app/lib/zoned-time";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import ScheduleDialog, { WEEK } from "@/app/_portals/Shared/ProviderSchedules/ScheduleDialog";

function hoursSummary(provider: Provider): string {
  const working = WEEK.filter((day) => provider.weeklySchedule[day].length);
  if (!working.length) return "No working hours set";
  const first = provider.weeklySchedule[working[0]];
  const same = working.every((day) => JSON.stringify(provider.weeklySchedule[day]) === JSON.stringify(first));
  const days = working.map((day) => day.slice(0, 3)).map((day) => day[0].toUpperCase() + day.slice(1));
  return same ? `${days.join(", ")} · ${first.map((w) => `${w.start}–${w.end}`).join(", ")}` : `${days.join(", ")} · varies by day`;
}

export default function ProvidersPage() {
  const { user, can } = useAuth();
  const manage = can("providers.manage");
  const isDoctor = user.role === "DOCTOR";
  const timeZone = user.organization.timezone;
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [doctors, setDoctors] = useState<OrgUser[]>([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Provider | "new" | null>(null);
  const [scheduling, setScheduling] = useState<Provider | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    listProviders()
      .then((list) => {
        if (!cancelled) setProviders(isDoctor ? list.filter((provider) => provider.id === user.provider?.id) : list);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Providers could not be loaded.");
      });
    if (can("users.manage")) {
      listUsers()
        .then((list) => {
          if (!cancelled) setDoctors(list.filter((account) => account.role === "DOCTOR" && account.status === "ACTIVE"));
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [can, isDoctor, user.provider?.id]);

  function replace(updated: Provider) {
    setProviders((current) => {
      if (!current) return [updated];
      return current.some((item) => item.id === updated.id)
        ? current.map((item) => (item.id === updated.id ? updated : item))
        : [...current, updated].sort((a, b) => a.fullName.localeCompare(b.fullName));
    });
  }

  return (
    <>
      <PageHeader
        title={isDoctor ? "My schedule & availability" : "Providers"}
        description={
          isDoctor
            ? "Your working hours decide which times patients and the front desk can book."
            : "Provider profiles, working hours, linked accounts and license verification."
        }
        actions={manage && <Button icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setEditing("new")}>Add provider</Button>}
      />

      {notice && <div className="mb-4"><Alert tone="success">{notice}</Alert></div>}
      {error && <Alert tone="error">{error}</Alert>}
      {!providers && !error && <p role="status" className="flex items-center gap-2 text-sm text-ink-muted"><Spinner size="sm" /> Loading providers…</p>}
      {isDoctor && providers && !providers.length && (
        <Alert tone="info" title="Your account isn't linked to a provider record">
          Ask your administrator to link your account on the Providers page. Your schedule appears here once it is.
        </Alert>
      )}
      {!isDoctor && providers && !providers.length && (
        <EmptyState
          title="No providers yet"
          description="Add your doctors and clinicians so appointments can be booked against their working hours."
          action={manage ? <Button size="sm" onClick={() => setEditing("new")}>Add provider</Button> : undefined}
        />
      )}

      {providers && providers.length > 0 && (
        <ul className="grid gap-4 lg:grid-cols-2">
          {providers.map((provider) => (
            <li key={provider.id}>
              <ProviderCard
                provider={provider}
                manage={manage}
                canEditSchedule={manage || (can("schedule.manage_own") && provider.id === user.provider?.id)}
                doctors={doctors.filter((doctor) => !doctor.providerProfile || doctor.providerProfile.id === provider.id)}
                onEdit={() => setEditing(provider)}
                onSchedule={() => setScheduling(provider)}
                onChanged={(updated, message) => {
                  replace(updated);
                  setNotice(message);
                }}
              />
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <ProviderForm
          provider={editing === "new" ? null : editing}
          colleagues={providers ?? []}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            replace(saved);
            setNotice(editing === "new" ? `${saved.fullName} added. Set their working hours next so patients can book.` : `${saved.fullName} updated.`);
            setEditing(null);
            if (editing === "new") setScheduling(saved);
          }}
        />
      )}
      {scheduling && (
        <ScheduleDialog
          provider={scheduling}
          timeZone={timeZone}
          today={todayIn(timeZone)}
          onClose={() => setScheduling(null)}
          onSaved={(saved) => {
            replace(saved);
            setNotice(`Working hours saved for ${saved.fullName}.`);
            setScheduling(null);
          }}
        />
      )}
    </>
  );
}

function ProviderCard({
  provider,
  manage,
  canEditSchedule,
  doctors,
  onEdit,
  onSchedule,
  onChanged,
}: {
  provider: Provider;
  manage: boolean;
  canEditSchedule: boolean;
  doctors: OrgUser[];
  onEdit: () => void;
  onSchedule: () => void;
  onChanged: (provider: Provider, message: string) => void;
}) {
  const availability = PROVIDER_AVAILABILITY_LABEL[provider.availability];
  const license = LICENSE[provider.licenseVerification];
  const [busy, setBusy] = useState<"link" | "license" | null>(null);
  const [error, setError] = useState("");
  const exceptions = Object.keys(provider.dateOverrides).length;

  async function run(kind: "link" | "license", action: () => Promise<Provider>, message: string) {
    setBusy(kind);
    setError("");
    try {
      onChanged(await action(), message);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "That change could not be saved.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <article className="flex h-full flex-col rounded-2xl border border-line bg-surface p-5 shadow-(--medsync-shadow)">
      <div className="flex items-start gap-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-teal/15 to-brand-blue/15 text-brand-blue">
          <Stethoscope className="size-6" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold text-ink">{provider.fullName}</h2>
          <p className="text-sm text-ink-muted">{provider.specialty}{provider.npi ? ` · NPI ${provider.npi}` : " · NPI not recorded"}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <StatusBadge tone={availability.tone}>{availability.label}</StatusBadge>
            <StatusBadge tone={license.tone}>License: {license.label}</StatusBadge>
          </div>
        </div>
      </div>

      <dl className="mt-4 grid gap-2 text-sm text-ink">
        <Row icon={<Clock className="size-4" />} label="Hours">{hoursSummary(provider)}{exceptions ? ` · ${exceptions} date ${exceptions === 1 ? "exception" : "exceptions"}` : ""}</Row>
        <Row icon={<Clock className="size-4" />} label="Visit length">{provider.defaultVisitMinutes} minutes</Row>
        {provider.location && <Row icon={<MapPin className="size-4" />} label="Location">{provider.location}</Row>}
        {provider.email && <Row icon={<Mail className="size-4" />} label="Email">{provider.email}</Row>}
        {provider.phone && <Row icon={<Phone className="size-4" />} label="Phone">{provider.phone}</Row>}
        <Row icon={<ShieldCheck className="size-4" />} label="License">
          {provider.licenseNumber ? `${provider.licenseNumber}${provider.licenseState ? ` (${provider.licenseState})` : ""}` : "Not recorded"}
        </Row>
        <Row icon={<Link2 className="size-4" />} label="Account">
          {provider.user ? `${personName(provider.user)} · ${provider.user.email}` : "No MedSync account linked"}
        </Row>
      </dl>

      {manage && (
        <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`link-${provider.id}`} className="mb-1 block text-xs font-semibold text-ink-muted">Linked doctor account</label>
            <select
              id={`link-${provider.id}`}
              className={`${fieldControlClass} py-2`}
              disabled={busy !== null}
              value={provider.user?.id ?? ""}
              onChange={(event) => {
                const userId = event.target.value || null;
                // Moving the link cuts the current doctor off from this schedule, their notes and their documentation queue.
                if (provider.user && provider.user.id !== userId) {
                  const next = doctors.find((doctor) => doctor.id === userId);
                  const confirmed = window.confirm(
                    `${personName(provider.user)} (${provider.user.email}) will no longer be linked to ${provider.fullName}. ` +
                      `They'll lose access to this schedule, their visit notes and their documentation queue` +
                      (next ? `, and ${personName(next)} will get them instead.` : ".") +
                      "\n\nContinue?",
                  );
                  if (!confirmed) {
                    event.target.value = provider.user.id;
                    return;
                  }
                }
                void run("link", () => linkProviderUser(provider.id, userId), userId ? `${provider.fullName} linked to a doctor account.` : `${provider.fullName} unlinked.`);
              }}
            >
              <option value="">Not linked</option>
              {doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{personName(doctor)} · {doctor.email}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`license-${provider.id}`} className="mb-1 block text-xs font-semibold text-ink-muted">License verification</label>
            <select
              id={`license-${provider.id}`}
              className={`${fieldControlClass} py-2`}
              disabled={busy !== null}
              value={provider.licenseVerification}
              onChange={(event) => {
                const status = event.target.value as LicenseVerification;
                void run("license", () => setProviderLicenseVerification(provider.id, status), `License status for ${provider.fullName} set to "${LICENSE[status].label}". Recorded in the audit log.`);
              }}
            >
              {(Object.keys(LICENSE) as LicenseVerification[]).map((status) => <option key={status} value={status}>{LICENSE[status].label}</option>)}
            </select>
          </div>
          <p className="text-xs text-ink-muted sm:col-span-2">
            Set &ldquo;Verified&rdquo; only after checking the license with the state medical board. Your name is recorded as the verifier.
          </p>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600">{error}</p>}

      {(manage || canEditSchedule) && (
        <div className="mt-auto flex flex-wrap gap-2 pt-4">
          {canEditSchedule && <Button size="sm" variant="secondary" onClick={onSchedule}>Working hours</Button>}
          {manage && <Button size="sm" variant="ghost" onClick={onEdit}>Edit details</Button>}
        </div>
      )}
    </article>
  );
}

function Row({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <span aria-hidden="true" className="mt-0.5 text-ink-muted">{icon}</span>
      <dt className="sr-only">{label}</dt>
      <dd className="min-w-0 wrap-break-word">{children}</dd>
    </div>
  );
}

type FormState = Required<Omit<ProviderInput, "defaultVisitMinutes" | "availability">> & { defaultVisitMinutes: number; availability: ProviderAvailability };

function ProviderForm({ provider, colleagues, onClose, onSaved }: { provider: Provider | null; colleagues: Provider[]; onClose: () => void; onSaved: (provider: Provider) => void }) {
  const initial = useMemo<FormState>(() => ({
    fullName: provider?.fullName ?? "",
    specialty: provider?.specialty ?? "",
    npi: provider?.npi ?? "",
    email: provider?.email ?? "",
    phone: provider?.phone ?? "",
    availability: provider?.availability ?? "AVAILABLE",
    defaultVisitMinutes: provider?.defaultVisitMinutes ?? 30,
    location: provider?.location ?? "",
    qualifications: provider?.qualifications ?? "",
    licenseNumber: provider?.licenseNumber ?? "",
    licenseState: provider?.licenseState ?? "",
    supervisorProviderId: provider?.supervisorProviderId ?? "",
    taxonomyCode: provider?.taxonomyCode ?? "",
  }), [provider]);
  const [form, setForm] = useState<FormState>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((current) => ({ ...current, [key]: value }));
  const licenseChanged = Boolean(provider) && (form.licenseNumber !== initial.licenseNumber || form.licenseState !== initial.licenseState);

  async function submit() {
    setError("");
    if (form.fullName.trim().length < 2) return setError("Enter the provider's full name.");
    if (form.specialty.trim().length < 2) return setError("Enter a specialty.");
    if (form.npi && !/^\d{10}$/.test(form.npi)) return setError("NPI must be 10 digits.");
    if (form.taxonomyCode && !/^[0-9]{3}[0-9A-Z]{6}X$/.test(form.taxonomyCode)) return setError("A taxonomy code is 10 characters ending in X, like 207Q00000X.");
    setSaving(true);
    try {
      const changed = provider
        ? (Object.fromEntries(Object.entries(form).filter(([key, value]) => value !== initial[key as keyof FormState])) as ProviderInput)
        : form;
      // A supervisor is chosen after the provider exists.
      const createInput: ProviderInput = { ...form };
      delete createInput.supervisorProviderId;
      onSaved(provider ? await updateProvider(provider.id, changed) : await createProvider(createInput));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The provider could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      title={provider ? `Edit ${provider.fullName}` : "Add provider"}
      description="NPI numbers are checked against the national check-digit rule."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void submit()} loading={saving} loadingLabel="Saving…">{provider ? "Save changes" : "Add provider"}</Button>
        </>
      }
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Full name" data-autofocus maxLength={120} placeholder="Dr. Jane Smith" value={form.fullName} onChange={(e) => set("fullName", e.target.value)} required />
        <TextField label="Specialty" maxLength={120} placeholder="Family Medicine" value={form.specialty} onChange={(e) => set("specialty", e.target.value)} required />
        <TextField label="NPI" inputMode="numeric" maxLength={10} value={form.npi} onChange={(e) => set("npi", e.target.value.replace(/\D/g, ""))} hint="10-digit National Provider Identifier." />
        <TextField label="Taxonomy code" maxLength={10} placeholder="207Q00000X" value={form.taxonomyCode} onChange={(e) => set("taxonomyCode", e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, ""))} hint="From the provider's NPPES record. Sent on claims; many payers require it." />
        <div>
          <label htmlFor="provider-availability" className="mb-1.5 block text-sm font-semibold text-ink">Booking status</label>
          <select id="provider-availability" className={fieldControlClass} value={form.availability} onChange={(e) => set("availability", e.target.value as ProviderAvailability)}>
            {(Object.keys(PROVIDER_AVAILABILITY_LABEL) as ProviderAvailability[]).map((status) => (
              <option key={status} value={status}>{PROVIDER_AVAILABILITY_LABEL[status].label}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="provider-length" className="mb-1.5 block text-sm font-semibold text-ink">Default visit length</label>
          <select id="provider-length" className={fieldControlClass} value={form.defaultVisitMinutes} onChange={(e) => set("defaultVisitMinutes", Number(e.target.value))}>
            {[10, 15, 20, 30, 40, 45, 60].map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
          </select>
        </div>
        <TextField label="Location" maxLength={120} placeholder="Suite 200" value={form.location} onChange={(e) => set("location", e.target.value)} />
        <TextField label="Email" type="email" maxLength={254} value={form.email} onChange={(e) => set("email", e.target.value)} />
        <PhoneField label="Phone" value={form.phone} autoComplete="off" onChange={(value) => set("phone", value)} error={form.phone.startsWith("+") ? phoneError(form.phone) : undefined} />
        <TextField label="License number" maxLength={40} value={form.licenseNumber} onChange={(e) => set("licenseNumber", e.target.value)} />
        <TextField label="License state" maxLength={2} placeholder="TX" value={form.licenseState} onChange={(e) => set("licenseState", e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} />
        <div className="sm:col-span-2">
          <label htmlFor="provider-qualifications" className="mb-1.5 block text-sm font-semibold text-ink">Qualifications</label>
          <textarea id="provider-qualifications" rows={2} maxLength={500} className={fieldControlClass} value={form.qualifications} onChange={(e) => set("qualifications", e.target.value)} />
        </div>
      </div>
      {provider && (
        <div className="mt-5">
          <label htmlFor="provider-supervisor" className="mb-1.5 block text-sm font-semibold text-ink">Supervising provider</label>
          <select id="provider-supervisor" className={fieldControlClass} value={form.supervisorProviderId} onChange={(e) => set("supervisorProviderId", e.target.value)}>
            <option value="">None: signs their own notes</option>
            {colleagues
              .filter((colleague) => colleague.id !== provider.id && colleague.user)
              .map((colleague) => <option key={colleague.id} value={colleague.id}>{colleague.fullName}</option>)}
          </select>
          <p className="mt-1 text-xs text-ink-muted">For students, residents or associates: every note they sign waits for this provider&apos;s co-signature before it goes to billing.</p>
        </div>
      )}
      {licenseChanged && <div className="mt-4"><Alert tone="warning">Saving a changed license resets its verification status to &ldquo;Not verified&rdquo;.</Alert></div>}
      {error && <div className="mt-4"><Alert tone="error">{error}</Alert></div>}
    </Dialog>
  );
}
