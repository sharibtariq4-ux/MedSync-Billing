// Website › shared component (components › ui)
// What it does: The standard text field with label, hint and error.
"use client";

import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";

const fieldBaseClass =
  "medsync-field rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink placeholder:text-ink-muted/70 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-red-500";

/** For toolbars and inline controls that set their own width (w-auto, w-44, ...). */
export const inlineFieldClass = fieldBaseClass;

export const fieldControlClass = `${fieldBaseClass} w-full`;

type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> & {
  label: string;
  hint?: ReactNode;
  error?: string;
  /** Rendered at the right of the label row, e.g. a "Forgot password?" link. */
  labelAside?: ReactNode;
};

export default function TextField({
  label,
  hint,
  error,
  labelAside,
  className = "",
  type = "text",
  ...props
}: TextFieldProps) {
  const id = useId();
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === "password";
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ") || undefined;

  return (
    <div className={className}>
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold text-ink">
          {label}
          {props.required && <span className="text-red-600" aria-hidden="true"> *</span>}
        </label>
        {labelAside}
      </div>
      <div className="relative">
        <input
          id={id}
          type={isPassword && revealed ? "text" : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`${fieldControlClass} ${isPassword ? "pr-16" : ""}`}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setRevealed((value) => !value)}
            aria-label={revealed ? "Hide password" : "Show password"}
            aria-pressed={revealed}
            className="absolute inset-y-0 right-2 my-auto h-8 rounded-lg px-2 text-xs font-semibold text-ink-muted hover:bg-surface-muted hover:text-brand-blue"
          >
            {revealed ? "Hide" : "Show"}
          </button>
        )}
      </div>
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1.5 text-xs leading-5 text-ink-muted">{hint}</p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-xs font-medium leading-5 text-red-600">{error}</p>
      )}
    </div>
  );
}
