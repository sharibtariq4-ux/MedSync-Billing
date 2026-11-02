"use client";

import { useState, type SubmitEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { LockKeyhole } from "lucide-react";
import Alert from "../components/ui/Alert";
import Button from "../components/ui/Button";
import TextField from "../components/ui/TextField";
import { MIN_PASSWORD } from "../components/auth/registration";
import { ApiError, resetPassword } from "../lib/api-client";
import { portalForRole, portalLoginPath } from "../lib/portals";

export default function ResetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [failure, setFailure] = useState<{ text: string; linkDead: boolean } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFailure(null);
    const nextErrors: typeof errors = {};
    if (password.length < MIN_PASSWORD) nextErrors.password = `Use at least ${MIN_PASSWORD} characters.`;
    if (confirm !== password) nextErrors.confirm = "Passwords do not match.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSubmitting(true);
    try {
      const { role } = await resetPassword(token, password);
      router.replace(`${portalLoginPath(portalForRole(role).slug)}?reset=1`);
    } catch (error) {
      setSubmitting(false);
      setFailure({
        text: error instanceof Error ? error.message : "Your password could not be changed. Please try again.",
        linkDead: error instanceof ApiError && (error.code === "RESET_INVALID" || error.code === "RESET_EXPIRED"),
      });
    }
  }

  if (token.length < 20) {
    return (
      <div className="text-center">
        <h2 className="text-2xl font-bold text-ink">This reset link is incomplete</h2>
        <p className="mt-3 text-sm leading-6 text-ink-muted">
          Open the link exactly as it appears in your email, or request a new one.
        </p>
        <Link href="/forgot-password" className="medsync-primary-action mt-7 inline-flex h-12 items-center rounded-xl px-6 text-sm font-semibold">
          Request a new link
        </Link>
      </div>
    );
  }

  return (
    <>
      <span className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-linear-to-br from-teal to-brand-blue text-white shadow-lg shadow-brand-blue/25">
        <LockKeyhole className="size-8" aria-hidden="true" />
      </span>
      <h2 className="mt-5 text-center text-3xl font-bold tracking-tight text-ink">Choose a new password</h2>
      <p className="mt-2 text-center text-sm leading-6 text-ink-muted">
        You&apos;ll be signed out of every device, then you can log in with the new password.
      </p>
      <form noValidate onSubmit={handleSubmit} className="mt-8 space-y-5">
        <TextField
          label="New password"
          type="password"
          name="password"
          autoComplete="new-password"
          maxLength={128}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          hint={`At least ${MIN_PASSWORD} characters. A passphrase works well.`}
          error={errors.password}
          required
        />
        <TextField
          label="Confirm new password"
          type="password"
          name="confirmPassword"
          autoComplete="new-password"
          maxLength={128}
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          error={errors.confirm}
          required
        />
        {failure && (
          <Alert
            tone="error"
            action={
              failure.linkDead ? (
                <Link href="/forgot-password" className="font-semibold text-brand-blue hover:text-teal">Request a new link →</Link>
              ) : undefined
            }
          >
            {failure.text}
          </Alert>
        )}
        <Button type="submit" size="lg" fullWidth loading={submitting} loadingLabel="Saving…">
          Save new password
        </Button>
      </form>
    </>
  );
}
