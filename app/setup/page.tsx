"use client";

import { useState, type SubmitEvent } from "react";
import { useRouter } from "next/navigation";
import AuthLayout from "../components/AuthLayout";
import MedSyncMark from "../components/MedSyncMark";
import Alert from "../components/ui/Alert";
import Button from "../components/ui/Button";
import TextField from "../components/ui/TextField";
import { bootstrapOrganization } from "../lib/api-client";
import { workspaceHome } from "../lib/roles";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 12;

function toSlug(value: string): string {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 63);
}

/**
 * One-time creation of the organization and its first administrator. The API
 * refuses this once any organization exists, and requires the server's
 * BOOTSTRAP_TOKEN, so this page is inert after setup.
 */
export default function SetupPage() {
  const router = useRouter();
  const [organizationName, setOrganizationName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [bootstrapToken, setBootstrapToken] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    const nextErrors: Record<string, string> = {};
    if (organizationName.trim().length < 2) nextErrors.organizationName = "Enter your organization's name.";
    if (slug.length < 3 || !SLUG_PATTERN.test(slug)) nextErrors.slug = "Use at least 3 lowercase letters, numbers or hyphens.";
    if (!EMAIL_PATTERN.test(email.trim())) nextErrors.email = "Enter a valid email address.";
    if (password.length < MIN_PASSWORD) nextErrors.password = `Use at least ${MIN_PASSWORD} characters.`;
    if (bootstrapToken.trim().length < 16) nextErrors.bootstrapToken = "Enter the setup token from the server's configuration.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSubmitting(true);
    try {
      const { user } = await bootstrapOrganization({
        organizationName: organizationName.trim(),
        organizationSlug: slug,
        email: email.trim().toLowerCase(),
        password,
        bootstrapToken: bootstrapToken.trim(),
      });
      router.replace(workspaceHome(user.role));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Setup failed.");
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      badge="First-time setup"
      headline="Set up your organization on"
      accent="MedSync Billing."
      intro="Create your organization and its first administrator. You'll invite the rest of your team from the admin workspace."
      items={[
        { title: "Name your organization", text: "Its code is what patients enter to register for your portal." },
        { title: "Create the administrator", text: "This account manages users, roles and organization settings." },
        { title: "Invite your team", text: "Doctors, receptionists and billing staff join by invitation." },
      ]}
    >
      <MedSyncMark />
      <h2 className="mt-5 text-3xl font-bold tracking-tight text-ink">Create your organization</h2>
      <p className="mt-2 text-sm leading-6 text-ink-muted">
        This can be done only once, and requires the setup token configured on your server.
      </p>

      <form noValidate onSubmit={handleSubmit} className="mt-7 space-y-5">
        <TextField
          label="Organization name"
          maxLength={120}
          placeholder="Riverside Family Care"
          value={organizationName}
          onChange={(event) => {
            setOrganizationName(event.target.value);
            if (!slugEdited) setSlug(toSlug(event.target.value));
          }}
          error={errors.organizationName}
          required
        />
        <TextField
          label="Practice code"
          maxLength={63}
          autoCapitalize="none"
          spellCheck={false}
          value={slug}
          onChange={(event) => {
            setSlugEdited(true);
            setSlug(toSlug(event.target.value));
          }}
          hint="Patients enter this code when registering for your portal."
          error={errors.slug}
          required
        />
        <TextField
          label="Administrator email"
          type="email"
          autoComplete="email"
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
          required
        />
        <TextField
          label="Administrator password"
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
          label="Setup token"
          type="password"
          autoComplete="off"
          maxLength={256}
          value={bootstrapToken}
          onChange={(event) => setBootstrapToken(event.target.value)}
          hint="The BOOTSTRAP_TOKEN value from backend/.env. Remove it from the server after setup."
          error={errors.bootstrapToken}
          required
        />

        {message && <Alert tone="error">{message}</Alert>}

        <Button type="submit" size="lg" fullWidth loading={submitting} loadingLabel="Creating organization…">
          Create organization
        </Button>
      </form>
    </AuthLayout>
  );
}
