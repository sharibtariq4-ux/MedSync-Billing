// Shared by several portals › Account › Settings › Security · route /dashboard/settings/security
// Page: The Security settings page. Change password and sign out other devices.
"use client";

import { useCallback, useEffect, useState, type SubmitEvent } from "react";
import { Laptop, LogOut } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField from "@/app/components/ui/TextField";
import {
  changePassword,
  listMySessions,
  revokeMySession,
  revokeOtherSessions,
  type ActiveSession,
} from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { useSaveState } from "@/app/lib/hooks/useSaveState";
import { describeDevice, formatDateTime } from "@/app/lib/labels";

import TwoFactorCard from "@/app/_portals/Shared/Account/Settings/Security/TwoFactorCard";

const MIN_PASSWORD = 12;

export default function SecuritySettingsPage() {
  return (
    <>
      <PasswordCard />
      <TwoFactorCard />
      <SessionsCard />
    </>
  );
}

function PasswordCard() {
  const { user } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useSaveState();

  const checks = [
    { ok: next.length >= MIN_PASSWORD, label: `At least ${MIN_PASSWORD} characters` },
    { ok: next.length > 0 && next !== current, label: "Different from your current password" },
    { ok: next.length > 0 && !next.toLowerCase().includes(user.email.split("@")[0].toLowerCase()), label: "Doesn't contain your email name" },
  ];

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!current) nextErrors.current = "Enter your current password.";
    if (!checks.every((check) => check.ok)) nextErrors.next = "Your new password doesn't meet the requirements below.";
    if (confirm !== next) nextErrors.confirm = "Passwords do not match.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const result = await save.run(() => changePassword(current, next), "Password changed.");
    if (!result) return;
    setCurrent("");
    setNext("");
    setConfirm("");
    window.dispatchEvent(new Event("medsync:sessions-changed"));
  }

  return (
    <Card title="Change password" description="You'll stay signed in here. Every other device is signed out and must use the new password.">
      <form noValidate onSubmit={onSubmit} className="max-w-xl space-y-5">
        <TextField label="Current password" type="password" autoComplete="current-password" maxLength={128} value={current} onChange={(e) => setCurrent(e.target.value)} error={errors.current} required />
        <TextField label="New password" type="password" autoComplete="new-password" maxLength={128} value={next} onChange={(e) => setNext(e.target.value)} error={errors.next} required />
        <ul className="space-y-1 text-xs" aria-label="Password requirements">
          {checks.map((check) => (
            <li key={check.label} className={check.ok ? "text-emerald-600" : "text-ink-muted"}>
              <span aria-hidden="true">{check.ok ? "✓" : "•"}</span> {check.label}
              <span className="sr-only">{check.ok ? " (met)" : " (not met)"}</span>
            </li>
          ))}
        </ul>
        <TextField label="Confirm new password" type="password" autoComplete="new-password" maxLength={128} value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} required />

        {save.status === "error" && <Alert tone="error">{save.message}</Alert>}
        {save.status === "saved" && (
          <Alert tone="success" title="Password changed">Other devices have been signed out. A security notice was added to your notifications.</Alert>
        )}
        <Button type="submit" loading={save.saving} loadingLabel="Changing password…">Change password</Button>
      </form>
    </Card>
  );
}

function SessionsCard() {
  const { signOut } = useAuth();
  const [sessions, setSessions] = useState<ActiveSession[] | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const load = useCallback(() => {
    listMySessions()
      .then((list) => {
        setSessions(list);
        setError("");
      })
      .catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Sessions could not be loaded."));
  }, []);

  useEffect(() => {
    load();
    window.addEventListener("medsync:sessions-changed", load);
    return () => window.removeEventListener("medsync:sessions-changed", load);
  }, [load]);

  async function revoke(session: ActiveSession) {
    setPending(session.id);
    setNotice("");
    try {
      await revokeMySession(session.id);
      if (session.current) {
        await signOut();
        return;
      }
      setNotice(`Signed out ${describeDevice(session.userAgent)}.`);
      load();
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "Could not sign out that session.");
    } finally {
      setPending(null);
    }
  }

  async function revokeOthers() {
    setPending("others");
    setNotice("");
    try {
      const { revoked } = await revokeOtherSessions();
      setNotice(revoked ? `Signed out ${revoked} other ${revoked === 1 ? "session" : "sessions"}.` : "No other sessions were active.");
      load();
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "Could not sign out other sessions.");
    } finally {
      setPending(null);
    }
  }

  const others = sessions?.filter((session) => !session.current).length ?? 0;

  return (
    <Card
      title="Active sessions"
      description="Devices currently signed in to your account. Sign out any you don't recognize, then change your password."
      actions={
        others > 0 && (
          <Button size="sm" variant="secondary" loading={pending === "others"} onClick={() => void revokeOthers()}>
            Sign out all other sessions
          </Button>
        )
      }
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      {notice && <p role="status" className="mb-4 text-sm font-medium text-emerald-600">{notice}</p>}
      {!sessions && !error && (
        <p role="status" className="flex items-center gap-2 text-sm text-ink-muted"><Spinner size="sm" /> Loading sessions…</p>
      )}
      {sessions && (
        <ul className="divide-y divide-line">
          {sessions.map((session) => (
            <li key={session.id} className="flex flex-wrap items-center gap-4 py-4 first:pt-0 last:pb-0">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-ink-muted">
                <Laptop aria-hidden="true" className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                  {describeDevice(session.userAgent)}
                  {session.current && <StatusBadge tone="success">This device</StatusBadge>}
                </p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {session.ipAddress ? `${session.ipAddress} · ` : ""}Last active {formatDateTime(session.lastUsedAt)} · Signed in {formatDateTime(session.createdAt)}
                </p>
              </div>
              <Button
                size="sm"
                variant={session.current ? "ghost" : "secondary"}
                loading={pending === session.id}
                icon={<LogOut className="size-4" aria-hidden="true" />}
                onClick={() => void revoke(session)}
              >
                Sign out
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
