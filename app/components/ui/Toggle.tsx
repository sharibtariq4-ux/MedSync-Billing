// Website › shared component (components › ui)
// What it does: An on/off switch.
"use client";

import { useId } from "react";

/** Accessible on/off switch (a checkbox with role="switch"). */
export default function Toggle({
  label,
  description,
  checked,
  onChange,
  disabled,
  hideLabel,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Keep the label for screen readers only (e.g. inside a table cell). */
  hideLabel?: boolean;
}) {
  const id = useId();
  return (
    <div className={`flex items-start gap-3 ${disabled ? "opacity-60" : ""}`}>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={description ? `${id}-description` : undefined}
        aria-label={hideLabel ? label : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:cursor-not-allowed ${
          checked ? "bg-brand-blue" : "bg-slate-300 dark:bg-slate-600"
        }`}
      >
        <span
          aria-hidden="true"
          className={`size-5 rounded-full bg-white shadow transition ${checked ? "translate-x-[22px]" : "translate-x-0.5"}`}
        />
      </button>
      {!hideLabel && (
        <div className="min-w-0">
          <label htmlFor={id} className="text-sm font-medium text-ink">{label}</label>
          {description && (
            <p id={`${id}-description`} className="mt-0.5 text-xs leading-5 text-ink-muted">{description}</p>
          )}
        </div>
      )}
    </div>
  );
}
