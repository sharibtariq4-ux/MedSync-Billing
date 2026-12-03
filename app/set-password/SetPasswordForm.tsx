"use client";

import { useEffect, useState, type SubmitEvent } from "react";
import { useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import Alert from "../components/ui/Alert";
import Button from "../components/ui/Button";
import TextField from "../components/ui/TextField";
import { MIN_PASSWORD } from "../components/auth/registration";
import { chooseFirstPassword, getCurrentUser, logout, type CurrentUser } from "../lib/api-client";
import { workspaceHome } from "../lib/roles";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Shown once, right after someone signs in with the hospital's starter key. */
export default function SetPasswordForm() {
  const router = useRouter();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string; email?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getCurrentUser()
      .then((current) => {
        if (cancelled) return;
        if (!current) return router.replace("/login");
        // Already has their own password: nothing to do here.
        if (!current.firstSignIn) return router.replace(workspaceHome(current.role));
        setUser(current);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : "Your sign-in could not be checked.");
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  const needsEmail = user?.firstSignIn?.needsEmail ?? false;

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    setFailure(null);
    const nextErrors: typeof errors = {};
    if (password.length < MIN_PASSWORD) nextErrors.password = `Use at least ${MIN_PASSWORD} characters.`;
    if (confirm !== password) nextErrors.confirm = "Passwords do not match.";
    if (needsEmail && !EMAIL.test(email.trim())) nextErrors.email = "Enter your email address.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSubmitting(true);
    try {
      await chooseFirstPassword({ password, ...(needsEmail ? { email: email.trim() } : {}) });
      router.replace(workspaceHome(user.role));
    } catch (error) {
      setSubmitting(false);
      setFailure(error instanceof Error ? error.message : "Your password could not be saved. Please try again.");
    }
  }

  if (loadError) {
    return <Alert tone="error">{loadError}</Alert>;
  }
  if (!user) {
    return <p role="status" className="text-center text-sm text-ink-muted">Checking your sign-in…</p>;
  }

  return (
    <>
      <span className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-linear-to-br from-teal to-brand-blue text-white shadow-lg shadow-brand-blue/25">
        <KeyRound className="size-8" aria-hidden="true" />
      </span>
      <h2 className="mt-5 text-center text-3xl font-bold tracking-tight text-ink">Choose your own password</h2>
      <p className="mt-2 text-center text-sm leading-6 text-ink-muted">
        {user.memberCode ? (
          <>Your ID is <strong className="font-semibold text-ink">{user.memberCode}</strong>. Keep it, you&apos;ll sign in with it.</>
        ) : (
          "You'll sign in with your ID and this password from now on."
        )}
      </p>
      <form noValidate onSubmit={handleSubmit} className="mt-8 space-y-5">
        {needsEmail && (
          <TextField
            label="Your email"
            type="email"
            name="email"
            autoComplete="email"
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            hint="Used for password resets and important notices."
            error={errors.email}
            required
          />
        )}
        <TextField
          label="New password"
          type="password"
          name="password"
          autoComplete="new-password"
          maxLength={128}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          hint={`At least ${MIN_PASSWORD} characters. Don't reuse the shared key.`}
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
        {failure && <Alert tone="error">{failure}</Alert>}
        <Button type="submit" size="lg" fullWidth loading={submitting} loadingLabel="Saving…">
          Save and continue
        </Button>
        <button
          type="button"
          onClick={() => void logout().then(() => router.replace("/portals"))}
          className="block w-full text-center text-sm font-semibold text-ink-muted hover:text-ink"
        >
          Sign out
        </button>
      </form>
    </>
  );
}
