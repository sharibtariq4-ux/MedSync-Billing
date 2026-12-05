"use client";

import { useEffect, useState, type ReactNode, type SubmitEvent } from "react";
import Alert from "../../../components/ui/Alert";
import Button from "../../../components/ui/Button";
import Card from "../../../components/ui/Card";
import Spinner from "../../../components/ui/Spinner";
import PhoneField, { phoneError } from "../../../components/ui/PhoneField";
import TextField, { fieldControlClass } from "../../../components/ui/TextField";
import Toggle from "../../../components/ui/Toggle";
import {
  getOrganization,
  regenerateJoinCode,
  updateOrganization,
  type OrganizationPatch,
  type OrganizationSettings,
} from "../../../lib/api-client";
import { useAuth } from "../../../lib/auth/AuthProvider";
import { useSaveState } from "../../../lib/hooks/useSaveState";
import { formatDateTime } from "../../../lib/labels";
import ExchangeRateCard from "../../components/ExchangeRateCard";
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
  currency: string;
  claimPrefix: string;
  billingNpi: string;
  billingTaxonomyCode: string;
  taxId: string;
  allowPatientSelfRegistration: boolean;
  requireTwoFactor: boolean;
  telehealthBaseUrl: string;
  reviewRequestsEnabled: boolean;
  publicReviewUrl: string;
  hospitalEmail: string;
  whatsappNumber: string;
  idExpiryDays: string;
  emailNewSignUps: boolean;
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
    currency: org.currency,
    claimPrefix: org.claimPrefix,
    billingNpi: org.billingNpi ?? "",
    billingTaxonomyCode: org.billingTaxonomyCode ?? "",
    taxId: org.taxId ?? "",
    allowPatientSelfRegistration: org.allowPatientSelfRegistration,
    requireTwoFactor: org.requireTwoFactor ?? false,
    telehealthBaseUrl: org.telehealthBaseUrl ?? "",
    reviewRequestsEnabled: org.reviewRequestsEnabled ?? false,
    publicReviewUrl: org.publicReviewUrl ?? "",
    hospitalEmail: org.hospitalEmail ?? "",
    whatsappNumber: org.whatsappNumber ?? "",
    idExpiryDays: String(org.idExpiryDays ?? 14),
    emailNewSignUps: org.emailNewSignUps ?? false,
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
      title="Hospital Settings"
      description="Your organization's details, scheduling time zone, claim numbering, billing identity and patient portal access."
    >
      {!organization && !loadError && (
        <p role="status" className="flex items-center gap-2 text-sm text-ink-muted">
          <Spinner size="sm" /> Loading organization settings…
        </p>
      )}
      {loadError && <Alert tone="error" title="Settings unavailable">{loadError}</Alert>}
      {organization && (
        <div className="space-y-6">
          <OrganizationForm organization={organization} onSaved={setOrganization} />
          <ExchangeRateCard key={organization.currency} />
        </div>
      )}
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
  const { updateUser, reload } = useAuth();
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
    if (form.billingTaxonomyCode && !/^[0-9]{3}[0-9A-Z]{6}X$/.test(form.billingTaxonomyCode)) nextErrors.billingTaxonomyCode = "10 characters ending in X, like 207Q00000X.";
    if (form.hospitalEmail.trim() !== baseline.hospitalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.hospitalEmail.trim())) nextErrors.hospitalEmail = "Enter a valid hospital email.";
    if (form.whatsappNumber.trim() !== baseline.whatsappNumber && form.whatsappNumber.trim() && !/^\+?[0-9][0-9 -]{6,19}$/.test(form.whatsappNumber.trim())) nextErrors.whatsappNumber = "Enter the WhatsApp number with the country code, such as +92 300 1234567.";
    if (!/^\d{1,3}$/.test(form.idExpiryDays) || Number(form.idExpiryDays) < 1 || Number(form.idExpiryDays) > 365) nextErrors.idExpiryDays = "Enter 1 to 365 days.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const patch = Object.fromEntries(changes.map((key) => [key, key === "idExpiryDays" ? Number(form.idExpiryDays) : key === "hospitalEmail" ? form.hospitalEmail.trim() : form[key]])) as OrganizationPatch;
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
    // Every amount on screen uses the currency, so read it again.
    if (patch.currency) await reload();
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
          <PhoneField label="Phone" value={form.phone} autoComplete="off" onChange={(value) => set("phone", value)} error={form.phone.startsWith("+") ? phoneError(form.phone) : undefined} />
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
          <label className="block text-sm font-semibold text-ink">
            Currency patients are charged in
            <select className={`${fieldControlClass} mt-1.5`} value={form.currency} onChange={(event) => set("currency", event.target.value)}>
              <option value="PKR">PKR: Pakistani rupee</option>
              <option value="USD">USD: US dollar</option>
            </select>
            <span className="mt-1.5 block text-xs font-normal leading-5 text-ink-muted">You can&apos;t change this after fees, prices, bills or payments have been saved. US insurance claim files work only with USD.</span>
          </label>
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
          <TextField
            label="Billing taxonomy code"
            maxLength={10}
            placeholder="207Q00000X"
            value={form.billingTaxonomyCode}
            onChange={(e) => set("billingTaxonomyCode", e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, ""))}
            hint="The practice's specialty code from NPPES (box 33b). Many payers, including Medicare, require it."
            error={errors.billingTaxonomyCode}
          />
        </div>
      </Card>

      <Card title="Security">
        <Toggle
          label="Require two-step sign-in for staff"
          description="Administrators, doctors, billing and front-desk staff must sign in with a code from an authenticator app as well as their password. Anyone without it is asked to set it up. Patients can turn it on for themselves."
          checked={form.requireTwoFactor}
          onChange={(checked) => set("requireTwoFactor", checked)}
        />
      </Card>

      <Card title="Video visits & patient ratings">
        <div className="space-y-4">
          <label className="block text-sm">
            <span className="mb-1.5 block font-semibold text-ink">Video visit server</span>
            <input
              className={fieldControlClass}
              placeholder="https://meet.jit.si (public, default)"
              value={form.telehealthBaseUrl}
              onChange={(event) => set("telehealthBaseUrl", event.target.value)}
            />
            <span className="mt-1 block text-xs text-ink-muted">
              Leave empty to use the free public Jitsi Meet server. For patient care, use a Jitsi server you host or one covered by a business associate agreement, and enter its https address here.
            </span>
          </label>
          <Toggle
            label="Ask patients to rate their visits"
            description="After a completed visit, patients with a portal account are asked for 1–5 stars and a comment. Turn on the “Ask patients to rate their visit” automation too."
            checked={form.reviewRequestsEnabled}
            onChange={(checked) => set("reviewRequestsEnabled", checked)}
          />
          <label className="block text-sm">
            <span className="mb-1.5 block font-semibold text-ink">Public review page (optional)</span>
            <input className={fieldControlClass} placeholder="https://g.page/r/…/review" value={form.publicReviewUrl} onChange={(event) => set("publicReviewUrl", event.target.value)} />
            <span className="mt-1 block text-xs text-ink-muted">Patients who give 4 or 5 stars are invited to also post a public review here. Ratings always stay private in MedSync.</span>
          </label>
        </div>
      </Card>

      <Card title="Hospital settings" description="People type the hospital email or the hospital code to sign up and to log in, together with their ID. Every sign-in is emailed to the hospital email.">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Hospital email" type="email" dir="ltr" maxLength={254} value={form.hospitalEmail} onChange={(e) => set("hospitalEmail", e.target.value)} error={errors.hospitalEmail} hint="Sign-in notices go here, and replies to IDs you send by email." />
          <TextField label="WhatsApp number" type="tel" dir="ltr" maxLength={20} value={form.whatsappNumber} onChange={(e) => set("whatsappNumber", e.target.value)} error={errors.whatsappNumber} placeholder="+92 300 1234567" hint="IDs and QR codes you send by WhatsApp go from this number." />
          <JoinCode initial={organization.joinCode ?? null} />
          <TextField label="New staff IDs work for (days)" inputMode="numeric" maxLength={3} value={form.idExpiryDays} onChange={(e) => set("idExpiryDays", e.target.value)} error={errors.idExpiryDays} hint="Unused IDs stop working after this. 14 days unless you change it." />
        </div>
        <div className="mt-5">
          <Toggle
            label="Email administrators about each new sign-up"
            description="A red number on Pending approvals always shows new sign-ups. When on, administrators also get an email."
            checked={form.emailNewSignUps}
            onChange={(checked) => set("emailNewSignUps", checked)}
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

/** The hospital code, and a button to make a new one if the old one was shared too widely. */
function JoinCode({ initial }: { initial: string | null }) {
  const [code, setCode] = useState(initial);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function regenerate() {
    setBusy(true);
    setError("");
    try {
      setCode((await regenerateJoinCode()).joinCode);
      setAsking(false);
      setNotice("New code saved. Staff and patients must use the new code to log in.");
    } catch (regenerateError) {
      setError(regenerateError instanceof Error ? regenerateError.message : "A new code couldn't be made.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold text-ink">Hospital code</p>
      <div className="flex items-center gap-3">
        <span className="font-mono text-lg font-bold text-brand-blue" dir="ltr">{code ?? "—"}</span>
        {!asking && <Button size="sm" variant="secondary" onClick={() => setAsking(true)}>Regenerate</Button>}
      </div>
      {asking && (
        <div className="mt-2 space-y-2 rounded-xl border border-line p-3 text-sm">
          <p className="font-semibold text-amber-700 dark:text-amber-400">Staff and patients must use the new code to log in.</p>
          <p className="text-ink">The old code stops working at once, for signing up and for logging in.</p>
          <div className="flex gap-2">
            <Button size="sm" variant="danger" loading={busy} onClick={() => void regenerate()}>Make a new code</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(false)}>Cancel</Button>
          </div>
        </div>
      )}
      {notice && <p className="mt-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400" role="status">{notice}</p>}
      {error && <p className="mt-1.5 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}
