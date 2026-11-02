"use client";

import { useState, type SubmitEvent } from "react";
import { useRouter } from "next/navigation";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import TextField from "../ui/TextField";
import { registerStaff, type StaffRegistration } from "../../lib/api-client";
import { verifyEmailPath } from "../../lib/portals";
import type { WorkspaceRole } from "../../lib/roles";
import {
  EMAIL_PATTERN,
  MIN_PASSWORD,
  PracticeCodeField,
  RegistrationStatus,
  TermsCheckbox,
  practiceCodeError,
  registrationErrorMessage,
  useRegistrationOptions,
} from "./registration";

type Form = {
  practiceCode: string;
  firstName: string;
  lastName: string;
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
  email: "",
  password: "",
  confirmPassword: "",
  acceptTerms: false,
};

function validate(form: Form, practiceCodeRequired: boolean): Errors {
  const errors: Errors = {};
  const codeError = practiceCodeError(form.practiceCode, practiceCodeRequired);
  if (codeError) errors.practiceCode = codeError;
  if (!form.firstName.trim()) errors.firstName = "Enter your first name.";
  if (!form.lastName.trim()) errors.lastName = "Enter your last name.";
  if (!EMAIL_PATTERN.test(form.email.trim())) errors.email = "Enter a valid email address.";
  if (form.password.length < MIN_PASSWORD) errors.password = `Use at least ${MIN_PASSWORD} characters.`;
  if (form.confirmPassword !== form.password) errors.confirmPassword = "Passwords do not match.";
  if (!form.acceptTerms) errors.acceptTerms = "You must accept the terms and privacy notice to continue.";
  return errors;
}

/**
 * Staff sign-up. The requested role is only a request: the account stays
 * pending until an administrator approves it, and can't sign in before then.
 */
export default function StaffRegisterForm({
  requestedRole,
  portal,
}: {
  requestedRole: StaffRegistration["requestedRole"];
  portal: WorkspaceRole;
}) {
  const router = useRouter();
  const { options, failed } = useRegistrationOptions();
  const practiceCodeRequired = options?.practiceCodeRequired ?? false;
  const unavailable = failed || (options !== null && !options.emailDeliveryConfigured);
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

    const nextErrors = validate(form, practiceCodeRequired);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSubmitting(true);
    try {
      const { email } = await registerStaff({
        practiceCode: form.practiceCode.trim().toLowerCase() || undefined,
        requestedRole,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        acceptTerms: form.acceptTerms,
      });
      router.push(verifyEmailPath(email, portal));
    } catch (error) {
      setMessage(registrationErrorMessage(error, "Your request could not be submitted. Please try again."));
      setSubmitting(false);
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="mt-7 space-y-5">
      <RegistrationStatus options={options} failed={failed} />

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

      <TextField
        label="Work email address"
        type="email"
        name="email"
        autoComplete="email"
        maxLength={254}
        placeholder="you@practice.com"
        value={form.email}
        onChange={(event) => update("email", event.target.value)}
        hint="We'll send a 6-digit code here to confirm it's yours."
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
          hint={`At least ${MIN_PASSWORD} characters.`}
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

      <PracticeCodeField
        required={practiceCodeRequired}
        value={form.practiceCode}
        onChange={(value) => update("practiceCode", value)}
        error={errors.practiceCode}
      />

      <TermsCheckbox
        checked={form.acceptTerms}
        onChange={(checked) => update("acceptTerms", checked)}
        error={errors.acceptTerms}
      />

      {message && <Alert tone="error">{message}</Alert>}

      <Button
        type="submit"
        size="lg"
        fullWidth
        disabled={!options || unavailable}
        loading={submitting}
        loadingLabel="Submitting your request…"
      >
        Request access
      </Button>
    </form>
  );
}
