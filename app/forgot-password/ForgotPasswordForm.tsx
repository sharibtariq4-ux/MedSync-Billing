"use client";

import { useState, type SubmitEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, KeyRound, MailCheck } from "lucide-react";
import Alert from "../components/ui/Alert";
import Button from "../components/ui/Button";
import TextField from "../components/ui/TextField";
import { MIN_PASSWORD } from "../components/auth/registration";
import { requestSignInCode, resetWithCode } from "../lib/accounts-client";
import { requestPasswordReset } from "../lib/api-client";
import { LanguageToggle, Localized, useT } from "../lib/language";
import { findPortal, portalForRole, portalLoginPath } from "../lib/portals";

type Step = "start" | "link-sent" | "code" | "done";

/** Choose a new password with an emailed link, or a code sent to the account's phone. */
export default function ForgotPasswordForm() {
  return (
    <Localized>
      <div className="mb-2 flex justify-end"><LanguageToggle /></div>
      <Steps />
    </Localized>
  );
}

function Steps() {
  const t = useT();
  const searchParams = useSearchParams();
  const portal = findPortal(searchParams.get("portal") ?? "");
  const isAdmin = portal?.role === "ADMIN";
  const [loginHref, setLoginHref] = useState(portal ? portalLoginPath(portal.slug) : "/login");
  const [step, setStep] = useState<Step>("start");
  const [identifier, setIdentifier] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"email" | "sms" | "reset" | null>(null);
  const needsEmail = isAdmin || /^adm-/i.test(identifier.trim());

  async function run(kind: "email" | "sms" | "reset", action: () => Promise<void>) {
    setError("");
    setBusy(kind);
    try {
      await action();
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  function ready() {
    if (identifier.trim().length >= 3) return true;
    setError("Enter your ID or email.");
    return false;
  }

  const sendLink = () => ready() && void run("email", async () => {
    await requestPasswordReset(identifier.trim());
    setStep("link-sent");
  });

  const sendCode = () => {
    if (!ready()) return;
    if (needsEmail && !email.trim()) return setError("Enter your email address.");
    void run("sms", async () => {
      await requestSignInCode({ identifier: identifier.trim(), email: needsEmail ? email.trim() : undefined, channel: "SMS", purpose: "RESET" });
      setStep("code");
    });
  };

  function reset(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code.trim())) return setError("Enter the 6-digit code.");
    if (password.length < MIN_PASSWORD) return setError("Use at least 12 characters.");
    void run("reset", async () => {
      const { role } = await resetWithCode({ identifier: identifier.trim(), code: code.trim(), password });
      setLoginHref(portalLoginPath(portalForRole(role).slug));
      setStep("done");
    });
  }

  if (step === "link-sent" || step === "done") {
    const done = step === "done";
    return (
      <div className="medsync-enter text-center" role="status">
        {done ? <CheckCircle2 className="mx-auto size-14 text-teal" aria-hidden="true" /> : <MailCheck className="mx-auto size-14 text-teal" aria-hidden="true" />}
        <h2 className="mt-5 text-2xl font-bold text-ink">{t(done ? "Your password was changed" : "Check your email")}</h2>
        <p className="mt-3 text-sm leading-6 text-ink-muted">
          {t(done ? "You were signed out everywhere. Log in with your new password." : "If those details match an account, we emailed a link to choose a new password. It works once, for 30 minutes.")}
        </p>
        <Link href={loginHref} className="medsync-primary-action mt-7 inline-flex h-12 items-center rounded-xl px-6 text-sm font-semibold">{t("Log in")}</Link>
        {!done && <button type="button" onClick={() => setStep("start")} className="mt-4 block w-full text-xs font-semibold text-brand-blue hover:text-teal">{t("Try again")}</button>}
      </div>
    );
  }

  return (
    <>
      <span className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-linear-to-br from-teal to-brand-blue text-white shadow-lg shadow-brand-blue/25">
        <KeyRound className="size-8" aria-hidden="true" />
      </span>
      <h2 className="mt-5 text-center text-3xl font-bold tracking-tight text-ink">{t("Forgot password?")}</h2>
      {step === "start" ? (
        <form noValidate className="mt-8 space-y-5" onSubmit={(event) => { event.preventDefault(); sendLink(); }}>
          <TextField label={t("Your ID or email")} dir="ltr" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} required value={identifier} onChange={(event) => setIdentifier(event.target.value)} />
          {needsEmail && <TextField label={t("Email")} type="email" dir="ltr" autoComplete="email" maxLength={254} required value={email} onChange={(event) => setEmail(event.target.value)} />}
          {error && <Alert tone="error">{t(error)}</Alert>}
          <Button type="submit" size="lg" fullWidth loading={busy === "email"} disabled={busy !== null}>{t("Email me a link")}</Button>
          <Button size="lg" variant="secondary" fullWidth loading={busy === "sms"} disabled={busy !== null} onClick={sendCode}>{t("Text a code to my phone")}</Button>
        </form>
      ) : (
        <form noValidate className="mt-8 space-y-5" onSubmit={reset}>
          <p className="text-sm leading-6 text-ink-muted">{t("If those details match an account with a phone number, we sent a code. If it doesn't arrive, use the email link or contact your hospital.")}</p>
          <TextField label={t("6-digit code")} dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value)} />
          <TextField label={t("New password")} type="password" dir="ltr" autoComplete="new-password" maxLength={128} required hint={t("At least 12 characters.")} value={password} onChange={(event) => setPassword(event.target.value)} />
          {error && <Alert tone="error">{t(error)}</Alert>}
          <Button type="submit" size="lg" fullWidth loading={busy === "reset"}>{t("Change password")}</Button>
          <button type="button" onClick={() => { setStep("start"); setError(""); }} className="block w-full text-center text-sm font-semibold text-brand-blue hover:text-teal">{t("Back")}</button>
        </form>
      )}
      <p className="mt-6 text-center text-sm">
        <Link href={loginHref} className="font-semibold text-brand-blue hover:text-teal">{t("Log in")}</Link>
      </p>
    </>
  );
}
