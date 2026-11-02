"use client";

import { Suspense, useEffect, useState, type SubmitEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import AuthLayout from "../../components/AuthLayout";
import MedSyncMark from "../../components/MedSyncMark";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Spinner from "../../components/ui/Spinner";
import TextField from "../../components/ui/TextField";
import { acceptInvitation, previewInvitation, type InvitationPreview } from "../../lib/api-client";
import { ROLE_LABELS, workspaceHome } from "../../lib/roles";

const MIN_PASSWORD = 12;

export default function AcceptInvitationPage() {
  return (
    <Suspense fallback={null}>
      <AcceptInvitation />
    </Suspense>
  );
}

function AcceptInvitation() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [loadError, setLoadError] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    previewInvitation(token)
      .then((result) => {
        if (cancelled) return;
        setPreview(result);
        setFirstName(result.firstName ?? "");
        setLastName(result.lastName ?? "");
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : "This invitation could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    const nextErrors: Record<string, string> = {};
    if (!firstName.trim()) nextErrors.firstName = "Enter your first name.";
    if (!lastName.trim()) nextErrors.lastName = "Enter your last name.";
    if (password.length < MIN_PASSWORD) nextErrors.password = `Use at least ${MIN_PASSWORD} characters.`;
    if (confirmPassword !== password) nextErrors.confirmPassword = "Passwords do not match.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSubmitting(true);
    try {
      const { user } = await acceptInvitation({
        token,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        password,
      });
      router.replace(workspaceHome(user.role));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The invitation could not be accepted.");
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      badge="You've been invited"
      headline="Join your team on"
      accent="MedSync Billing."
      intro="Set up your account to access the workspace your organization has prepared for your role."
      items={[
        { title: "Confirm your details", text: "Your name appears on records you create and in the audit trail." },
        { title: "Choose a strong password", text: "Use a passphrase of at least 12 characters that you don't use elsewhere." },
        { title: "Start in your workspace", text: "You'll go straight to the dashboard for your role." },
      ]}
    >
      <MedSyncMark />

      {!preview && !loadError && (
        <div className="mt-8 flex items-center gap-3 text-sm text-ink-muted">
          <Spinner size="sm" /> Checking your invitation…
        </div>
      )}

      {loadError && (
        <div className="mt-6 space-y-4">
          <h2 className="text-2xl font-bold tracking-tight text-ink">Invitation unavailable</h2>
          <Alert tone="error">{loadError}</Alert>
          <Link href="/login" className="inline-block text-sm font-semibold text-brand-blue hover:text-teal">
            Go to sign in →
          </Link>
        </div>
      )}

      {preview && (
        <>
          <h2 className="mt-5 text-3xl font-bold tracking-tight text-ink">
            Join {preview.organizationName}
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            You&apos;re joining as <strong className="text-ink">{ROLE_LABELS[preview.role]}</strong> with{" "}
            <strong className="text-ink">{preview.email}</strong>. This link expires{" "}
            {new Date(preview.expiresAt).toLocaleDateString(undefined, { dateStyle: "medium" })}.
          </p>

          <form noValidate onSubmit={handleSubmit} className="mt-7 space-y-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField
                label="First name"
                autoComplete="given-name"
                maxLength={80}
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
                error={errors.firstName}
                required
              />
              <TextField
                label="Last name"
                autoComplete="family-name"
                maxLength={80}
                value={lastName}
                onChange={(event) => setLastName(event.target.value)}
                error={errors.lastName}
                required
              />
            </div>
            <TextField
              label="Password"
              type="password"
              autoComplete="new-password"
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              hint={`At least ${MIN_PASSWORD} characters.`}
              error={errors.password}
              required
            />
            <TextField
              label="Confirm password"
              type="password"
              autoComplete="new-password"
              maxLength={128}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              error={errors.confirmPassword}
              required
            />

            {message && <Alert tone="error">{message}</Alert>}

            <Button type="submit" size="lg" fullWidth loading={submitting} loadingLabel="Setting up your account…">
              Accept invitation
            </Button>
          </form>
        </>
      )}
    </AuthLayout>
  );
}
