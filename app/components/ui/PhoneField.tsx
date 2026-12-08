// Website › shared component (components › ui)
// What it does: A phone number field with country code and checking.
"use client";

import { useId, useState, useSyncExternalStore } from "react";
import {
  getCountries,
  getCountryCallingCode,
  getExampleNumber,
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js";
import examples from "libphonenumber-js/examples.mobile.json";
import { fieldControlClass } from "./TextField";

const noUpdates = () => () => undefined;
const names = new Intl.DisplayNames(["en"], { type: "region" });
const COUNTRIES = getCountries()
  .map((code) => ({ code, name: names.of(code) ?? code, dial: getCountryCallingCode(code) }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** Why a phone number can't be used, or undefined when it's fine. Blank is fine unless it's required. */
export function phoneError(value: string, { required = false } = {}): string | undefined {
  if (!value.trim()) return required ? "Enter a phone number." : undefined;
  return parsePhoneNumberFromString(value)?.isValid() ? undefined : "This number isn't valid for the chosen country.";
}

/**
 * A country list and a phone number. `onChange` gives the number with its country code
 * (+923001234567). Pasting a number that starts with + chooses its country. A number saved
 * earlier without a country code stays as it was until someone changes it.
 */
export default function PhoneField({
  label,
  value,
  onChange,
  error,
  hint,
  required,
  disabled,
  defaultCountry = "PK",
  className = "",
  autoComplete = "tel-national",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  required?: boolean;
  disabled?: boolean;
  defaultCountry?: CountryCode;
  className?: string;
  autoComplete?: string;
}) {
  const id = useId();
  // The server and the browser can use different country names ("Turkey" or "Türkiye"), so
  // the full list is added only in the browser. Otherwise React finds two different pages.
  const inBrowser = useSyncExternalStore(noUpdates, () => true, () => false);
  const parsed = parsePhoneNumberFromString(value);
  const [chosen, setChosen] = useState<CountryCode | null>(null);
  /** What was typed and the value it made, so typing isn't reformatted but outside changes still show. */
  const [typed, setTyped] = useState<{ text: string; value: string } | null>(null);
  const country = chosen ?? parsed?.country ?? defaultCountry;
  const text = typed && typed.value === value ? typed.text : parsed && value.startsWith("+") ? parsed.formatNational() : value;

  function update(nextText: string, nextCountry: CountryCode) {
    const trimmed = nextText.trim();
    const result = trimmed ? parsePhoneNumberFromString(trimmed, nextCountry) : undefined;
    const international = trimmed.startsWith("+") && result?.country ? result.country : nextCountry;
    const digits = trimmed.replace(/\D/g, "");
    // An unfinished number still gets its country code, so it's checked against the right country.
    const nextValue = !trimmed ? "" : (result?.number ?? (trimmed.startsWith("+") ? `+${digits}` : `+${getCountryCallingCode(nextCountry)}${digits}`));
    setChosen(international);
    setTyped({ text: nextText, value: nextValue });
    onChange(nextValue);
  }

  const example = getExampleNumber(country, examples)?.formatNational();
  const describedBy = [hint && !error ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;

  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-ink">
        {label}
        {required && <span className="text-red-600" aria-hidden="true"> *</span>}
      </label>
      {/* Phone numbers read left to right, in Urdu too. */}
      <div dir="ltr" className="flex gap-2">
        <div className="relative w-28 shrink-0">
          {/* The closed list shows only the code; the open one shows full country names. */}
          <span aria-hidden="true" className={`${fieldControlClass} pointer-events-none block truncate`}>
            {country} +{getCountryCallingCode(country)}
          </span>
          <select
            aria-label={`${label}: country`}
            value={country}
            disabled={disabled}
            onChange={(event) => update(text.trim().startsWith("+") ? "" : text, event.target.value as CountryCode)}
            className="peer absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          >
            {inBrowser
              ? COUNTRIES.map((row) => <option key={row.code} value={row.code}>{`${row.name} (+${row.dial})`}</option>)
              : <option value={country}>{country}</option>}
          </select>
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-xl peer-focus-visible:ring-2 peer-focus-visible:ring-brand-blue" />
        </div>
        <input
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete={autoComplete}
          maxLength={24}
          placeholder={example}
          value={text}
          required={required}
          disabled={disabled}
          onChange={(event) => update(event.target.value, country)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`${fieldControlClass} min-w-0 flex-1`}
        />
      </div>
      {hint && !error && <p id={`${id}-hint`} className="mt-1.5 text-xs leading-5 text-ink-muted">{hint}</p>}
      {error && <p id={`${id}-error`} className="mt-1.5 text-xs font-medium leading-5 text-red-600">{error}</p>}
    </div>
  );
}
