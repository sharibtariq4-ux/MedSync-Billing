"use client";

import { Suspense, useState, type ReactNode, type SubmitEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import MedBotOrb from "../MedBotOrb";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import TextField from "../ui/TextField";
import { ApiError, login } from "../../lib/api-client";
import type { DemoAccount } from "../../lib/demo-accounts";
import { forgotPasswordPath, portalForRole, portalLoginPath, verifyEmailPath } from "../../lib/portals";
import { ROLE_LABELS, safeNextPath, workspaceHome, type ApiRole, type WorkspaceRole } from "../../lib/roles";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type LoginFormProps = {
  /** The portal being signed into; the server refuses accounts of any other role. */
  portal?: { role: ApiRole; slug: WorkspaceRole };
  /** Shown above the heading; defaults to the MedBot orb. */
  mark?: ReactNode;
  title?: string;
  subtitle?: string;
  /** Help text under the form. */
  footer?: ReactNode;
  /** Local demo credentials for this portal; only passed in demo builds. */
  demoAccount?: DemoAccount;
  /** Every role's demo account, for the general sign-in page; only passed in demo builds. */
  demoAccounts?: Array<DemoAccount & { role: ApiRole }>;
};

type Notice = { tone: "error" | "info" | "warning"; text: string; action?: ReactNode };

/** Email and password sign-in. The workspace opened afterwards follows the server-confirmed role. */
export default function LoginForm(props: LoginFormProps) {
  return (
    <Suspense fallback={null}>
      <LoginFormInner {...props} />
    </Suspense>
  );
}

function LoginFormInner({
  portal,
  mark = <MedBotOrb size={64} />,
  title = "Welcome back",
  subtitle = "Sign in to continue to MedSync Billing.",
  footer,
  demoAccount,
  demoAccounts,
}: LoginFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState(searchParams.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const sessionEnded = searchParams.get("next") !== null;
  const justReset = searchParams.get("reset") === "1";

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    void signIn(email, password);
  }

  function signInWithDemo(account: DemoAccount) {
    setEmail(account.email);
    setPassword(account.password);
    void signIn(account.email, account.password);
  }

  async function signIn(email: string, password: string) {
    setNotice(null);

    const errors: typeof fieldErrors = {};
    if (!EMAIL_PATTERN.test(email.trim())) errors.email = "Enter a valid email address.";
    if (!password) errors.password = "Enter your password.";
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;

    setSubmitting(true);
    const normalizedEmail = email.trim().toLowerCase();
    try {
      const { user } = await login(normalizedEmail, password, portal?.role);
      router.replace(safeNextPath(searchParams.get("next")) ?? workspaceHome(user.role));
    } catch (error) {
      setSubmitting(false);
      if (!(error instanceof ApiError)) {
        setNotice({ tone: "error", text: error instanceof Error ? error.message : "Sign-in failed. Please try again." });
        return;
      }
      if (error.code === "EMAIL_NOT_VERIFIED") {
        router.push(verifyEmailPath(normalizedEmail, portal?.slug));
        return;
      }
      if (error.code === "WRONG_PORTAL" && typeof error.data.role === "string") {
        const correct = portalForRole(error.data.role as ApiRole);
        setNotice({
          tone: "warning",
          text: error.message,
          action: (
            <Link href={portalLoginPath(correct.slug)} className="font-semibold text-brand-blue hover:text-teal">
              Go to the {correct.name} portal →
            </Link>
          ),
        });
        return;
      }
      setNotice({ tone: error.code === "PENDING_APPROVAL" ? "info" : "error", text: error.message });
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
        {justReset && !notice && (
          <Alert tone="success">Your password was changed. Log in with your new password.</Alert>
        )}
        {sessionEnded && !justReset && !notice && (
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
          labelAside={
            <Link href={forgotPasswordPath(portal?.slug)} className="text-xs font-semibold text-brand-blue hover:text-teal">
              Forgot password?
            </Link>
          }
          required
        />

        {notice && <Alert tone={notice.tone} action={notice.action}>{notice.text}</Alert>}

        <Button type="submit" size="lg" fullWidth loading={submitting} loadingLabel="Signing in…">
          Sign in securely
        </Button>
      </form>

      {demoAccount && (
        <div className="mt-5 rounded-2xl border border-dashed border-teal/50 bg-teal/5 p-4 text-sm">
          <p className="font-semibold text-ink">Local demo account</p>
          <p className="mt-1 text-xs leading-5 text-ink-muted">
            For trying the app on a development database. Records you create are test data.
          </p>
          <p className="mt-2 font-mono text-xs text-ink-muted">
            {demoAccount.email} · {demoAccount.password}
          </p>
          <Button
            type="button"
            variant="secondary"
            fullWidth
            className="mt-3"
            disabled={submitting}
            onClick={() => signInWithDemo(demoAccount)}
          >
            Sign in with demo account
          </Button>
        </div>
      )}

      {demoAccounts && demoAccounts.length > 0 && (
        <div className="mt-5 rounded-2xl border border-dashed border-teal/50 bg-teal/5 p-4 text-sm">
          <p className="font-semibold text-ink">Local demo accounts</p>
          <p className="mt-1 text-xs leading-5 text-ink-muted">
            One click signs in to that role&apos;s workspace on the development database. Password for all: <span className="font-mono">{demoAccounts[0].password}</span>
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {demoAccounts.map((account) => (
              <Button
                key={account.role}
                type="button"
                variant="secondary"
                size="sm"
                disabled={submitting}
                onClick={() => signInWithDemo(account)}
                title={account.email}
              >
                Demo {ROLE_LABELS[account.role]}
              </Button>
            ))}
          </div>
        </div>
      )}

      {footer && (
        <div className="mt-6 space-y-2 border-t border-line pt-5 text-center text-xs leading-5 text-ink-muted">{footer}</div>
      )}
    </>
  );
}
