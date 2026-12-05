"use client";

import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, MailCheck } from "lucide-react";
import Alert from "../components/ui/Alert";
import Button from "../components/ui/Button";
import CodeInput from "../components/ui/CodeInput";
import Spinner from "../components/ui/Spinner";
import { ApiError, resendVerification, verifyEmail } from "../lib/api-client";
import { findPortal, portalLoginPath } from "../lib/portals";
import { workspaceHome } from "../lib/roles";

const RESEND_SECONDS = 60;
const CODE_MINUTES = 10;

type Status = "idle" | "verifying" | "signed-in" | "pending-approval";

function formatClock(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** Enter the 6-digit code that sign-up (or an unverified sign-in) emailed. */
export default function VerifyEmailForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const labelId = useId();
  const email = searchParams.get("email")?.trim().toLowerCase() ?? "";
  const portal = findPortal(searchParams.get("portal") ?? "");
  const loginHref = portal ? portalLoginPath(portal.slug) : "/login";

  const [code, setCode] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<{ code?: string; text: string } | null>(null);
  const [info, setInfo] = useState("");
  const [sentAt, setSentAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [resending, setResending] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const elapsed = Math.floor((now - sentAt) / 1000);
  const resendIn = Math.max(0, RESEND_SECONDS - elapsed);
  const expiresIn = Math.max(0, CODE_MINUTES * 60 - elapsed);
  const locked = error?.code === "CODE_LOCKED" || error?.code === "CODE_EXPIRED" || expiresIn === 0;

  const submit = useCallback(
    async (value: string) => {
      if (value.length !== 6 || status === "verifying") return;
      setStatus("verifying");
      setError(null);
      setInfo("");
      try {
        const result = await verifyEmail(email, value);
        if ("pendingApproval" in result) {
          setStatus("pending-approval");
        } else if ("twoFactorRequired" in result) {
          // The email is verified now. Logging in asks for the authenticator code.
          router.replace(loginHref);
        } else {
          setStatus("signed-in");
          router.replace(workspaceHome(result.user.role));
        }
      } catch (caught) {
        setStatus("idle");
        setCode("");
        setError(
          caught instanceof ApiError
            ? { code: caught.code, text: caught.message }
            : { text: "We couldn't check the code. Please try again." },
        );
      }
    },
    [email, loginHref, router, status],
  );

  async function resend() {
    setResending(true);
    setError(null);
    setInfo("");
    try {
      await resendVerification(email);
      setSentAt(Date.now());
      setNow(Date.now());
      setCode("");
      setInfo(`If ${email} is waiting for verification, a new code is on its way. Earlier codes no longer work.`);
    } catch (caught) {
      setError({ text: caught instanceof Error ? caught.message : "We couldn't send a new code. Please try again." });
    } finally {
      setResending(false);
    }
  }

  if (!email) {
    return (
      <div className="text-center">
        <h2 className="text-2xl font-bold text-ink">Verify your email</h2>
        <p className="mt-3 text-sm leading-6 text-ink-muted">
          Open this page from the sign-up form, or log in and we&apos;ll send you a new code.
        </p>
        <Link href="/portals" className="medsync-primary-action mt-7 inline-flex h-12 items-center rounded-xl px-6 text-sm font-semibold">
          Choose your portal
        </Link>
      </div>
    );
  }

  if (status === "pending-approval") {
    return (
      <div className="medsync-enter text-center">
        <CheckCircle2 className="mx-auto size-14 text-emerald-500" aria-hidden="true" />
        <h2 className="mt-5 text-2xl font-bold text-ink">Email verified</h2>
        <p className="mt-3 text-sm leading-6 text-ink-muted">
          Thanks! Your request has been sent to your organization&apos;s administrator. You&apos;ll be able to log in
          as soon as they approve your account.
        </p>
        <Link href={loginHref} className="medsync-primary-action mt-7 inline-flex h-12 items-center rounded-xl px-6 text-sm font-semibold">
          Back to login
        </Link>
      </div>
    );
  }

  if (status === "signed-in") {
    return (
      <div className="medsync-enter text-center" role="status">
        <CheckCircle2 className="mx-auto size-14 text-emerald-500" aria-hidden="true" />
        <h2 className="mt-5 text-2xl font-bold text-ink">Email verified</h2>
        <p className="mt-3 flex items-center justify-center gap-2 text-sm text-ink-muted">
          <Spinner size="sm" /> Opening your workspace…
        </p>
      </div>
    );
  }

  return (
    <div className="text-center">
      <span className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-linear-to-br from-teal to-brand-blue text-white shadow-lg shadow-brand-blue/25">
        <MailCheck className="size-8" aria-hidden="true" />
      </span>
      <h2 id={labelId} className="mt-5 text-3xl font-bold tracking-tight text-ink">Check your email</h2>
      <p className="mt-2 text-sm leading-6 text-ink-muted">
        Enter the 6-digit code we sent to <span className="font-semibold text-ink">{email}</span>.
      </p>

      <form
        noValidate
        className="mt-8 space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(code);
        }}
      >
        <CodeInput
          value={code}
          onChange={(value) => {
            setCode(value);
            if (error?.code === "CODE_INVALID") setError(null);
          }}
          onComplete={(value) => void submit(value)}
          disabled={status === "verifying" || locked}
          invalid={error?.code === "CODE_INVALID"}
          labelledBy={labelId}
        />

        <p className="text-xs text-ink-muted" aria-live="polite">
          {expiresIn > 0 ? `This code expires in ${formatClock(expiresIn)}.` : "This code has expired. Request a new one."}
        </p>

        {error && (
          <Alert
            tone="error"
            action={
              error.code === "ALREADY_VERIFIED" ? (
                <Link href={loginHref} className="font-semibold text-brand-blue hover:text-teal">Go to login →</Link>
              ) : undefined
            }
          >
            {error.text}
          </Alert>
        )}
        {info && <Alert tone="success">{info}</Alert>}

        <Button
          type="submit"
          size="lg"
          fullWidth
          disabled={code.length !== 6 || locked}
          loading={status === "verifying"}
          loadingLabel="Verifying…"
        >
          Verify email
        </Button>
      </form>

      <div className="mt-6 border-t border-line pt-5 text-sm text-ink-muted">
        Didn&apos;t get it? It comes from &ldquo;MedSync Billing&rdquo;, so check your Spam and Promotions folders, or{" "}
        {resendIn > 0 ? (
          <span>request a new code in {resendIn}s.</span>
        ) : (
          <button
            type="button"
            onClick={() => void resend()}
            disabled={resending}
            className="font-semibold text-brand-blue transition hover:text-teal disabled:opacity-60"
          >
            {resending ? "Sending…" : "send a new code"}
          </button>
        )}
      </div>
      <p className="mt-3 text-xs leading-5 text-ink-muted" data-verify-help>
        Still nothing after a few minutes? Ask your hospital&apos;s administrator (or the receptionist, for patients) to confirm
        your email from Pending approvals. Then log in again.
      </p>
      <p className="mt-3 text-xs text-ink-muted">
        Wrong email?{" "}
        <Link href={portal ? `/portal/${portal.slug}/register` : "/portals"} className="font-semibold text-brand-blue hover:text-teal">
          Start again
        </Link>
      </p>
    </div>
  );
}
