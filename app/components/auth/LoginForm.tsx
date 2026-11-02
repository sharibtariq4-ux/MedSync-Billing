"use client";

import { Suspense, useState, type ReactNode, type SubmitEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import MedBotOrb from "../MedBotOrb";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import TextField from "../ui/TextField";
import { login } from "../../lib/api-client";
import { safeNextPath, workspaceHome } from "../../lib/roles";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type LoginFormProps = {
  /** Shown above the heading; defaults to the MedBot orb. */
  mark?: ReactNode;
  title?: string;
  subtitle?: string;
  /** Help text under the form. */
  footer?: ReactNode;
};

/** Email and password sign-in. The workspace opened afterwards follows the server-confirmed role. */
export default function LoginForm(props: LoginFormProps) {
  return (
    <Suspense fallback={null}>
      <LoginFormInner {...props} />
    </Suspense>
  );
}

function LoginFormInner({
  mark = <MedBotOrb size={64} />,
  title = "Welcome back",
  subtitle = "Sign in to continue to MedSync Billing.",
  footer,
}: LoginFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const sessionEnded = searchParams.get("next") !== null;

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    const errors: typeof fieldErrors = {};
    if (!EMAIL_PATTERN.test(email.trim())) errors.email = "Enter a valid email address.";
    if (!password) errors.password = "Enter your password.";
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;

    setSubmitting(true);
    try {
      const { user } = await login(email.trim().toLowerCase(), password);
      router.replace(safeNextPath(searchParams.get("next")) ?? workspaceHome(user.role));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sign-in failed. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="text-center">
        <div className="flex justify-center">{mark}</div>
        <h2 className="mt-5 text-3xl font-bold tracking-tight text-ink">{title}</h2>
        <p className="mt-2 text-sm leading-6 text-ink-muted">{subtitle}</p>
      </div>

      <form noValidate onSubmit={handleSubmit} className="mt-8 space-y-5">
        {sessionEnded && !message && (
          <Alert tone="info">Please sign in to continue. For your security, sessions end after a period of inactivity.</Alert>
        )}

        <TextField
          label="Email address"
          type="email"
          name="email"
          autoComplete="email"
          placeholder="you@practice.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={fieldErrors.email}
          required
        />

        <TextField
          label="Password"
          type="password"
          name="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={fieldErrors.password}
          required
        />

        {message && <Alert tone="error">{message}</Alert>}

        <Button type="submit" size="lg" fullWidth loading={submitting} loadingLabel="Signing in…">
          Sign in securely
        </Button>
      </form>

      <div className="mt-6 space-y-2 border-t border-line pt-5 text-center text-xs leading-5 text-ink-muted">
        {footer ?? (
          <p>Staff accounts are created by invitation from your organization&apos;s administrator.</p>
        )}
        <p>Forgot your password? Contact your administrator to reset access.</p>
      </div>
    </>
  );
}
