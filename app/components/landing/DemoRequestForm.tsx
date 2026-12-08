// Website › shared component (public website)
// What it does: The demo request form on the public website.
"use client";

import { useId, useState, type SubmitEvent } from "react";
import { CalendarCheck } from "lucide-react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import PhoneField, { phoneError } from "../ui/PhoneField";
import TextField, { fieldControlClass } from "../ui/TextField";
import { ApiError, submitContactMessage } from "../../lib/api-client";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ROLES = ["Practice owner or manager", "Doctor or provider", "Billing specialist", "Receptionist", "Other"];
const SIZES = ["Just me", "2–5 providers", "6–20 providers", "More than 20 providers"];
const TIMES = ["Any time", "Morning", "Afternoon", "Evening"];

type Form = {
  name: string;
  email: string;
  practice: string;
  phone: string;
  role: string;
  size: string;
  time: string;
  notes: string;
};
type Errors = Partial<Record<keyof Form, string>>;

const empty: Form = { name: "", email: "", practice: "", phone: "", role: ROLES[0], size: SIZES[1], time: TIMES[0], notes: "" };

function validate(form: Form): Errors {
  const errors: Errors = {};
  if (form.name.trim().length < 2) errors.name = "Enter your name.";
  if (!EMAIL_PATTERN.test(form.email.trim())) errors.email = "Enter a valid email address.";
  if (form.practice.trim().length < 2) errors.practice = "Enter your practice or organization name.";
  const phoneProblem = phoneError(form.phone);
  if (phoneProblem) errors.phone = phoneProblem;
  return errors;
}

function SelectField({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-ink">{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={fieldControlClass}>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </div>
  );
}

/** Sends a demo request through the existing contact endpoint (POST /contact). */
export default function DemoRequestForm() {
  const notesId = useId();
  const [form, setForm] = useState<Form>(empty);
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [failure, setFailure] = useState("");

  function update(key: keyof Form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
    if (status === "sent") setStatus("idle");
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFailure("");
    const nextErrors = validate(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const message = [
      "Demo request",
      `Practice: ${form.practice.trim()}`,
      `Role: ${form.role}`,
      `Practice size: ${form.size}`,
      `Preferred time: ${form.time}`,
      form.phone.trim() ? `Phone: ${form.phone.trim()}` : "",
      form.notes.trim() ? `\nNotes:\n${form.notes.trim()}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    setStatus("sending");
    try {
      await submitContactMessage({
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        subject: `Demo request: ${form.practice.trim()}`.slice(0, 150),
        message: message.slice(0, 5000),
      });
      setForm(empty);
      setStatus("sent");
    } catch (error) {
      setStatus("idle");
      setFailure(
        error instanceof ApiError && error.status === 429
          ? "You've sent several requests in a short time. Please wait a few minutes and try again."
          : error instanceof ApiError && error.status === 404
            ? "The request service isn't available right now. Please reach us on Instagram instead."
            : error instanceof Error
              ? error.message
              : "Your request could not be sent. Please try again.",
      );
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Name" name="name" autoComplete="name" maxLength={120} value={form.name} onChange={(e) => update("name", e.target.value)} error={errors.name} required />
        <TextField label="Work email" type="email" name="email" autoComplete="email" maxLength={254} placeholder="you@practice.com" value={form.email} onChange={(e) => update("email", e.target.value)} error={errors.email} required />
        <TextField label="Practice or organization" name="organization" autoComplete="organization" maxLength={120} value={form.practice} onChange={(e) => update("practice", e.target.value)} error={errors.practice} required />
        <PhoneField label="Phone (optional)" value={form.phone} onChange={(value) => update("phone", value)} error={errors.phone} />
        <SelectField label="Your role" value={form.role} options={ROLES} onChange={(v) => update("role", v)} />
        <SelectField label="Practice size" value={form.size} options={SIZES} onChange={(v) => update("size", v)} />
        <SelectField label="Preferred time for a call" value={form.time} options={TIMES} onChange={(v) => update("time", v)} />
      </div>
      <div>
        <label htmlFor={notesId} className="mb-1.5 block text-sm font-semibold text-ink">What would you like to see? (optional)</label>
        <textarea id={notesId} rows={4} maxLength={3000} value={form.notes} onChange={(e) => update("notes", e.target.value)} className={`${fieldControlClass} resize-y`} />
      </div>

      {status === "sent" && (
        <Alert tone="success" title="Request received">
          Thank you. We&apos;ll email you to arrange a time for your demo.
        </Alert>
      )}
      {failure && <Alert tone="error">{failure}</Alert>}

      <Button type="submit" size="lg" fullWidth loading={status === "sending"} loadingLabel="Sending…" icon={<CalendarCheck className="size-4" aria-hidden="true" />}>
        Request my demo
      </Button>
    </form>
  );
}
