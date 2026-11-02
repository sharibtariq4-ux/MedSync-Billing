"use client";

import { useState, type SubmitEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AuthLayout from "../components/AuthLayout";
import MedSyncMark from "../components/MedSyncMark";
import Alert from "../components/ui/Alert";
import Button from "../components/ui/Button";
import TextField from "../components/ui/TextField";
import { ApiError, registerPatient } from "../lib/api-client";
import { workspaceHome } from "../lib/roles";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PRACTICE_CODE_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MIN_PASSWORD = 12;

type Form = {
  practiceCode: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  phone: string;
  email: string;
  password: string;
  confirmPassword: string;
  acceptTerms: boolean;
};

type Errors = Partial<Record<keyof Form, string>>;

const emptyForm: Form = {
  practiceCode: "",
  firstName: "",
  lastName: "",
  dateOfBirth: "",
  phone: "",
  email: "",
  password: "",
  confirmPassword: "",
  acceptTerms: false,
};

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function validate(form: Form): Errors {
  const errors: Errors = {};
  const code = form.practiceCode.trim().toLowerCase();
  if (code.length < 3 || !PRACTICE_CODE_PATTERN.test(code)) {
    errors.practiceCode = "Enter the practice code your provider gave you (letters, numbers and hyphens).";
  }
  if (!form.firstName.trim()) errors.firstName = "Enter your first name.";
  if (!form.lastName.trim()) errors.lastName = "Enter your last name.";
  if (!form.dateOfBirth) errors.dateOfBirth = "Enter your date of birth.";
  else if (form.dateOfBirth > todayIso()) errors.dateOfBirth = "Date of birth cannot be in the future.";
  if (!EMAIL_PATTERN.test(form.email.trim())) errors.email = "Enter a valid email address.";
  if (form.password.length < MIN_PASSWORD) errors.password = `Use at least ${MIN_PASSWORD} characters.`;
  if (form.confirmPassword !== form.password) errors.confirmPassword = "Passwords do not match.";
  if (!form.acceptTerms) errors.acceptTerms = "You must accept the terms and privacy notice to continue.";
  return errors;
}

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState<Form>(emptyForm);
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function update<K extends keyof Form>(key: K, value: Form[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    const nextErrors = validate(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSubmitting(true);
    try {
      const { user } = await registerPatient({
        practiceCode: form.practiceCode.trim().toLowerCase(),
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        dateOfBirth: form.dateOfBirth,
        phone: form.phone.trim() || undefined,
        email: form.email.trim().toLowerCase(),
        password: form.password,
        acceptTerms: form.acceptTerms,
      });
      router.replace(workspaceHome(user.role));
    } catch (error) {
      setMessage(
        error instanceof ApiError && error.details.length > 1
          ? error.details.join(" ")
          : error instanceof Error ? error.message : "Registration failed. Please try again.",
      );
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      badge="Patient portal"
      headline="Your care, visits and bills"
      accent="in one secure place."
      intro="Create your patient portal account to manage appointments, review statements and stay informed about your care."
      items={[
        { title: "Use your practice code", text: "Your clinic provides a short code that connects you to their portal." },
        { title: "Your information stays yours", text: "Only you and your authorized care team can see your records." },
        { title: "Already a patient?", text: "Ask the front desk for a portal invitation so your existing records are linked." },
      ]}
      topAside={
        <>
          <span className="text-ink-muted">Already have an account?</span>
          <Link href="/login" className="font-semibold text-brand-blue hover:text-teal">Sign in →</Link>
        </>
      }
    >
      <MedSyncMark />
      <h2 className="mt-5 text-3xl font-bold tracking-tight text-ink">Create your patient account</h2>
      <p className="mt-2 text-sm leading-6 text-ink-muted">
        Are you on the care team? Staff accounts are created by invitation from your administrator.
      </p>

      <form noValidate onSubmit={handleSubmit} className="mt-7 space-y-5">
        <TextField
          label="Practice code"
          name="practiceCode"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="e.g. riverside-family-care"
          value={form.practiceCode}
          onChange={(event) => update("practiceCode", event.target.value)}
          hint="Provided by your clinic, often on your appointment confirmation."
          error={errors.practiceCode}
          required
        />

        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="First name"
            name="firstName"
            autoComplete="given-name"
            maxLength={80}
            value={form.firstName}
            onChange={(event) => update("firstName", event.target.value)}
            error={errors.firstName}
            required
          />
          <TextField
            label="Last name"
            name="lastName"
            autoComplete="family-name"
            maxLength={80}
            value={form.lastName}
            onChange={(event) => update("lastName", event.target.value)}
            error={errors.lastName}
            required
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="Date of birth"
            type="date"
            name="dateOfBirth"
            autoComplete="bday"
            value={form.dateOfBirth}
            onChange={(event) => update("dateOfBirth", event.target.value)}
            error={errors.dateOfBirth}
            required
          />
          <TextField
            label="Mobile phone"
            type="tel"
            name="phone"
            autoComplete="tel"
            maxLength={40}
            placeholder="(555) 123-4567"
            value={form.phone}
            onChange={(event) => update("phone", event.target.value)}
          />
        </div>

        <TextField
          label="Email address"
          type="email"
          name="email"
          autoComplete="email"
          maxLength={254}
          placeholder="you@example.com"
          value={form.email}
          onChange={(event) => update("email", event.target.value)}
          error={errors.email}
          required
        />

        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="Password"
            type="password"
            name="password"
            autoComplete="new-password"
            maxLength={128}
            value={form.password}
            onChange={(event) => update("password", event.target.value)}
            hint={`At least ${MIN_PASSWORD} characters. A passphrase works well.`}
            error={errors.password}
            required
          />
          <TextField
            label="Confirm password"
            type="password"
            name="confirmPassword"
            autoComplete="new-password"
            maxLength={128}
            value={form.confirmPassword}
            onChange={(event) => update("confirmPassword", event.target.value)}
            error={errors.confirmPassword}
            required
          />
        </div>

        <div>
          <label className="flex cursor-pointer items-start gap-3 text-sm leading-6 text-ink-muted">
            <input
              type="checkbox"
              checked={form.acceptTerms}
              onChange={(event) => update("acceptTerms", event.target.checked)}
              aria-invalid={errors.acceptTerms ? true : undefined}
              className="mt-1 size-4 rounded border-line accent-brand-blue"
            />
            <span>
              I agree to the MedSync terms of use and privacy notice, and confirm the information
              I&apos;ve entered is my own.
            </span>
          </label>
          {errors.acceptTerms && (
            <p className="mt-1.5 text-xs font-medium text-red-600">{errors.acceptTerms}</p>
          )}
        </div>

        {message && <Alert tone="error">{message}</Alert>}

        <Button type="submit" size="lg" fullWidth loading={submitting} loadingLabel="Creating your account…">
          Create patient account
        </Button>
      </form>
    </AuthLayout>
  );
}
