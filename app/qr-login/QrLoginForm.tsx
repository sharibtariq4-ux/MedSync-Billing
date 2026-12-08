"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import MedBotOrb from "../components/MedBotOrb";
import { TwoFactorStep } from "../components/auth/LoginForm";
import { announceNavigation } from "../components/effects/NavigationProgress";
import Alert from "../components/ui/Alert";
import Button from "../components/ui/Button";
import Spinner from "../components/ui/Spinner";
import { formatDateTime } from "../lib/labels";
import { workspaceHome, type ApiRole } from "../lib/roles";
import { previewQrSignIn, signInWithQr, type QrPreview } from "../lib/sign-in-qr-client";

const noUpdates = () => () => undefined;
/**
 * The secret from the scanned link (/qr-login#SECRET). Browsers never send the part after "#"
 * to a server, so it stays out of every request log. Kept here once read, because the address bar
 * is cleared right away (so it isn't left in the browser's history).
 */
let scanned = "";
const readToken = () => {
  const fromLink = window.location.hash.slice(1);
  if (fromLink) scanned = fromLink;
  return scanned;
};

export default function QrLoginForm() {
  const token = useSyncExternalStore(noUpdates, readToken, () => "");
  return <Steps key={token} token={token} />;
}

function Steps({ token }: { token: string }) {
  const router = useRouter();
  const [preview, setPreview] = useState<QrPreview | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [challenge, setChallenge] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    // Remove the secret from the address bar and history; it's kept in memory for this page.
    if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
    let cancelled = false;
    previewQrSignIn(token)
      .then((result) => {
        if (!cancelled) setPreview(result);
      })
      .catch((previewError: unknown) => {
        if (!cancelled) setError(previewError instanceof Error ? previewError.message : "This QR code can't be used.");
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  function open(role: ApiRole) {
    announceNavigation();
    router.replace(workspaceHome(role));
  }

  async function signIn() {
    setSubmitting(true);
    setError("");
    try {
      const result = await signInWithQr(token);
      if ("twoFactorRequired" in result) {
        setSubmitting(false);
        setChallenge(result.challenge);
        return;
      }
      open(result.user.role);
    } catch (signInError) {
      setSubmitting(false);
      setError(signInError instanceof Error ? signInError.message : "Sign-in failed. Please try again.");
    }
  }

  const mark = <MedBotOrb size={64} />;
  if (challenge) {
    // The code is already used; two-step verification finishes the sign-in.
    return <TwoFactorStep mark={mark} challenge={challenge} onBack={() => router.replace("/login")} onSignedIn={open} />;
  }

  return (
    <div data-qr-login>
      <div className="text-center">
        <div className="flex justify-center">{mark}</div>
        <h2 className="mt-5 text-3xl font-bold tracking-tight text-ink">Sign in with a QR code</h2>
      </div>

      <div className="mt-8 space-y-5">
        {!token && (
          <Alert tone="info" title="Scan a sign-in QR code">
            Open this page by scanning a MedSync sign-in QR code with your phone&apos;s camera. You can make one on your
            My Profile page, or ask your hospital&apos;s administrator.
          </Alert>
        )}

        {token && !preview && !error && (
          <p role="status" className="flex items-center justify-center gap-2 text-sm text-ink-muted">
            <Spinner size="sm" /> Checking the QR code…
          </p>
        )}

        {preview && (
          <dl className="space-y-3 rounded-2xl border border-line p-4 text-sm" data-qr-preview>
            {([
              ["Name", preview.name],
              ["Portal", preview.roleName],
              ["Hospital", preview.hospital],
              ["Code works until", formatDateTime(preview.expiresAt)],
            ] as const).map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4">
                <dt className="text-ink-muted">{label}</dt>
                <dd className="text-end font-semibold text-ink" dir="auto">{value}</dd>
              </div>
            ))}
          </dl>
        )}

        {error && <Alert tone="error">{error}</Alert>}

        {preview && !error && (
          <>
            <Button size="lg" fullWidth loading={submitting} loadingLabel="Signing in…" onClick={() => void signIn()}>
              Sign in to the {preview.roleName} portal
            </Button>
            <p className="text-center text-xs leading-5 text-ink-muted">
              Not you, or didn&apos;t expect this? Close this page. The code works only once.
            </p>
          </>
        )}
      </div>

      <div className="mt-6 border-t border-line pt-5 text-center text-sm">
        <Link href="/login" className="font-semibold text-brand-blue hover:text-teal">Sign in with your password instead</Link>
      </div>
    </div>
  );
}
