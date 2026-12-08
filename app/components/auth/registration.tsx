// Website › shared component (components › auth)
// What it does: Shared sign-up pieces: email and password rules, the terms checkbox and error messages.
"use client";

import { useT } from "../../lib/language";

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD = 12;

export function TermsCheckbox({
  checked,
  onChange,
  error,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  error?: string;
}) {
  const t = useT();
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
        <span>{t("I agree to the MedSync terms of use and privacy notice, and confirm the information I've entered is my own.")}</span>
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
