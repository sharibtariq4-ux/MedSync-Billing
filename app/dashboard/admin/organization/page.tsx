"use client";

import { useEffect, useState, type ReactNode, type SubmitEvent } from "react";
import Alert from "../../../components/ui/Alert";
import Button from "../../../components/ui/Button";
import Card from "../../../components/ui/Card";
import Spinner from "../../../components/ui/Spinner";
import TextField, { fieldControlClass } from "../../../components/ui/TextField";
import Toggle from "../../../components/ui/Toggle";
import {
  getOrganization,
  updateOrganization,
  type OrganizationPatch,
  type OrganizationSettings,
} from "../../../lib/api-client";
import { useAuth } from "../../../lib/auth/AuthProvider";
import { useSaveState } from "../../../lib/hooks/useSaveState";
import { formatDateTime } from "../../../lib/labels";
import AdminSectionPage from "../AdminSectionPage";

const US_ZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
  "America/Puerto_Rico",
];

type Form = {
  name: string;
  contactEmail: string;
  phone: string;
  streetAddress: string;
  city: string;
  region: string;
  postalCode: string;
  timezone: string;
  claimPrefix: string;
  billingNpi: string;
  taxId: string;
  allowPatientSelfRegistration: boolean;
};

function toForm(org: OrganizationSettings): Form {
  return {
    name: org.name,
    contactEmail: org.contactEmail ?? "",
    phone: org.phone ?? "",
    streetAddress: org.streetAddress ?? "",
    city: org.city ?? "",
    region: org.region ?? "",
    postalCode: org.postalCode ?? "",
    timezone: org.timezone,
    claimPrefix: org.claimPrefix,
    billingNpi: org.billingNpi ?? "",
    taxId: org.taxId ?? "",
    allowPatientSelfRegistration: org.allowPatientSelfRegistration,
  };
}

export default function OrganizationPage() {
  const [organization, setOrganization] = useState<OrganizationSettings | null>(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getOrganization()
      .then((result) => {
        if (!cancelled) setOrganization(result);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : "Organization settings could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AdminSectionPage
      title="Organization Settings"
      description="Your organization's details, scheduling time zone, claim numbering, billing identity and patient portal access."
    >
      {!organization && !loadError && (
        <p role="status" className="flex items-center gap-2 text-sm text-ink-muted">
          <Spinner size="sm" /> Loading organization settings…
        </p>
      )}
      {loadError && <Alert tone="error" title="Settings unavailable">{loadError}</Alert>}
      {organization && <OrganizationForm organization={organization} onSaved={setOrganization} />}
    </AdminSectionPage>
  );
}

function OrganizationForm({
  organization,
  onSaved,
}: {
  organization: OrganizationSettings;
  onSaved: (organization: OrganizationSettings) => void;
}) {
  const { updateUser } = useAuth();
  const [baseline, setBaseline] = useState<Form>(() => toForm(organization));
  const [form, setForm] = useState<Form>(baseline);
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const save = useSaveState("Organization settings saved.");
  const changes = (Object.keys(form) as Array<keyof Form>).filter((key) => form[key] !== baseline[key]);

  function set<K extends keyof Form>(key: K, value: Form[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
  }

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    if (form.name.trim().length < 2) nextErrors.name = "Enter the organization's name.";
    if (form.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contactEmail.trim())) {
      nextErrors.contactEmail = "Enter a valid email address, or leave it blank.";
    }
    if (!/^[A-Z0-9]{2,6}$/.test(form.claimPrefix)) nextErrors.claimPrefix = "Use 2–6 uppercase letters or numbers.";
    if (form.billingNpi && !/^\d{10}$/.test(form.billingNpi)) nextErrors.billingNpi = "The NPI is 10 digits.";
    if (form.taxId && !/^\d{2}-?\d{7}$/.test(form.taxId)) nextErrors.taxId = "Enter the tax ID as 12-3456789.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const patch = Object.fromEntries(changes.map((key) => [key, form[key]])) as OrganizationPatch;
    const saved = await save.run(() => updateOrganization(patch));
    if (!saved) return;
    onSaved(saved);
    const next = toForm(saved);
    setBaseline(next);
    setForm(next);
    updateUser((current) => ({
      ...current,
      organization: { ...current.organization, name: saved.name, timezone: saved.timezone },
    }));
  }

  return (
    <form noValidate onSubmit={onSubmit} className="space-y-6">
      <Card title="Organization profile" description="Shown to your team and on patient-facing pages.">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Organization name" maxLength={120} value={form.name} onChange={(e) => set("name", e.target.value)} error={errors.name} required />
          <TextField
            label="Practice code"
            value={organization.slug}
            readOnly
            disabled
            hint="Patients enter this to register online. It can't be changed, so printed instructions keep working."
          />
          <TextField label="Contact email" type="email" maxLength={254} value={form.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} error={errors.contactEmail} />
          <TextField label="Phone" type="tel" maxLength={40} value={form.phone} onChange={(e) => set("phone", e.target.value)} />
          <TextField className="sm:col-span-2" label="Street address" maxLength={200} value={form.streetAddress} onChange={(e) => set("streetAddress", e.target.value)} />
          <TextField label="City" maxLength={100} value={form.city} onChange={(e) => set("city", e.target.value)} />
          <div className="grid grid-cols-2 gap-5">
            <TextField label="State" maxLength={100} value={form.region} onChange={(e) => set("region", e.target.value)} />
            <TextField label="ZIP code" maxLength={20} value={form.postalCode} onChange={(e) => set("postalCode", e.target.value)} />
          </div>
        </div>
      </Card>

      <Card title="Operations" description="Defaults used for scheduling and billing.">
        <div className="grid gap-5 sm:grid-cols-3">
          <div>
            <label htmlFor="org-timezone" className="mb-1.5 block text-sm font-semibold text-ink">Time zone</label>
            <select id="org-timezone" className={fieldControlClass} value={form.timezone} onChange={(e) => set("timezone", e.target.value)}>
              {!US_ZONES.includes(form.timezone) && <option value={form.timezone}>{form.timezone}</option>}
              {US_ZONES.map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
            </select>
          </div>
          <TextField
            label="Claim number prefix"
            maxLength={6}
            value={form.claimPrefix}
            onChange={(e) => set("claimPrefix", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
            hint={`Claims will be numbered like ${form.claimPrefix || "MSC"}-000123.`}
            error={errors.claimPrefix}
          />
          <TextField label="Currency" value={`${organization.currency} — US dollar`} readOnly disabled hint="US healthcare billing uses USD." />
        </div>
      </Card>

      <Card title="Billing identity" description="Printed on every claim as the billing provider. Claims can't be approved until both are set.">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="Billing NPI (organization)"
            inputMode="numeric"
            maxLength={10}
            value={form.billingNpi}
            onChange={(e) => set("billingNpi", e.target.value.replace(/\D/g, ""))}
            hint="Type 2 NPI from NPPES. The check digit is verified."
            error={errors.billingNpi}
          />
          <TextField
            label="Tax ID (EIN)"
            maxLength={10}
            value={form.taxId}
            onChange={(e) => set("taxId", e.target.value.replace(/[^\d-]/g, ""))}
            hint="e.g. 12-3456789"
            error={errors.taxId}
          />
        </div>
      </Card>

      <Card title="Patient portal">
        <Toggle
          label="Allow patients to register online"
          description={`When on, anyone with the practice code "${organization.slug}" can create a patient portal account. Each self-registration creates a new chart for front-desk review. When off, patients join only by staff invitation.`}
          checked={form.allowPatientSelfRegistration}
          onChange={(checked) => set("allowPatientSelfRegistration", checked)}
        />
      </Card>

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface/95 px-5 py-3 shadow-lg backdrop-blur">
        <p className="mr-auto text-sm" role={save.status === "error" ? "alert" : "status"}>
          {save.status === "saved" ? <span className="font-medium text-emerald-600">{save.message}</span>
            : save.status === "error" ? <span className="font-medium text-red-600">{save.details.length > 1 ? save.details.join(" ") : save.message}</span>
              : changes.length ? <span className="text-ink-muted">{changes.length} unsaved {changes.length === 1 ? "change" : "changes"}</span>
                : <Meta>Last updated {formatDateTime(organization.updatedAt)}. Changes are recorded in the audit log.</Meta>}
        </p>
        <Button variant="ghost" size="sm" disabled={!changes.length || save.saving} onClick={() => setForm(baseline)}>Discard</Button>
        <Button type="submit" size="sm" loading={save.saving} loadingLabel="Saving…" disabled={!changes.length}>Save settings</Button>
      </div>
    </form>
  );
}

function Meta({ children }: { children: ReactNode }) {
  return <span className="text-ink-muted">{children}</span>;
}
