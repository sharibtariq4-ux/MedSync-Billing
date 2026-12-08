// Website › shared component (public website)
// What it does: The contact form on the public website.
"use client";

import { useId, useState, type SubmitEvent } from "react";
import { Send } from "lucide-react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import TextField, { fieldControlClass } from "../ui/TextField";
import { ApiError, submitContactMessage, type ContactMessage } from "../../lib/api-client";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MESSAGE_MAX = 5000;

const emptyForm: ContactMessage = { name: "", email: "", subject: "", message: "" };
type Errors = Partial<Record<keyof ContactMessage, string>>;

/** Mirrors CreateContactMessageDto; the API validates again. */
function validate(form: ContactMessage): Errors {
  const errors: Errors = {};
  if (form.name.trim().length < 2) errors.name = "Enter your name.";
  if (!EMAIL_PATTERN.test(form.email.trim())) errors.email = "Enter a valid email address.";
  if (form.subject.trim().length < 3) errors.subject = "Enter a subject (at least 3 characters).";
  if (form.message.trim().length < 10) errors.message = "Write at least 10 characters.";
  return errors;
}

/** The contact form, or with `question` a shorter one that only asks for a question. */
export default function ContactForm({ question = false }: { question?: boolean }) {
  const messageId = useId();
  const blank = question ? { ...emptyForm, subject: "Website question" } : emptyForm;
  const [form, setForm] = useState<ContactMessage>(blank);
  const [website, setWebsite] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [failure, setFailure] = useState("");

  function update(key: keyof ContactMessage, value: string) {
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

    setStatus("sending");
    try {
      await submitContactMessage({
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        subject: form.subject.trim(),
        message: form.message.trim(),
        website,
      });
      setForm(blank);
      setStatus("sent");
    } catch (error) {
      setStatus("idle");
      setFailure(
        error instanceof ApiError && error.status === 429
          ? "You've sent several messages in a short time. Please wait a few minutes and try again."
          : error instanceof ApiError && error.status === 404
            ? "The contact service isn't available right now. Please reach us on Instagram instead."
            : error instanceof Error
              ? error.message
              : "Your message could not be sent. Please try again.",
      );
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          label="Name"
          name="name"
          autoComplete="name"
          maxLength={120}
          value={form.name}
          onChange={(event) => update("name", event.target.value)}
          error={errors.name}
          required
        />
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
      </div>

      {!question && (
        <TextField
          label="Subject"
          name="subject"
          maxLength={150}
          value={form.subject}
          onChange={(event) => update("subject", event.target.value)}
          error={errors.subject}
          required
        />
      )}

      {/* Hidden from people and screen readers; only spam bots fill it in. */}
      <div className="hidden" aria-hidden="true">
        <label>
          Leave this empty
          <input type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} />
        </label>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-3">
          <label htmlFor={messageId} className="text-sm font-semibold text-ink">
            {question ? "Your question" : "Message"}<span className="text-red-600" aria-hidden="true"> *</span>
          </label>
          <span className="text-xs text-ink-muted" aria-live="polite">
            {form.message.length}/{MESSAGE_MAX}
          </span>
        </div>
        <textarea
          id={messageId}
          name="message"
          rows={5}
          maxLength={MESSAGE_MAX}
          required
          value={form.message}
          onChange={(event) => update("message", event.target.value)}
          aria-invalid={errors.message ? true : undefined}
          aria-describedby={errors.message ? `${messageId}-error` : undefined}
          className={`${fieldControlClass} resize-y`}
        />
        {errors.message && (
          <p id={`${messageId}-error`} className="mt-1.5 text-xs font-medium text-red-600">{errors.message}</p>
        )}
      </div>

      {status === "sent" && (
        <Alert tone="success" title={question ? "Question received" : "Message received"}>
          Thank you for reaching out. We&apos;ll reply by email.
        </Alert>
      )}
      {failure && <Alert tone="error">{failure}</Alert>}

      <Button
        type="submit"
        size="lg"
        fullWidth
        loading={status === "sending"}
        loadingLabel="Sending…"
        icon={<Send className="size-4" aria-hidden="true" />}
      >
        {question ? "Send question" : "Send message"}
      </Button>
    </form>
  );
}
