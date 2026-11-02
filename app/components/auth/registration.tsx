"use client";

import { useEffect, useState } from "react";
import Alert from "../ui/Alert";
import TextField from "../ui/TextField";
import { getRegistrationOptions, type RegistrationOptions } from "../../lib/api-client";

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD = 12;
const PRACTICE_CODE_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Whether this server needs a practice code typed in, and whether it can send verification email. */
export function useRegistrationOptions() {
  const [options, setOptions] = useState<RegistrationOptions | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getRegistrationOptions()
      .then((value) => !cancelled && setOptions(value))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  return { options, failed };
}

/** Empty is fine when the server has a default practice code. */
export function practiceCodeError(code: string, required: boolean): string | undefined {
  const value = code.trim().toLowerCase();
  if (!value) return required ? "Enter the practice code your organization gave you." : undefined;
  if (value.length < 3 || !PRACTICE_CODE_PATTERN.test(value)) {
    return "Practice codes use lowercase letters, numbers and hyphens.";
  }
  return undefined;
}

/**
 * Shown as a required field only when the server has no default practice code.
 * Otherwise it stays tucked away for people joining a different practice.
 */
export function PracticeCodeField({
  required,
  value,
  onChange,
  error,
}: {
  required: boolean;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  const [revealed, setRevealed] = useState(false);

  if (!required && !revealed && !value && !error) {
    return (
      <button
        type="button"
        onClick={() => setRevealed(true)}
        className="text-sm font-semibold text-brand-blue transition hover:text-teal"
      >
        Joining a different practice? Enter its code
      </button>
    );
  }

  return (
    <TextField
      label={required ? "Practice code" : "Practice code (optional)"}
      name="practiceCode"
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      placeholder="e.g. riverside-family-care"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      hint={required ? "Provided by your organization." : "Leave blank to join the default practice."}
      error={error}
      required={required}
    />
  );
}

/** Explains why sign-up can't proceed, instead of letting the form fail on submit. */
export function RegistrationStatus({ options, failed }: { options: RegistrationOptions | null; failed: boolean }) {
  if (failed) {
    return <Alert tone="warning">We couldn&apos;t reach MedSync right now. Check your connection and refresh the page.</Alert>;
  }
  if (options && !options.emailDeliveryConfigured) {
    return (
      <Alert tone="warning" title="Sign-up is temporarily unavailable">
        New accounts are confirmed with an emailed code, and email delivery isn&apos;t configured on this server yet.
        Please contact the MedSync administrator.
      </Alert>
    );
  }
  return null;
}

export function TermsCheckbox({
  checked,
  onChange,
  error,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  error?: string;
}) {
  return (
    <div>
      <label className="flex cursor-pointer items-start gap-3 text-sm leading-6 text-ink-muted">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          aria-invalid={error ? true : undefined}
          className="mt-1 size-4 rounded border-line accent-brand-blue"
        />
        <span>
          I agree to the MedSync terms of use and privacy notice, and confirm the information I&apos;ve entered is
          my own.
        </span>
      </label>
      {error && <p className="mt-1.5 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}

export function registrationErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && "details" in error && Array.isArray(error.details) && error.details.length > 1) {
    return error.details.join(" ");
  }
  return error instanceof Error ? error.message : fallback;
}
