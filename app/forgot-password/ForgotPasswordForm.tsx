"use client";

import { useState, type SubmitEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { KeyRound, MailCheck } from "lucide-react";
import Alert from "../components/ui/Alert";
import Button from "../components/ui/Button";
import TextField from "../components/ui/TextField";
import { EMAIL_PATTERN } from "../components/auth/registration";
import { requestPasswordReset } from "../lib/api-client";
import { findPortal, portalLoginPath } from "../lib/portals";

export default function ForgotPasswordForm() {
  const searchParams = useSearchParams();
  const portal = findPortal(searchParams.get("portal") ?? "");
  const loginHref = portal ? portalLoginPath(portal.slug) : "/login";
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState("");

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    if (!EMAIL_PATTERN.test(email.trim())) {
      setFieldError("Enter a valid email address.");
      return;
    }
    setFieldError("");
    setSubmitting(true);
    try {
      const normalized = email.trim().toLowerCase();
      await requestPasswordReset(normalized);
      setSentTo(normalized);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "We couldn't send the reset email. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (sentTo) {
    return (
      <div className="medsync-enter text-center">
        <MailCheck className="mx-auto size-14 text-teal" aria-hidden="true" />
        <h2 className="mt-5 text-2xl font-bold text-ink">Check your email</h2>
        <p className="mt-3 text-sm leading-6 text-ink-muted">
          If an account exists for <span className="font-semibold text-ink">{sentTo}</span>, we&apos;ve sent a link to
          reset its password. The link works once and expires in 30 minutes.
        </p>
        <Link href={loginHref} className="medsync-primary-action mt-7 inline-flex h-12 items-center rounded-xl px-6 text-sm font-semibold">
          Back to login
        </Link>
        <p className="mt-4 text-xs text-ink-muted">
          Nothing arrived?{" "}
          <button type="button" onClick={() => setSentTo("")} className="font-semibold text-brand-blue hover:text-teal">
            Try again
          </button>
        </p>
      </div>
    );
  }

  return (
    <>
      <span className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-linear-to-br from-teal to-brand-blue text-white shadow-lg shadow-brand-blue/25">
        <KeyRound className="size-8" aria-hidden="true" />
      </span>
      <h2 className="mt-5 text-center text-3xl font-bold tracking-tight text-ink">Forgot your password?</h2>
      <p className="mt-2 text-center text-sm leading-6 text-ink-muted">
        Enter your account&apos;s email and we&apos;ll send you a link to choose a new one.
      </p>
      <form noValidate onSubmit={handleSubmit} className="mt-8 space-y-5">
        <TextField
          label="Email address"
          type="email"
          name="email"
          autoComplete="email"
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={fieldError}
          required
        />
        {message && <Alert tone="error">{message}</Alert>}
        <Button type="submit" size="lg" fullWidth loading={submitting} loadingLabel="Sending link…">
          Send reset link
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-ink-muted">
        Remembered it?{" "}
        <Link href={loginHref} className="font-semibold text-brand-blue hover:text-teal">Log in</Link>
      </p>
    </>
  );
}
