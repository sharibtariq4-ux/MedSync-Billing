// Website › shared component (components › auth)
// What it does: The sign-in form, including the two-step sign-in code step.
"use client";

import { Suspense, useState, useSyncExternalStore, type ReactNode, type SubmitEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import MedBotOrb from "../MedBotOrb";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import TextField from "../ui/TextField";
import { ApiError, login, loginTwoFactor } from "../../lib/api-client";
import { announceNavigation } from "../effects/NavigationProgress";
import type { DemoAccount } from "../../lib/demo-accounts";
import { forgotPasswordPath, portalForRole, portalLoginPath, verifyEmailPath } from "../../lib/portals";
import { RESUBMIT_KEY, requestSignInCode, signInWithCode } from "../../lib/accounts-client";
import { LanguageToggle, Localized, useT } from "../../lib/language";
import { ROLE_LABELS, safeNextPath, workspaceHome, type ApiRole, type WorkspaceRole } from "../../lib/roles";

const ID_EXAMPLES: Record<ApiRole, string> = {
  PATIENT: "PAT-1001",
  DOCTOR: "DOC-2001",
  RECEPTIONIST: "REC-3001",
  BILLING_SPECIALIST: "BILL-4001",
  ADMIN: "ADM-0001",
};
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEMO_NOTE = "A made-up hospital that everyone shares. Don't enter real patient details. Emails and texts are off.";
/** The last hospital typed on this device, so people don't type it every time. */
const HOSPITAL_KEY = "medsync.hospital";
/** Admin IDs, such as ADM-0001 or ADMIN-0101. Administrators also type their email. */
const ADMIN_ID = /^adm(in)?-/i;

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

/** Sign-in with an ID or email, and a password or one-time code. The workspace opened afterwards follows the server-confirmed role. */
export default function LoginForm(props: LoginFormProps) {
  return (
    <Suspense fallback={null}>
      <Localized>
        <div className="mb-2 flex justify-end"><LanguageToggle /></div>
        <LoginFormInner {...props} />
      </Localized>
    </Suspense>
  );
}

const noSubscription = () => () => undefined;

function LoginFormInner({
  portal,
  mark = <MedBotOrb size={64} />,
  title = "Welcome back",
  subtitle = "Sign in to continue to MedSync Billing.",
  footer,
  demoAccount,
  demoAccounts,
}: LoginFormProps) {
  const t = useT();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isAdminPortal = portal?.role === "ADMIN";
  const [identifier, setIdentifier] = useState(isAdminPortal ? "" : (searchParams.get("email") ?? ""));
  const [email, setEmail] = useState(isAdminPortal ? (searchParams.get("email") ?? "") : "");
  /** Password, or a one-time code that was sent by email or text. */
  const [method, setMethod] = useState<"password" | "code">("password");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [sending, setSending] = useState<"EMAIL" | "SMS" | null>(null);
  const [password, setPassword] = useState("");
  /** "Your hospital": its email or code. Administrators type the code. */
  // The last hospital used on this device. Read only in the browser, so the server and browser render the same form.
  const savedHospital = useSyncExternalStore(noSubscription, () => window.localStorage.getItem(HOSPITAL_KEY) ?? "", () => "");
  const [typedHospital, setHospital] = useState<string | null>(null);
  const hospital = typedHospital ?? (searchParams.get("hospital") || savedHospital);
  const [fieldErrors, setFieldErrors] = useState<{ hospital?: string; identifier?: string; email?: string; password?: string; code?: string }>({});
  // On the general page, administrators type their ID, so their email is asked for too.
  const needsEmail = isAdminPortal || ADMIN_ID.test(identifier.trim());
  const [notice, setNotice] = useState<Notice | null>(null);
  const [submitting, setSubmitting] = useState(false);
  /** Which demo button was pressed, so that one shows the spinner. */
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const sessionEnded = searchParams.get("next") !== null;
  const justReset = searchParams.get("reset") === "1";
  const [challenge, setChallenge] = useState<string | null>(null);

  if (challenge) {
    return (
      <TwoFactorStep
        mark={mark}
        challenge={challenge}
        onBack={() => {
          setChallenge(null);
          setPassword("");
        }}
        onSignedIn={(role) => router.replace(safeNextPath(searchParams.get("next")) ?? workspaceHome(role))}
      />
    );
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setDemoCode(null);
    void signIn({ identifier, email: needsEmail ? email : "", password, code: method === "code" ? code : undefined });
  }

  /** Checks the ID or email boxes. Returns clean values, or null after showing what's wrong. */
  function checkIdentity(input: { identifier: string; email: string }, extra: typeof fieldErrors = {}) {
    const id = input.identifier.trim();
    const errors: typeof fieldErrors = { ...extra };
    const place = hospital.trim();
    // Required in every portal except the Admin portal, where the Super Admin may leave it empty.
    if (!place && portal && !isAdminPortal) errors.hospital = "Enter your hospital's email or code.";
    else if (isAdminPortal && place.includes("@")) errors.hospital = "Administrators enter the hospital code, such as SHIFA-123.";
    if (id.length < 3 || (id.includes("@") && !EMAIL_PATTERN.test(id))) errors.identifier = "Enter your ID.";
    else if (isAdminPortal && id.includes("@")) errors.identifier = "Enter your Admin ID here, such as ADM-0001.";
    if (input.email && !EMAIL_PATTERN.test(input.email.trim())) errors.email = "Enter a valid email address.";
    else if (needsEmail && !input.email.trim() && (isAdminPortal || ADMIN_ID.test(id))) errors.email = "Enter your email address.";
    setFieldErrors(errors);
    if (Object.keys(errors).length) return null;
    return { identifier: id, email: input.email.trim().toLowerCase() || undefined };
  }

  async function sendCode(channel: "EMAIL" | "SMS") {
    setNotice(null);
    const who = checkIdentity({ identifier, email: needsEmail ? email : "" });
    if (!who) return;
    setSending(channel);
    try {
      const { minutes } = await requestSignInCode({ ...who, channel, purpose: "LOGIN" });
      setCodeSent(true);
      setNotice({ tone: "info", text: `${t("If those details match an account with that email or phone, we sent a code.")} (${minutes} min)` });
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "The code couldn't be sent." });
    } finally {
      setSending(null);
    }
  }

  function signInWithDemo(account: DemoAccount) {
    setDemoCode(account.memberCode);
    setMethod("password");
    setIdentifier(account.memberCode);
    setEmail("");
    setPassword(account.password);
    if (account.hospital) setHospital(account.hospital);
    void signIn({ identifier: account.memberCode, email: "", password: account.password, hospital: account.hospital });
  }

  async function signIn(input: { identifier: string; email: string; password: string; code?: string; hospital?: string }) {
    setNotice(null);
    const extra: typeof fieldErrors = {};
    if (input.code !== undefined) {
      if (!/^\d{6}$/.test(input.code.trim())) extra.code = "Enter the 6-digit code.";
    } else if (!input.password) extra.password = "Enter your password.";
    const who = checkIdentity(input, extra);
    if (!who) return;

    setSubmitting(true);
    try {
      const result = input.code !== undefined
        ? await signInWithCode({ ...who, code: input.code.trim(), portal: portal?.role, hospital: (input.hospital ?? hospital).trim() || undefined })
        : await login(who.identifier, input.password, portal?.role, who.email, (input.hospital ?? hospital).trim() || undefined);
      if ((input.hospital ?? hospital).trim()) window.localStorage.setItem(HOSPITAL_KEY, (input.hospital ?? hospital).trim());
      if ("twoFactorRequired" in result) {
        setSubmitting(false);
        setChallenge(result.challenge);
        return;
      }
      // The first visit to a workspace can take several seconds to load; show the progress bar.
      announceNavigation();
      router.replace(safeNextPath(searchParams.get("next")) ?? workspaceHome(result.user.role));
    } catch (error) {
      setSubmitting(false);
      if (!(error instanceof ApiError)) {
        setNotice({ tone: "error", text: error instanceof Error ? error.message : "Sign-in failed. Please try again." });
        return;
      }
      if (error.code === "HOSPITAL_NOT_FOUND" || error.code === "HOSPITAL_REQUIRED" || error.code === "HOSPITAL_CODE_REQUIRED") {
        setFieldErrors({ hospital: error.message });
        return;
      }
      if (error.code === "EMAIL_NOT_VERIFIED" && typeof error.data.email === "string") {
        router.push(verifyEmailPath(error.data.email, portal?.slug));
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
      if (error.code === "CHANGES_REQUESTED" && typeof error.data.resubmitToken === "string") {
        const token = error.data.resubmitToken;
        setNotice({
          tone: "warning",
          text: typeof error.data.note === "string" ? `${t("The Admin asked you to change your sign-up:")} ${error.data.note}` : error.message,
          action: (
            <button type="button" className="font-semibold text-brand-blue hover:text-teal" onClick={() => {
              // Kept only in this tab; the resubmit page reads it and removes it after sending.
              sessionStorage.setItem(RESUBMIT_KEY, token);
              router.push("/resubmit");
            }}>
              {t("Edit my details")} →
            </button>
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
        <h2 className="mt-5 text-3xl font-bold tracking-tight text-ink">{t(title)}</h2>
        <p className="mt-2 text-sm leading-6 text-ink-muted">{t(subtitle)}</p>
      </div>

      <form noValidate onSubmit={handleSubmit} className="mt-8 space-y-5">
        {justReset && !notice && (
          <Alert tone="success">Your password was changed. Log in with your new password.</Alert>
        )}
        {sessionEnded && !justReset && !notice && (
          <Alert tone="info">Please sign in to continue. For your security, sessions end after a period of inactivity.</Alert>
        )}

        <TextField
          label={t(isAdminPortal ? "Hospital code" : "Your hospital")}
          name="hospital"
          dir="ltr"
          autoComplete="organization"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={254}
          placeholder={isAdminPortal ? "SHIFA-123" : t("Hospital email or code")}
          value={hospital}
          onChange={(event) => setHospital(event.target.value)}
          hint={t(isAdminPortal ? "The code your hospital got when it joined MedSync. (MedSync Super Admin: leave it empty.)" : "Your hospital's email, or its code such as SHIFA-123.")}
          error={fieldErrors.hospital && t(fieldErrors.hospital)}
          required={Boolean(portal) && !isAdminPortal}
        />

        <TextField
          label={t(isAdminPortal ? "Admin ID" : "Your ID")}
          name="username"
          dir="ltr"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={254}
          placeholder={ID_EXAMPLES[portal?.role ?? "PATIENT"]}
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
          hint={isAdminPortal ? undefined : t("You can also use your email.")}
          error={fieldErrors.identifier && t(fieldErrors.identifier)}
          required
        />

        {needsEmail && (
          <TextField
            label={t("Email")}
            type="email"
            name="email"
            dir="ltr"
            autoComplete="email"
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={fieldErrors.email && t(fieldErrors.email)}
            required
          />
        )}

        {method === "password" ? (
          <TextField
            label={t("Password")}
            type="password"
            name="password"
            dir="ltr"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            hint={t("First sign-in? Type the starter key your hospital gave you.")}
            error={fieldErrors.password && t(fieldErrors.password)}
            labelAside={
              <Link href={forgotPasswordPath(portal?.slug)} className="text-xs font-semibold text-brand-blue hover:text-teal">
                {t("Forgot password?")}
              </Link>
            }
            required
          />
        ) : (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="secondary" loading={sending === "SMS"} disabled={sending !== null} onClick={() => void sendCode("SMS")}>{t("Text me a code")}</Button>
              <Button variant="secondary" loading={sending === "EMAIL"} disabled={sending !== null} onClick={() => void sendCode("EMAIL")}>{t("Email me a code")}</Button>
            </div>
            {codeSent && (
              <TextField
                label={t("6-digit code")}
                name="one-time-code"
                dir="ltr"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                error={fieldErrors.code && t(fieldErrors.code)}
                required
              />
            )}
          </div>
        )}

        {notice && <Alert tone={notice.tone} action={notice.action}>{notice.text}</Alert>}

        {(method === "password" || codeSent) && (
          <Button type="submit" size="lg" fullWidth loading={submitting && !demoCode} disabled={submitting} loadingLabel={t("Signing in…")}>
            {t("Log in")}
          </Button>
        )}
        <button type="button" onClick={() => { setMethod(method === "password" ? "code" : "password"); setNotice(null); setFieldErrors({}); }} className="block w-full text-center text-sm font-semibold text-brand-blue hover:text-teal">
          {t(method === "password" ? "Log in with a one-time code (OTP)" : "Log in with a password")}
        </button>
      </form>

      {demoAccount && (
        <div className="mt-5 rounded-2xl border border-dashed border-teal/50 bg-teal/5 p-4 text-sm">
          <p className="font-semibold text-ink">{t("Try the demo")}</p>
          <p className="mt-1 text-xs leading-5 text-ink-muted">{t(DEMO_NOTE)}</p>
          <p className="mt-2 font-mono text-xs text-ink-muted">
            {demoAccount.memberCode} · {demoAccount.password}
          </p>
          <Button
            type="button"
            variant="secondary"
            fullWidth
            className="mt-3"
            disabled={submitting && demoCode !== demoAccount.memberCode}
            loading={submitting && demoCode === demoAccount.memberCode}
            loadingLabel={t("Signing in…")}
            onClick={() => signInWithDemo(demoAccount)}
          >
            {t("Sign in with demo account")}
          </Button>
        </div>
      )}

      {demoAccounts && demoAccounts.length > 0 && (
        <div className="mt-5 rounded-2xl border border-dashed border-teal/50 bg-teal/5 p-4 text-sm">
          <p className="font-semibold text-ink">{t("Try the demo")}</p>
          <p className="mt-1 text-xs leading-5 text-ink-muted">
            {t(DEMO_NOTE)} {t("Password for all:")} <span className="font-mono">{demoAccounts[0].password}</span>
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {demoAccounts.map((account) => (
              <Button
                key={account.role}
                type="button"
                variant="secondary"
                size="sm"
                disabled={submitting && demoCode !== account.memberCode}
                loading={submitting && demoCode === account.memberCode}
                loadingLabel={t("Signing in…")}
                onClick={() => signInWithDemo(account)}
                title={account.memberCode}
              >
                {t("Demo")} {t(ROLE_LABELS[account.role])}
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

/** Also used after an email is verified. Second step: the code from the authenticator app, or a one-time recovery code. */
export function TwoFactorStep({
  mark,
  challenge,
  onBack,
  onSignedIn,
}: {
  mark: ReactNode;
  challenge: string;
  onBack: () => void;
  onSignedIn: (role: ApiRole) => void;
}) {
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = code.trim();
    if (useRecovery ? value.replace(/[\s-]/g, "").length !== 8 : !/^\d{6}$/.test(value.replace(/\s/g, ""))) {
      setError(useRecovery ? "Enter one of your recovery codes, like 4F7K-9QX2." : "Enter the 6-digit code from your authenticator app.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const { user } = await loginTwoFactor(challenge, value);
      onSignedIn(user.role);
    } catch (signInError) {
      setSubmitting(false);
      setError(signInError instanceof Error ? signInError.message : "That code didn't work.");
    }
  }

  return (
    <>
      <div className="text-center">
        <div className="flex justify-center">{mark}</div>
        <h2 className="mt-5 text-3xl font-bold tracking-tight text-ink">Two-step verification</h2>
        <p className="mt-2 text-sm leading-6 text-ink-muted">
          {useRecovery ? "Enter one of the recovery codes you saved when you turned this on. Each code works once." : "Open your authenticator app and enter the 6-digit code for MedSync."}
        </p>
      </div>
      <form noValidate onSubmit={submit} className="mt-8 space-y-5">
        <TextField
          label={useRecovery ? "Recovery code" : "Authentication code"}
          name="one-time-code"
          autoComplete="one-time-code"
          inputMode={useRecovery ? "text" : "numeric"}
          placeholder={useRecovery ? "XXXX-XXXX" : "123456"}
          maxLength={useRecovery ? 12 : 7}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoFocus
          required
        />
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" size="lg" fullWidth loading={submitting} loadingLabel="Verifying…">
          Verify and sign in
        </Button>
      </form>
      <div className="mt-5 flex flex-wrap justify-between gap-2 text-sm">
        <button type="button" className="font-semibold text-brand-blue hover:text-teal" onClick={onBack}>
          ← Back
        </button>
        <button
          type="button"
          className="font-semibold text-brand-blue hover:text-teal"
          onClick={() => {
            setUseRecovery((value) => !value);
            setCode("");
            setError("");
          }}
        >
          {useRecovery ? "Use the authenticator app" : "Use a recovery code"}
        </button>
      </div>
    </>
  );
}
