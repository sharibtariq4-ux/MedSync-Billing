// Shared by several portals › Account › Profile · route /dashboard/profile
// Page: The "My Profile" page. Your personal details and how you appear across MedSync.
"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode, type SubmitEvent } from "react";
import { Building2, CalendarDays, FolderHeart, KeyRound, Settings, ShieldCheck } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import PhoneField, { phoneError } from "@/app/components/ui/PhoneField";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { getMyProfile, updateMyProfile, type MyProfile, type ProfilePatch } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { useSaveState } from "@/app/lib/hooks/useSaveState";
import { ELIGIBILITY, formatDate, formatDateTime, LICENSE, PERMISSION_GROUPS } from "@/app/lib/labels";
import { ROLE_LABELS } from "@/app/lib/roles";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import SignInQrPanel from "@/app/components/auth/SignInQrPanel";
import AvatarUploader from "@/app/_portals/Shared/Account/Profile/AvatarUploader";
import MyDetailsCard from "@/app/_portals/Shared/Account/Profile/MyDetailsCard";

type Values = Record<string, string>;

/** Only fields whose value changed are sent, so untouched fields are never overwritten. */
function changedFields(initial: Values, current: Values): Values {
  return Object.fromEntries(Object.entries(current).filter(([key, value]) => value !== initial[key]));
}

function useFormValues(initial: Values) {
  const [values, setValues] = useState(initial);
  const [baseline, setBaseline] = useState(initial);
  const dirty = Object.keys(changedFields(baseline, values)).length > 0;
  return {
    values,
    set: (key: string, value: string) => setValues((current) => ({ ...current, [key]: value })),
    changes: () => changedFields(baseline, values),
    dirty,
    commit: (next: Values) => {
      setValues(next);
      setBaseline(next);
    },
    reset: () => setValues(baseline),
  };
}

export default function ProfilePage() {
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getMyProfile()
      .then((result) => {
        if (!cancelled) setProfile(result);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Your profile could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <PageHeader
        title="My Profile"
        description="Your personal details and how you appear across MedSync. Changes are saved to your account."
      />
      {!profile && !error && (
        <p role="status" className="flex items-center gap-2 text-sm text-ink-muted">
          <Spinner size="sm" /> Loading your profile…
        </p>
      )}
      {error && <Alert tone="error" title="Profile unavailable">{error}</Alert>}
      {profile && <ProfileContent profile={profile} onSaved={setProfile} />}
    </>
  );
}

function ProfileContent({ profile, onSaved }: { profile: MyProfile; onSaved: (profile: MyProfile) => void }) {
  const { account, patient, provider } = profile;
  const isPatient = account.role === "PATIENT";
  const isDoctor = account.role === "DOCTOR";
  const name = [account.firstName, account.lastName].filter(Boolean).join(" ") || account.email;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-6">
        <Card>
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <AvatarUploader name={name} />
            <div className="text-center md:text-right">
              <p className="text-xl font-bold text-ink">{name}</p>
              <p className="text-sm text-ink-muted">{account.email}</p>
              <div className="mt-2 flex flex-wrap justify-center gap-2 md:justify-end">
                <StatusBadge tone="info">{ROLE_LABELS[account.role]}</StatusBadge>
                <StatusBadge tone="neutral">{account.organization.name}</StatusBadge>
              </div>
            </div>
          </div>
        </Card>

        <MyDetailsCard />
        <PersonalInfoForm profile={profile} onSaved={onSaved} />

        {isPatient && patient && <PatientContactForm profile={profile} onSaved={onSaved} />}
        {isPatient && !patient && (
          <Alert tone="warning" title="No patient chart linked yet">
            Your portal account isn&apos;t connected to a patient record. Contact {account.organization.name} so the
            front desk can link it.
          </Alert>
        )}
        {isPatient && patient && <InsuranceCard policies={patient.policies} />}
        {isPatient && patient && <HealthSummaryCard patient={patient} />}

        {isDoctor && provider && <ProfessionalForm profile={profile} onSaved={onSaved} />}
        {isDoctor && !provider && (
          <Alert tone="info" title="Professional profile not linked">
            Your account isn&apos;t linked to a provider record yet, so specialty, license and schedule details
            can&apos;t be shown. Ask your administrator to link your provider record.
          </Alert>
        )}

        <QrSignInCard />
      </div>

      <aside className="space-y-6">
        <HospitalCard />
        <AccountSummary profile={profile} />
        {isPatient ? <PatientShortcuts patientId={patient?.id ?? null} /> : <AccessCard permissions={profile.permissions} />}
      </aside>
    </div>
  );
}

/* ---------- Forms ---------- */

function FormFooter({ save, dirty, onReset }: { save: ReturnType<typeof useSaveState>; dirty: boolean; onReset: () => void }) {
  return (
    <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
      {save.status === "saved" && <p role="status" className="mr-auto text-sm font-medium text-emerald-600">{save.message}</p>}
      {save.status === "error" && (
        <p role="alert" className="mr-auto text-sm font-medium text-red-600">
          {save.details.length > 1 ? save.details.join(" ") : save.message}
        </p>
      )}
      <Button variant="ghost" size="sm" disabled={!dirty || save.saving} onClick={onReset}>
        Discard
      </Button>
      <Button type="submit" size="sm" loading={save.saving} loadingLabel="Saving…" disabled={!dirty}>
        Save changes
      </Button>
    </div>
  );
}

function PersonalInfoForm({ profile, onSaved }: { profile: MyProfile; onSaved: (profile: MyProfile) => void }) {
  const { updateUser } = useAuth();
  const { account } = profile;
  const isPatient = account.role === "PATIENT";
  const form = useFormValues({
    firstName: account.firstName ?? "",
    lastName: account.lastName ?? "",
    phone: account.phone ?? "",
    ...(isPatient ? {} : { jobTitle: account.jobTitle ?? "" }),
  });
  const save = useSaveState("Personal information saved.");
  const [errors, setErrors] = useState<Values>({});

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: Values = {};
    if (!form.values.firstName.trim()) nextErrors.firstName = "Enter your first name.";
    if (!form.values.lastName.trim()) nextErrors.lastName = "Enter your last name.";
    const phoneProblem = form.values.phone !== (account.phone ?? "") ? phoneError(form.values.phone) : undefined;
    if (phoneProblem) nextErrors.phone = phoneProblem;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const result = await save.run(() => updateMyProfile(form.changes() as ProfilePatch));
    if (!result) return;
    onSaved(result);
    form.commit({
      firstName: result.account.firstName ?? "",
      lastName: result.account.lastName ?? "",
      phone: result.account.phone ?? "",
      ...(isPatient ? {} : { jobTitle: result.account.jobTitle ?? "" }),
    });
    updateUser((current) => ({
      ...current,
      firstName: result.account.firstName,
      lastName: result.account.lastName,
      jobTitle: result.account.jobTitle,
    }));
  }

  return (
    <Card title="Personal information" description={isPatient ? "How your name appears in the portal. Your legal name on your medical record is managed by the practice." : "How colleagues see you across MedSync."}>
      <form noValidate onSubmit={onSubmit}>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="First name" autoComplete="given-name" maxLength={80} value={form.values.firstName} onChange={(e) => form.set("firstName", e.target.value)} error={errors.firstName} required />
          <TextField label="Last name" autoComplete="family-name" maxLength={80} value={form.values.lastName} onChange={(e) => form.set("lastName", e.target.value)} error={errors.lastName} required />
          <PhoneField label={isPatient ? "Account phone" : "Work phone"} value={form.values.phone} onChange={(value) => form.set("phone", value)} error={errors.phone} />
          {!isPatient && (
            <TextField label="Job title" maxLength={80} placeholder="e.g. Practice Manager" value={form.values.jobTitle} onChange={(e) => form.set("jobTitle", e.target.value)} />
          )}
          <TextField
            label="Email address"
            value={account.email}
            readOnly
            disabled
            hint="Your sign-in email. To change it, contact your administrator."
          />
        </div>
        <FormFooter save={save} dirty={form.dirty} onReset={form.reset} />
      </form>
    </Card>
  );
}

function PatientContactForm({ profile, onSaved }: { profile: MyProfile; onSaved: (profile: MyProfile) => void }) {
  const patient = profile.patient!;
  const initial = useMemo(() => ({
    phone: patient.phone ?? "",
    address: patient.address ?? "",
    city: patient.city ?? "",
    region: patient.region ?? "",
    postalCode: patient.postalCode ?? "",
    emergencyContactName: patient.emergencyContactName ?? "",
    emergencyContactRelationship: patient.emergencyContactRelationship ?? "",
    emergencyContactPhone: patient.emergencyContactPhone ?? "",
  }), [patient]);
  const form = useFormValues(initial);
  const save = useSaveState("Contact details saved to your record.");

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await save.run(() => updateMyProfile({ patient: form.changes() }));
    if (!result?.patient) return;
    onSaved(result);
    const p = result.patient;
    form.commit({
      phone: p.phone ?? "", address: p.address ?? "", city: p.city ?? "", region: p.region ?? "",
      postalCode: p.postalCode ?? "", emergencyContactName: p.emergencyContactName ?? "",
      emergencyContactRelationship: p.emergencyContactRelationship ?? "", emergencyContactPhone: p.emergencyContactPhone ?? "",
    });
  }

  return (
    <Card title="Contact & emergency details" description="Kept on your patient record so your care team can reach you.">
      <form noValidate onSubmit={onSubmit}>
        <div className="grid gap-5 sm:grid-cols-2">
          <ReadOnly label="Legal name" value={`${patient.firstName} ${patient.lastName}`} />
          <ReadOnly label="Date of birth" value={formatDate(patient.dateOfBirth, { utc: true })} />
          <PhoneField label="Mobile phone" value={form.values.phone} onChange={(value) => form.set("phone", value)} error={form.values.phone.startsWith("+") ? phoneError(form.values.phone) : undefined} />
          <TextField label="Street address" autoComplete="street-address" maxLength={200} value={form.values.address} onChange={(e) => form.set("address", e.target.value)} />
          <TextField label="City" autoComplete="address-level2" maxLength={100} value={form.values.city} onChange={(e) => form.set("city", e.target.value)} />
          <div className="grid grid-cols-2 gap-5">
            <TextField label="State" autoComplete="address-level1" maxLength={100} value={form.values.region} onChange={(e) => form.set("region", e.target.value)} />
            <TextField label="ZIP code" autoComplete="postal-code" maxLength={20} value={form.values.postalCode} onChange={(e) => form.set("postalCode", e.target.value)} />
          </div>
        </div>

        <p className="mt-6 text-sm font-semibold text-ink">Emergency contact</p>
        <div className="mt-3 grid gap-5 sm:grid-cols-3">
          <TextField label="Name" maxLength={160} value={form.values.emergencyContactName} onChange={(e) => form.set("emergencyContactName", e.target.value)} />
          <TextField label="Relationship" maxLength={80} placeholder="e.g. Spouse" value={form.values.emergencyContactRelationship} onChange={(e) => form.set("emergencyContactRelationship", e.target.value)} />
          <PhoneField label="Phone" value={form.values.emergencyContactPhone} autoComplete="off" onChange={(value) => form.set("emergencyContactPhone", value)} error={form.values.emergencyContactPhone.startsWith("+") ? phoneError(form.values.emergencyContactPhone) : undefined} />
        </div>
        <p className="mt-4 text-xs text-ink-muted">To correct your legal name or date of birth, contact {profile.account.organization.name}.</p>
        <FormFooter save={save} dirty={form.dirty} onReset={form.reset} />
      </form>
    </Card>
  );
}

function ProfessionalForm({ profile, onSaved }: { profile: MyProfile; onSaved: (profile: MyProfile) => void }) {
  const provider = profile.provider!;
  const form = useFormValues({
    specialty: provider.specialty,
    qualifications: provider.qualifications ?? "",
    licenseNumber: provider.licenseNumber ?? "",
    licenseState: provider.licenseState ?? "",
  });
  const save = useSaveState("Professional details saved.");
  const license = LICENSE[provider.licenseVerification];
  const licenseTouched = form.values.licenseNumber !== (provider.licenseNumber ?? "") || form.values.licenseState !== (provider.licenseState ?? "");

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await save.run(() => updateMyProfile({ provider: form.changes() }));
    if (!result?.provider) return;
    onSaved(result);
    form.commit({
      specialty: result.provider.specialty,
      qualifications: result.provider.qualifications ?? "",
      licenseNumber: result.provider.licenseNumber ?? "",
      licenseState: result.provider.licenseState ?? "",
    });
  }

  return (
    <Card
      title="Professional information"
      description="Used on your provider record, schedules and claims."
      actions={<StatusBadge tone={license.tone}>License: {license.label}</StatusBadge>}
    >
      <form noValidate onSubmit={onSubmit}>
        <div className="grid gap-5 sm:grid-cols-2">
          <ReadOnly label="Provider name" value={provider.fullName} />
          <ReadOnly label="NPI" value={provider.npi ?? "Not recorded"} />
          <TextField label="Specialty" maxLength={120} value={form.values.specialty} onChange={(e) => form.set("specialty", e.target.value)} />
          <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-5">
            <TextField label="License number" maxLength={40} value={form.values.licenseNumber} onChange={(e) => form.set("licenseNumber", e.target.value)} />
            <TextField label="State" maxLength={2} placeholder="TX" value={form.values.licenseState} onChange={(e) => form.set("licenseState", e.target.value.toUpperCase())} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="qualifications" className="mb-1.5 block text-sm font-semibold text-ink">Qualifications</label>
            <textarea id="qualifications" rows={3} maxLength={500} className={fieldControlClass} placeholder="e.g. MD, Board certified in Internal Medicine" value={form.values.qualifications} onChange={(e) => form.set("qualifications", e.target.value)} />
          </div>
        </div>
        {licenseTouched && (
          <div className="mt-4">
            <Alert tone="warning">Changing your license details resets its verification status until an administrator verifies it again.</Alert>
          </div>
        )}
        <FormFooter save={save} dirty={form.dirty} onReset={form.reset} />
      </form>
    </Card>
  );
}

/* ---------- Read-only sections ---------- */

function ReadOnly({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold text-ink">{label}</p>
      <p className="rounded-xl border border-dashed border-line bg-surface-muted px-4 py-3 text-sm text-ink">{value}</p>
    </div>
  );
}

function InsuranceCard({ policies }: { policies: NonNullable<MyProfile["patient"]>["policies"] }) {
  return (
    <Card title="Insurance" description="Coverage on file with the practice. To add or change insurance, contact the front desk.">
      {policies.length === 0 ? (
        <p className="text-sm text-ink-muted">No insurance is on file. If you have coverage, bring your card to your next visit or contact the front desk.</p>
      ) : (
        <ul className="space-y-3">
          {policies.map((policy) => {
            const status = ELIGIBILITY[policy.eligibilityStatus];
            const lastCheck = policy.eligibilityChecks[0];
            return (
              <li key={policy.id} className="rounded-xl border border-line p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-ink">
                      {policy.payerName}
                      {policy.isPrimary && <span className="ml-2 text-xs font-medium text-ink-muted">Primary</span>}
                    </p>
                    {policy.planName && <p className="text-sm text-ink-muted">{policy.planName}</p>}
                  </div>
                  <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                </div>
                <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
                  <Info term="Member ID" value={policy.memberId} />
                  <Info term="Group" value={policy.groupNumber} />
                  <Info term="Policy holder" value={policy.policyHolder} />
                  <Info term="Effective" value={policy.effectiveFrom ? formatDate(policy.effectiveFrom, { utc: true }) : null} />
                  <Info term="Ends" value={policy.effectiveTo ? formatDate(policy.effectiveTo, { utc: true }) : null} />
                  <Info term="Last checked" value={lastCheck ? formatDateTime(lastCheck.checkedAt) : "Never"} />
                </dl>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Info({ term, value }: { term: string; value: string | null }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{term}</dt>
      <dd className="text-ink">{value || "—"}</dd>
    </div>
  );
}

function HealthSummaryCard({ patient }: { patient: NonNullable<MyProfile["patient"]> }) {
  const rows: Array<[string, string | null]> = [
    ["Allergies", patient.allergies],
    ["Current medications", patient.medications],
    ["Medical history", patient.medicalHistory],
  ];
  return (
    <Card
      title="Health summary"
      description="Recorded by your care team. If something looks wrong, tell your provider at your next visit."
      actions={
        <Link href={`/dashboard/patients/${patient.id}`} className="text-sm font-semibold text-brand-blue hover:text-teal">
          View full record →
        </Link>
      }
    >
      <dl className="space-y-4">
        {rows.map(([term, value]) => (
          <div key={term}>
            <dt className="text-sm font-semibold text-ink">{term}</dt>
            <dd className="mt-1 whitespace-pre-wrap text-sm text-ink-muted">{value || "Not recorded"}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function AccountSummary({ profile }: { profile: MyProfile }) {
  const { account } = profile;
  const rows: Array<[string, ReactNode]> = [
    ["Role", ROLE_LABELS[account.role]],
    ["Organization", account.organization.name],
    ["Member since", formatDate(account.createdAt)],
    ["Last sign-in", formatDateTime(account.lastLoginAt)],
    ["Password changed", formatDateTime(account.passwordChangedAt)],
    [
      "Email",
      account.emailVerifiedAt ? (
        <StatusBadge tone="success">Verified</StatusBadge>
      ) : (
        <StatusBadge tone="neutral">Not verified</StatusBadge>
      ),
    ],
  ];
  return (
    <Card title="Account">
      <dl className="divide-y divide-line text-sm">
        {rows.map(([term, value]) => (
          <div key={term} className="flex items-center justify-between gap-4 py-2.5 first:pt-0">
            <dt className="text-ink-muted">{term}</dt>
            <dd className="text-right font-medium text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 grid gap-2">
        <ShortcutLink href="/dashboard/settings/account" icon={<Settings className="size-4" />}>Account settings</ShortcutLink>
        <ShortcutLink href="/dashboard/settings/security" icon={<KeyRound className="size-4" />}>Change password</ShortcutLink>
        <ShortcutLink href="/dashboard/settings/security" icon={<ShieldCheck className="size-4" />}>Active sessions</ShortcutLink>
      </div>
    </Card>
  );
}

function PatientShortcuts({ patientId }: { patientId: string | null }) {
  return (
    <Card title="Quick links">
      <div className="grid gap-2">
        {patientId && <ShortcutLink href={`/dashboard/patients/${patientId}`} icon={<FolderHeart className="size-4" />}>My health record</ShortcutLink>}
        <ShortcutLink href="/dashboard/appointments" icon={<CalendarDays className="size-4" />}>Appointments</ShortcutLink>
      </div>
    </Card>
  );
}

function ShortcutLink({ href, icon, children }: { href: string; icon: ReactNode; children: ReactNode }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 rounded-xl border border-line px-3 py-2.5 text-sm font-medium text-ink transition hover:border-brand-blue/40 hover:bg-surface-muted">
      <span aria-hidden="true" className="text-brand-blue">{icon}</span>
      {children}
    </Link>
  );
}

function AccessCard({ permissions }: { permissions: string[] }) {
  const groups = PERMISSION_GROUPS
    .map((group) => ({ ...group, items: group.items.filter(([key]) => permissions.includes(key)) }))
    .filter((group) => group.items.length);
  return (
    <Card title="Access & permissions" description="Assigned by your role. Only an administrator can change them.">
      <div className="space-y-4">
        {groups.map((group) => (
          <div key={group.title}>
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">{group.title}</p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {group.items.map(([key, label]) => (
                <li key={key} className="rounded-lg bg-surface-muted px-2 py-1 text-xs text-ink">{label}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Card>
  );
}

/** Your own sign-in QR code, in every portal. Not for the Super Admin, who always uses a password. */
function QrSignInCard() {
  const { user } = useAuth();
  if (user.isSuperAdmin || user.organization.accountType === "PLATFORM") return null;
  const included = !user.entitlements || user.entitlements.features.includes("QR_CODES");
  return (
    <Card title="Sign in with a QR code" description="Make a one-time QR code to sign in on your phone or another device without typing your password.">
      {included ? (
        <SignInQrPanel />
      ) : (
        <p className="text-sm text-ink-muted">QR codes aren&apos;t in your hospital&apos;s plan ({user.entitlements?.planName}). Ask your administrator to upgrade the plan.</p>
      )}
    </Card>
  );
}

/** The hospital this profile belongs to. Only its administrator can change these, in Hospital Settings. */
function HospitalCard() {
  const { user } = useAuth();
  const org = user.organization;
  if (org.accountType === "PLATFORM") return null;
  const canEdit = user.permissions.includes("organization.manage");
  const rows: Array<[string, ReactNode]> = [
    ["Hospital name", <span key="name" dir="auto">{org.name}</span>],
    ["Hospital code", <span key="code" className="font-mono font-bold text-brand-blue" dir="ltr">{org.joinCode ?? "—"}</span>],
    ["Hospital email", <span key="email" className="break-all" dir="ltr">{org.hospitalEmail ?? "—"}</span>],
  ];
  return (
    <Card title="Your hospital" description={canEdit ? "You can change these in Hospital Settings." : "Use these to log in. Only the hospital's administrator can change them."}>
      <dl className="space-y-3 text-sm" data-hospital-card>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">{label}</dt>
            <dd className="mt-0.5 text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {canEdit && (
        <Link href="/dashboard/admin/organization" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-brand-blue hover:text-teal">
          <Building2 className="size-4" aria-hidden="true" /> Hospital Settings
        </Link>
      )}
    </Card>
  );
}
