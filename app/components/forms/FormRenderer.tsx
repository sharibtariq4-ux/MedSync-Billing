// Website › shared component (components › forms)
// What it does: Fills in an intake, consent or questionnaire form, and shows completed answers.
"use client";

import { useId, useState, type SubmitEvent } from "react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import { fieldControlClass } from "../ui/TextField";
import type { FormAnswers, FormField } from "../../lib/records-client";

/**
 * Renders a form's fields for completion. Signatures are typed full names (with the
 * time and IP recorded by the server), which is what the patient sees as "signing".
 */
export function FormRenderer({
  fields,
  submitLabel = "Submit form",
  onSubmit,
}: {
  fields: FormField[];
  submitLabel?: string;
  onSubmit: (answers: FormAnswers, signatureName: string | undefined) => Promise<void>;
}) {
  const formId = useId();
  const [answers, setAnswers] = useState<FormAnswers>({});
  const [signature, setSignature] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const set = (id: string, value: FormAnswers[string]) => {
    setAnswers((current) => ({ ...current, [id]: value }));
    if (errors[id]) setErrors((current) => ({ ...current, [id]: "" }));
  };

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: Record<string, string> = {};
    for (const field of fields) {
      if (!field.required || field.type === "heading") continue;
      const value = answers[field.id];
      if (field.type === "signature" && !signature.trim()) next[field.id] = "Type your full name to sign.";
      else if (field.type === "consent" && value !== true) next[field.id] = "Please agree to continue.";
      else if (field.type !== "signature" && field.type !== "consent" && (value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length))) {
        next[field.id] = "This is required.";
      }
    }
    setErrors(next);
    if (Object.keys(next).length) {
      setFailure("Some required answers are missing.");
      return;
    }
    setSubmitting(true);
    setFailure("");
    try {
      await onSubmit(answers, signature.trim() || undefined);
    } catch (submitError) {
      setFailure(submitError instanceof Error ? submitError.message : "The form could not be submitted.");
      setSubmitting(false);
    }
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-5">
      {fields.map((field) => {
        const id = `${formId}-${field.id}`;
        const error = errors[field.id];
        const label = (
          <span className="mb-1.5 block text-sm font-semibold text-ink">
            {field.label}
            {field.required && <span className="text-red-600" aria-hidden="true"> *</span>}
          </span>
        );
        const help = field.help ? <span className="mt-1 block text-xs text-ink-muted">{field.help}</span> : null;
        const errorText = error ? <span role="alert" className="mt-1 block text-xs font-medium text-red-600">{error}</span> : null;
        const value = answers[field.id];

        switch (field.type) {
          case "heading":
            return <h3 key={field.id} className="border-b border-line pb-1 pt-2 text-base font-bold text-ink">{field.label}</h3>;
          case "text":
          case "date":
          case "number":
            return (
              <label key={field.id} htmlFor={id} className="block">
                {label}
                <input
                  id={id}
                  type={field.type === "text" ? "text" : field.type}
                  className={fieldControlClass}
                  value={(value as string | number | undefined) ?? ""}
                  onChange={(event) => set(field.id, event.target.value)}
                  aria-invalid={error ? true : undefined}
                />
                {help}
                {errorText}
              </label>
            );
          case "textarea":
            return (
              <label key={field.id} htmlFor={id} className="block">
                {label}
                <textarea id={id} rows={3} className={`${fieldControlClass} resize-y`} value={(value as string | undefined) ?? ""} onChange={(event) => set(field.id, event.target.value)} aria-invalid={error ? true : undefined} />
                {help}
                {errorText}
              </label>
            );
          case "yesno":
          case "choice":
            return (
              <fieldset key={field.id}>
                <legend>{label}</legend>
                <div className="flex flex-wrap gap-2">
                  {(field.type === "yesno" ? ["yes", "no"] : field.options ?? []).map((option) => (
                    <label key={option} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${value === option ? "border-brand-blue bg-brand-blue/5" : "border-line"}`}>
                      <input type="radio" name={id} value={option} checked={value === option} onChange={() => set(field.id, option)} />
                      {field.type === "yesno" ? (option === "yes" ? "Yes" : "No") : option}
                    </label>
                  ))}
                </div>
                {help}
                {errorText}
              </fieldset>
            );
          case "multichoice": {
            const picked = Array.isArray(value) ? value : [];
            return (
              <fieldset key={field.id}>
                <legend>{label}</legend>
                <div className="flex flex-wrap gap-2">
                  {(field.options ?? []).map((option) => (
                    <label key={option} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${picked.includes(option) ? "border-brand-blue bg-brand-blue/5" : "border-line"}`}>
                      <input
                        type="checkbox"
                        checked={picked.includes(option)}
                        onChange={(event) => set(field.id, event.target.checked ? [...picked, option] : picked.filter((item) => item !== option))}
                      />
                      {option}
                    </label>
                  ))}
                </div>
                {help}
                {errorText}
              </fieldset>
            );
          }
          case "consent":
            return (
              <div key={field.id}>
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 text-sm text-ink">
                  <input type="checkbox" className="mt-0.5" checked={value === true} onChange={(event) => set(field.id, event.target.checked)} />
                  <span>{field.label}{field.required && <span className="text-red-600" aria-hidden="true"> *</span>}</span>
                </label>
                {help}
                {errorText}
              </div>
            );
          case "signature":
            return (
              <label key={field.id} htmlFor={id} className="block rounded-2xl border border-line bg-surface-muted p-4">
                {label}
                <input
                  id={id}
                  className={`${fieldControlClass} font-serif text-lg italic`}
                  placeholder="Type your full name"
                  autoComplete="name"
                  value={signature}
                  onChange={(event) => {
                    setSignature(event.target.value);
                    if (errors[field.id]) setErrors((current) => ({ ...current, [field.id]: "" }));
                  }}
                />
                <span className="mt-1 block text-xs text-ink-muted">Typing your name here is your electronic signature. The date and time are recorded.</span>
                {errorText}
              </label>
            );
          default:
            return null;
        }
      })}
      {failure && <Alert tone="error">{failure}</Alert>}
      <Button type="submit" size="lg" loading={submitting} loadingLabel="Submitting…">{submitLabel}</Button>
    </form>
  );
}

/** A completed form, read-only: questions and answers, plus the signature. */
export function FormAnswersView({ fields, answers, signatureName, signedAt }: { fields: FormField[]; answers: FormAnswers | null; signatureName: string | null; signedAt: string | null }) {
  const show = (field: FormField) => {
    const value = answers?.[field.id];
    if (value === null || value === undefined || value === "") return <span className="text-ink-muted">—</span>;
    if (typeof value === "boolean") return value ? "Agreed" : "Not agreed";
    if (Array.isArray(value)) return value.join(", ") || "—";
    if (value === "yes") return "Yes";
    if (value === "no") return "No";
    return String(value);
  };
  return (
    <dl className="space-y-3 text-sm">
      {fields.map((field) =>
        field.type === "heading" ? (
          <h3 key={field.id} className="border-b border-line pb-1 pt-2 font-bold text-ink">{field.label}</h3>
        ) : field.type === "signature" ? (
          <div key={field.id} className="rounded-xl bg-surface-muted p-3">
            <dt className="text-xs text-ink-muted">{field.label}</dt>
            <dd className="font-serif text-lg italic text-ink">{signatureName ?? "Not signed"}</dd>
            {signedAt && <dd className="text-xs text-ink-muted">Signed {new Date(signedAt).toLocaleString()}</dd>}
          </div>
        ) : (
          <div key={field.id}>
            <dt className="text-xs text-ink-muted">{field.label}</dt>
            <dd className="whitespace-pre-wrap text-ink">{show(field)}</dd>
          </div>
        ),
      )}
    </dl>
  );
}
