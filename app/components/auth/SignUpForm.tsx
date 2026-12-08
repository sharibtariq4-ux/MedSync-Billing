// Website › shared component (components › auth)
// What it does: The sign-up form (with an ID, a QR code or as a new patient), and re-sending a sign-up that needs changes.
"use client";

import { useId, useState, useSyncExternalStore, type ReactNode, type SubmitEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock } from "lucide-react";
import QrScanner from "../QrScanner";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import PhoneField, { phoneError } from "../ui/PhoneField";
import TextField, { fieldControlClass } from "../ui/TextField";
import { GENDERS, RESUBMIT_KEY, SHIFTS, previewQr, resubmitSignUp, signUp, type QrPreview, type ResubmitDetails, type SignUpResult } from "../../lib/accounts-client";
import type { Weekday } from "../../lib/api-client";
import { useT } from "../../lib/language";
import { portalLoginPath, verifyEmailPath } from "../../lib/portals";
import type { ApiRole, WorkspaceRole } from "../../lib/roles";
import { EMAIL_PATTERN, MIN_PASSWORD, TermsCheckbox, registrationErrorMessage } from "./registration";

const DAYS: Weekday[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const ID_EXAMPLES: Record<ApiRole, string> = {
  PATIENT: "PAT-1001",
  DOCTOR: "DOC-2001",
  RECEPTIONIST: "REC-3001",
  BILLING_SPECIALIST: "BILL-4001",
  ADMIN: "ADM-0002",
};
const ID_LABELS: Record<ApiRole, string> = {
  PATIENT: "Patient ID",
  DOCTOR: "Doc ID",
  RECEPTIONIST: "Receptionist ID",
  BILLING_SPECIALIST: "Biller ID",
  ADMIN: "Admin ID",
};

const EMPTY = {
  firstName: "", lastName: "", fatherName: "", phone: "", memberCode: "", age: "", address: "", email: "",
  hospitalEmail: "", hospitalCode: "", password: "", confirmPassword: "", gender: "", nationalId: "", emergencyPhone: "",
  specialty: "", experienceYears: "", qualification: "", licenseNumber: "", consultationFee: "", start: "09:00", end: "17:00",
  shift: "",
};
type Form = typeof EMPTY;
type Errors = Partial<Record<keyof Form | "acceptTerms" | "days", string>>;

const noUpdates = () => () => undefined;
/** The private code from a scanned link (/portal/patient/register#CODE). It never reaches the server's logs. */
const readHash = () => decodeURIComponent(window.location.hash.slice(1));

/** Sign-up with an ID the hospital created. The fields depend on the role. */
export default function SignUpForm({ role, portal }: { role: ApiRole; portal: WorkspaceRole }) {
  const linkCode = useSyncExternalStore(noUpdates, readHash, () => "");
  // A new code in the link starts a fresh form.
  return <Fields key={linkCode} role={role} portal={portal} linkCode={linkCode} />;
}

/** The same form filled with what the person sent before, after the Admin asked for changes. */
export function ResubmitForm({ portal, token, details }: { portal: WorkspaceRole; token: string; details: ResubmitDetails }) {
  return <Fields role={details.role} portal={portal} linkCode="" resubmit={{ token, details }} />;
}

const filled = (details: ResubmitDetails): Form => ({
  ...EMPTY,
  firstName: details.firstName ?? "", lastName: details.lastName ?? "", fatherName: details.fatherName ?? "", phone: details.phone ?? "",
  memberCode: details.memberCode ?? "", age: details.age?.toString() ?? "", address: details.address ?? "", email: details.email,
  gender: details.gender ?? "", emergencyPhone: details.emergencyPhone ?? "", shift: details.shift ?? "",
  specialty: details.specialty ?? "", experienceYears: details.experienceYears?.toString() ?? "", qualification: details.qualification ?? "",
  licenseNumber: details.licenseNumber ?? "", consultationFee: details.consultationFee?.toString() ?? "",
  start: details.timings?.start ?? EMPTY.start, end: details.timings?.end ?? EMPTY.end,
});

function Fields({ role, portal, linkCode, resubmit }: { role: ApiRole; portal: WorkspaceRole; linkCode: string; resubmit?: { token: string; details: ResubmitDetails } }) {
  const t = useT();
  const router = useRouter();
  const [form, setForm] = useState<Form>(() => (resubmit ? filled(resubmit.details) : EMPTY));
  const [days, setDays] = useState<Weekday[]>(resubmit?.details.timings?.days ?? ["monday", "tuesday", "wednesday", "thursday", "friday"]);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [qr, setQr] = useState<{ code: string; preview: QrPreview } | null>(null);
  const [qrBusy, setQrBusy] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<SignUpResult | null>(null);
  const isPatient = role === "PATIENT";
  const isDoctor = role === "DOCTOR";

  function set(key: keyof Form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
  }

  async function applyQr(value: string) {
    setMessage("");
    setQrBusy(true);
    try {
      const preview = await previewQr(value);
      if (preview.hasAccount) {
        setMessage("This patient already has an account. Log in, then scan this code under My Hospitals.");
        return;
      }
      setQr({ code: value, preview });
      setErrors((current) => ({ ...current, memberCode: undefined, hospitalEmail: undefined }));
      if (preview.memberCode) set("memberCode", preview.memberCode);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That QR code couldn't be checked.");
    } finally {
      setQrBusy(false);
    }
  }

  function validate(): Errors {
    const next: Errors = {};
    const needed = (key: keyof Form, text: string) => {
      if (!form[key].trim()) next[key] = text;
    };
    needed("firstName", "Enter your first name.");
    needed("lastName", "Enter your surname.");
    needed("fatherName", "Enter your father's name.");
    next.phone = phoneError(form.phone, { required: true });
    if (!resubmit && !/^(PAT|DOC|REC|BILL|ADM)-\d{4,10}$/i.test(form.memberCode.trim())) next.memberCode = "Enter the ID you were given, like the example shown.";
    if (!/^\d{1,3}$/.test(form.age.trim()) || Number(form.age) > 130) next.age = "Enter your age in years.";
    needed("address", "Enter your address.");
    // When sending changes, the ID, hospital, login and terms were already given and can't change here.
    if (!resubmit && !EMAIL_PATTERN.test(form.email.trim())) next.email = "Enter a valid email address.";
    if (!resubmit && !qr && !form.hospitalCode.trim() && !form.hospitalEmail.trim()) {
      next.hospitalEmail = isPatient ? "Enter the hospital email or code, or scan your QR code." : "Enter the hospital email or code.";
    } else if (!resubmit && !qr && !form.hospitalCode.trim() && !EMAIL_PATTERN.test(form.hospitalEmail.trim())) {
      next.hospitalEmail = "Enter a valid hospital email.";
    }
    if (!resubmit && form.password.length < MIN_PASSWORD) next.password = "Use at least 12 characters.";
    if (!resubmit && form.confirmPassword !== form.password) next.confirmPassword = "Passwords do not match.";
    needed("gender", "Choose a gender.");
    if (form.nationalId.trim() && form.nationalId.trim().length < 5) next.nationalId = "Enter the full ID card number.";
    next.emergencyPhone = phoneError(form.emergencyPhone, { required: isPatient });
    if (isDoctor) {
      needed("specialty", "Enter your speciality.");
      if (!/^\d{1,2}$/.test(form.experienceYears.trim()) || Number(form.experienceYears) > 80) next.experienceYears = "Enter your experience in years.";
      needed("qualification", "Enter your qualification.");
      needed("licenseNumber", "Enter your PMDC or license number.");
      if (!/^\d{1,7}(\.\d{1,2})?$/.test(form.consultationFee.trim()) || Number(form.consultationFee) > 1_000_000) next.consultationFee = "Enter your fee. Use 0 if there isn't one.";
      if (!days.length) next.days = "Choose at least one day.";
      else if (!form.start || !form.end || form.start >= form.end) next.days = "The end time must be after the start time.";
    }
    if (role === "RECEPTIONIST") needed("shift", "Choose your shift.");
    if (!resubmit && !acceptTerms) next.acceptTerms = "You must accept the terms and privacy notice to continue.";
    return Object.fromEntries(Object.entries(next).filter(([, value]) => value));
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length) {
      setMessage("Please check the fields marked in red.");
      return;
    }
    setSubmitting(true);
    const doctor = isDoctor
      ? {
          specialty: form.specialty.trim(),
          experienceYears: Number(form.experienceYears),
          qualification: form.qualification.trim(),
          licenseNumber: form.licenseNumber.trim(),
          consultationFee: Number(form.consultationFee),
          timings: { days, start: form.start, end: form.end },
        }
      : {};
    if (resubmit) {
      try {
        await resubmitSignUp({
          token: resubmit.token,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          fatherName: form.fatherName.trim(),
          phone: form.phone,
          age: Number(form.age),
          address: form.address.trim(),
          gender: form.gender,
          nationalId: form.nationalId.trim() || undefined,
          emergencyPhone: form.emergencyPhone || undefined,
          ...doctor,
          ...(role === "RECEPTIONIST" ? { shift: form.shift } : {}),
        });
        sessionStorage.removeItem(RESUBMIT_KEY);
        setDone({ next: "WAIT_FOR_APPROVAL", email: form.email, memberCode: form.memberCode });
      } catch (error) {
        setMessage(registrationErrorMessage(error, "Your changes couldn't be sent. Please try again."));
      } finally {
        setSubmitting(false);
      }
      return;
    }
    try {
      const result = await signUp({
        role,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        fatherName: form.fatherName.trim(),
        phone: form.phone,
        memberCode: form.memberCode.trim().toUpperCase(),
        age: Number(form.age),
        address: form.address.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        confirmPassword: form.confirmPassword,
        gender: form.gender,
        nationalId: form.nationalId.trim() || undefined,
        emergencyPhone: form.emergencyPhone || undefined,
        acceptTerms,
        ...(qr
          ? { qrCode: qr.code }
          : form.hospitalCode.trim()
            ? { hospitalCode: form.hospitalCode.trim() }
            : { hospitalEmail: form.hospitalEmail.trim() }),
        ...doctor,
        ...(role === "RECEPTIONIST" ? { shift: form.shift } : {}),
      });
      if (result.next === "VERIFY_EMAIL") router.push(verifyEmailPath(result.email, portal));
      else setDone(result);
    } catch (error) {
      setMessage(registrationErrorMessage(error, "Sign-up failed. Please try again."));
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    const ready = done.next === "LOG_IN";
    return (
      <div className="mt-8 rounded-2xl border border-line bg-surface-muted p-6 text-center" role="status">
        {ready ? <CheckCircle2 className="mx-auto size-12 text-teal" aria-hidden="true" /> : <Clock className="mx-auto size-12 text-brand-blue" aria-hidden="true" />}
        <h3 className="mt-4 text-xl font-bold text-ink">{ready ? t("Your account is ready") : t("Waiting for approval")}</h3>
        <p className="mt-2 text-sm leading-6 text-ink-muted">
          {ready ? t("Log in with your ID and password. You can add your photo in My Profile.") : resubmit ? t("Your changes were sent. The Admin will check them again. You can log in after it's approved.") : t("The Admin will check your request. You can log in after it's approved.")}
        </p>
        <p className="mt-3 font-mono text-lg font-bold text-ink" dir="ltr">{done.memberCode}</p>
        <Link href={portalLoginPath(portal)} className="medsync-primary-action mt-5 inline-flex h-12 items-center rounded-xl px-6 text-sm font-semibold">
          {t("Log in")}
        </Link>
      </div>
    );
  }

  const field = (key: keyof Form, label: string, props: Partial<React.ComponentProps<typeof TextField>> = {}) => (
    <TextField label={t(label)} name={key} value={form[key]} onChange={(event) => set(key, event.target.value)} error={errors[key] && t(errors[key])} required maxLength={120} {...props} />
  );

  return (
    <form noValidate onSubmit={submit} className="mt-7 space-y-6">
      {resubmit?.details.note && (
        <Alert tone="info" title={t("The Admin asked you to change:")}>
          <span className="whitespace-pre-line" dir="auto">{resubmit.details.note}</span>
        </Alert>
      )}
      {isPatient && !resubmit && (
        <section aria-label={t("QR code")} className="space-y-3 rounded-2xl border border-dashed border-teal/50 bg-teal/5 p-4">
          <p className="text-sm font-semibold text-ink">{t("Do you have a QR code from the receptionist?")}</p>
          {linkCode && !qr && (
            <Button fullWidth loading={qrBusy} onClick={() => void applyQr(linkCode)}>{t("Use the QR code I scanned")}</Button>
          )}
          {qr ? (
            <Alert tone="success" title={qr.preview.hospital} action={<button type="button" className="font-semibold text-brand-blue" onClick={() => setQr(null)}>{t("Remove")}</button>}>
              {t("QR code accepted.")} <span dir="ltr">{qr.preview.memberCode}</span>
            </Alert>
          ) : (
            <>
              <QrScanner disabled={qrBusy} onScan={(value) => void applyQr(value)} />
              <TypedCode busy={qrBusy} onUse={(value) => void applyQr(value)} />
            </>
          )}
        </section>
      )}

      <Group>
        {field("firstName", "First name", { autoComplete: "given-name", maxLength: 80 })}
        {field("lastName", "Surname / Last name", { autoComplete: "family-name", maxLength: 80 })}
        {field("fatherName", "Father's name")}
        {field("memberCode", ID_LABELS[role], {
          dir: "ltr", maxLength: 20, autoCapitalize: "characters", autoComplete: "off", readOnly: Boolean(qr?.preview.memberCode || resubmit),
          placeholder: ID_EXAMPLES[role], hint: t(isPatient ? "The hospital gives you this ID." : "The Admin gives you this ID."),
        })}
        <PhoneField className="sm:col-span-2" label={t("Phone number")} value={form.phone} onChange={(value) => set("phone", value)} error={errors.phone && t(errors.phone)} required />
        {field("age", "Age", { inputMode: "numeric", maxLength: 3 })}
        <Choice label={t("Gender")} value={form.gender} options={GENDERS} onChange={(value) => set("gender", value)} error={errors.gender && t(errors.gender)} />
        {field("nationalId", "CNIC / ID card number (optional)", {
          dir: "ltr", required: false, maxLength: 30, autoComplete: "off", placeholder: "35202-1234567-1",
          hint: t(resubmit?.details.hasNationalId ? "Leave empty to keep the number you sent before." : "Saved encrypted and used only to check who you are."),
        })}
      </Group>
      {field("address", "Address", { autoComplete: "street-address", maxLength: 200 })}
      <PhoneField label={t(isPatient ? "Emergency contact number" : "Emergency contact number (optional)")} value={form.emergencyPhone} onChange={(value) => set("emergencyPhone", value)} error={errors.emergencyPhone && t(errors.emergencyPhone)} required={isPatient} autoComplete="off" />

      {isDoctor && (
        <Section title={t("Doctor details")}>
          <Group>
            {field("specialty", "Speciality", { placeholder: "Cardiologist" })}
            {field("experienceYears", "Experience (years)", { inputMode: "numeric", maxLength: 2 })}
            {field("qualification", "Qualification / Degree", { placeholder: "MBBS, FCPS", maxLength: 200 })}
            {field("licenseNumber", "PMDC / License number", { dir: "ltr", maxLength: 60 })}
            {field("consultationFee", "Consultation fee", { inputMode: "decimal", maxLength: 10, hint: t("In the hospital's currency (PKR or USD). Use 0 if there isn't one.") })}
          </Group>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-ink">{t("Available timings")}</legend>
            <div className="flex flex-wrap gap-2">
              {DAYS.map((day) => (
                <button key={day} type="button" aria-pressed={days.includes(day)} onClick={() => { setDays((current) => (current.includes(day) ? current.filter((item) => item !== day) : [...current, day])); setErrors((current) => ({ ...current, days: undefined })); }}
                  className={`rounded-xl border px-3 py-2 text-sm font-semibold capitalize ${days.includes(day) ? "border-brand-blue bg-brand-blue/10 text-brand-blue" : "border-line text-ink-muted"}`}>
                  {t(day)}
                </button>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-4">
              {field("start", "From", { type: "time" })}
              {field("end", "To", { type: "time" })}
            </div>
            {errors.days && <p className="mt-1.5 text-xs font-medium text-red-600">{t(errors.days)}</p>}
          </fieldset>
        </Section>
      )}

      {role === "RECEPTIONIST" && <Choice label={t("Shift timing")} value={form.shift} options={SHIFTS} onChange={(value) => set("shift", value)} error={errors.shift && t(errors.shift)} />}

      {!qr && !resubmit && (
        <Section title={t("Your hospital")}>
          <p className="text-sm text-ink-muted">{t("Use either one. Your hospital can tell you both.")}</p>
          <Group>
            {field("hospitalEmail", "Hospital email", { type: "email", dir: "ltr", maxLength: 254, required: false, autoComplete: "off" })}
            {field("hospitalCode", "Hospital code", { dir: "ltr", maxLength: 40, required: false, placeholder: "SHIFA-123", autoCapitalize: "characters", autoComplete: "off" })}
          </Group>
        </Section>
      )}

      {!resubmit && <Section title={t("Your login")}>
        {field("email", "Email", { type: "email", dir: "ltr", maxLength: 254, autoComplete: "email" })}
        <Group>
          {field("password", "Password", { type: "password", dir: "ltr", maxLength: 128, autoComplete: "new-password", hint: t("At least 12 characters.") })}
          {field("confirmPassword", "Confirm password", { type: "password", dir: "ltr", maxLength: 128, autoComplete: "new-password" })}
        </Group>
      </Section>}

      {!resubmit && <TermsCheckbox checked={acceptTerms} onChange={(checked) => { setAcceptTerms(checked); setErrors((current) => ({ ...current, acceptTerms: undefined })); }} error={errors.acceptTerms && t(errors.acceptTerms)} />}
      {message && <Alert tone="error">{t(message)}</Alert>}
      {resubmit
        ? <Button type="submit" size="lg" fullWidth loading={submitting} loadingLabel={t("Sending…")}>{t("Send my changes")}</Button>
        : <Button type="submit" size="lg" fullWidth loading={submitting} loadingLabel={t("Signing up…")}>{t("Sign up")}</Button>}
    </form>
  );
}

function TypedCode({ busy, onUse }: { busy: boolean; onUse: (value: string) => void }) {
  const t = useT();
  const id = useId();
  const [value, setValue] = useState("");
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm text-ink-muted">{t("Or type the code under the QR")}</label>
      <div className="flex gap-2" dir="ltr">
        <input id={id} value={value} maxLength={24} autoComplete="off" autoCapitalize="characters" placeholder="ABCD-EFGH" onChange={(event) => setValue(event.target.value)} className={`${fieldControlClass} min-w-0 flex-1 font-mono uppercase`} />
        <Button variant="secondary" loading={busy} disabled={![8, 16].includes(value.replace(/[^a-z0-9]/gi, "").length)} onClick={() => onUse(value)}>{t("Use code")}</Button>
      </div>
    </div>
  );
}

function Group({ children }: { children: ReactNode }) {
  return <div className="grid gap-5 sm:grid-cols-2">{children}</div>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 border-t border-line pt-5">
      <h3 className="font-semibold text-ink">{title}</h3>
      {children}
    </section>
  );
}

function Choice({ label, value, options, onChange, error }: { label: string; value: string; options: string[]; onChange: (value: string) => void; error?: string }) {
  const t = useT();
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-ink">{label}<span className="text-red-600" aria-hidden="true"> *</span></label>
      <select id={id} value={value} required aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} onChange={(event) => onChange(event.target.value)} className={fieldControlClass}>
        <option value="">{t("Choose")}</option>
        {options.map((option) => <option key={option} value={option}>{t(option)}</option>)}
      </select>
      {error && <p id={`${id}-error`} className="mt-1.5 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}
