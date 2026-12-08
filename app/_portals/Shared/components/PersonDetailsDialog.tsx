// Shared by several portals › shared parts
// Part of this tab: Everything from a person's sign-up form, with the answers an administrator (or, for patients, a receptionist) can give: approve, reject with a reason, ask for changes, or help them sign in.
"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy, Eye, KeyRound, LogOut, MailCheck, MailWarning, MessageSquareWarning, Send, Unlock, X } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass } from "@/app/components/ui/TextField";
import {
  approveRequest,
  askForChanges,
  confirmPersonEmail,
  forceLogout,
  getPersonDetails,
  rejectRequest,
  resendPersonCode,
  revealCnic,
  sendResetLink,
  unlockPerson,
  type PersonDetails,
  type PersonState,
  type Reach,
  type ResetResult,
  type ResetVia,
} from "@/app/lib/accounts-client";
import { copyText } from "@/app/lib/clipboard";
import { formatDate, formatDateTime } from "@/app/lib/labels";
import { Localized, useT } from "@/app/lib/language";
import { ROLE_LABELS } from "@/app/lib/roles";

const errorText = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

export const STATE: Record<PersonState, { label: string; tone: "success" | "neutral" | "danger" | "warning" | "info" }> = {
  PENDING: { label: "Pending approval", tone: "warning" },
  CHANGES_REQUESTED: { label: "Changes asked", tone: "info" },
  ACTIVE: { label: "Active", tone: "success" },
  SUSPENDED: { label: "Suspended", tone: "neutral" },
  REJECTED: { label: "Rejected", tone: "danger" },
  DELETED: { label: "Deleted", tone: "neutral" },
};

export function StateBadge({ state }: { state: PersonState }) {
  const t = useT();
  return <StatusBadge tone={STATE[state].tone}>{t(STATE[state].label)}</StatusBadge>;
}

/**
 * Everything from a person's sign-up form, with the answers an administrator (or, for patients,
 * a receptionist) can give: approve, reject with a reason, ask for changes, or help them sign in.
 * The CNIC is masked; only administrators see "Reveal", and every reveal is in the audit log.
 */
export default function PersonDetailsDialog({ reach, personId, onClose, onChanged }: {
  reach: Reach;
  personId: string;
  onClose: () => void;
  /** After an answer or action; the list should load again. */
  onChanged: (message: string) => void;
}) {
  const t = useT();
  const [person, setPerson] = useState<PersonDetails | null>(null);
  const [error, setError] = useState("");
  const [cnic, setCnic] = useState<string | null>(null);
  const [mode, setMode] = useState<"view" | "reject" | "changes">("view");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState("");
  const [link, setLink] = useState<ResetResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    getPersonDetails(reach, personId)
      .then((result) => !cancelled && setPerson(result))
      .catch((loadError: unknown) => !cancelled && setError(errorText(loadError)));
    return () => {
      cancelled = true;
    };
  }, [reach, personId]);

  async function act(key: string, work: () => Promise<unknown>, done?: string) {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      await work();
      if (done) onChanged(done);
    } catch (actError) {
      setError(errorText(actError));
    } finally {
      setBusy("");
    }
  }

  const pending = person?.status === "PENDING" || person?.status === "CHANGES_REQUESTED";
  const name = person ? [person.firstName, person.lastName].filter(Boolean).join(" ") || person.memberCode || "" : "";

  function reset(via: ResetVia) {
    void act(`reset-${via}`, async () => {
      const result = await sendResetLink(reach, personId, via);
      if (via === "COPY") setLink(result);
      else setNotice(via === "EMAIL" ? "A reset link was emailed. It works once, for 30 minutes." : "A reset link was texted. It works once, for 30 minutes.");
    });
  }

  const footer = !person ? undefined : mode !== "view" ? (
    <>
      <Button variant="ghost" disabled={Boolean(busy)} onClick={() => { setMode("view"); setText(""); }}>{t("Back")}</Button>
      <Button
        variant={mode === "reject" ? "danger" : "primary"}
        loading={busy === mode}
        disabled={text.trim().length < 3}
        onClick={() => void act(mode, () => (mode === "reject" ? rejectRequest(reach, personId, text.trim()) : askForChanges(reach, personId, text.trim())),
          mode === "reject" ? `${name}'s sign-up was rejected.` : `${name} was asked to change their sign-up.`)}
      >
        {t(mode === "reject" ? "Reject" : "Send to the person")}
      </Button>
    </>
  ) : pending ? (
    <>
      <Button variant="secondary" icon={<MessageSquareWarning className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => { setMode("changes"); setText(""); }}>{t("Ask for changes")}</Button>
      <Button variant="danger" icon={<X className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => { setMode("reject"); setText(""); }}>{t("Reject")}</Button>
      <Button icon={<Check className="size-4" aria-hidden="true" />} loading={busy === "approve"} disabled={Boolean(busy)} onClick={() => void act("approve", () => approveRequest(reach, personId), `${name} was approved and can now log in.`)}>{t("Approve")}</Button>
    </>
  ) : (
    <Button variant="ghost" onClick={onClose}>{t("Close")}</Button>
  );

  return (
    <Dialog open size="lg" title={person ? `${name} · ${t(ROLE_LABELS[person.role])}` : t("Details")} onClose={onClose} footer={footer}>
      <Localized className="space-y-5">
        {!person ? (
          error ? <Alert tone="error">{t(error)}</Alert> : <div className="flex justify-center py-10 text-brand-blue"><Spinner label={t("Loading")} /></div>
        ) : mode !== "view" ? (
          <div className="space-y-3">
            <label htmlFor="answer-text" className="block text-sm font-semibold text-ink">
              {t(mode === "reject" ? "Reason for rejecting (the person will see this)" : "What should they change? (the person will see this)")}
            </label>
            <textarea id="answer-text" data-autofocus rows={4} maxLength={mode === "reject" ? 500 : 1000} value={text} onChange={(event) => setText(event.target.value)} className={`${fieldControlClass} min-h-28`} />
            {mode === "changes" && <p className="text-sm text-ink-muted">{t("They can log in, edit their details and send them again. The request stays in this list.")}</p>}
            {error && <Alert tone="error">{t(error)}</Alert>}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <StateBadge state={person.status} />
              <span className="font-mono text-sm font-bold text-brand-blue" dir="ltr">{person.memberCode ?? "—"}</span>
              <span className="text-sm text-ink-muted" dir="auto">{person.hospital.name}</span>
              {person.joiningAnotherHospital && <StatusBadge tone="info">{t("Joining one more hospital")}</StatusBadge>}
              {person.locked && <StatusBadge tone="warning">{t("Locked after wrong passwords")}</StatusBadge>}
            </div>
            {person.idMismatch.length > 0 && (
              <Alert tone="warning" title={t("Doesn't match the ID")}>
                {t("When the ID was made, you entered a different")} {person.idMismatch.map((item) => t(item)).join(", ")}.
                {person.expected && ` ${t("Expected")}: ${[person.expected.firstName, person.expected.lastName].filter(Boolean).join(" ")}${person.expected.phone ? ` · ${person.expected.phone}` : ""}`}
              </Alert>
            )}
            {person.changesNote && <Alert tone="info" title={t("You asked for changes")}>{person.changesNote}</Alert>}
            {person.resubmittedAt && !person.changesNote && pending && <Alert tone="info">{t("The person changed their details and sent them again on")} {formatDate(person.resubmittedAt)}.</Alert>}
            {person.rejectionReason && person.status === "REJECTED" && <Alert tone="error" title={t("Rejected")}>{person.rejectionReason}</Alert>}

            <Fields title={t("Personal details")} rows={[
              ["First name", person.firstName],
              ["Last name", person.lastName],
              ["Father's name", person.fatherName],
              ["ID", person.memberCode && <span dir="ltr" className="font-mono">{person.memberCode}</span>],
              ["Phone", person.phone && <span dir="ltr">{person.phone}</span>],
              ["Age", person.age?.toString()],
              ["Gender", person.gender && t(person.gender)],
              ["Address", person.address],
              ["Emergency contact", person.emergencyPhone && <span dir="ltr">{person.emergencyPhone}</span>],
              ["Email", person.email && <span dir="ltr">{person.email}{person.emailVerified ? ` · ${t("verified")}` : ` · ${t("not verified yet")}`}</span>],
              ["CNIC", person.cnic ? (
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span dir="ltr" className="font-mono">{cnic ?? person.cnic}</span>
                  {person.canRevealCnic && !cnic && (
                    <Button size="sm" variant="ghost" icon={<Eye className="size-4" aria-hidden="true" />} loading={busy === "cnic"}
                      onClick={() => void act("cnic", async () => setCnic((await revealCnic(personId)).cnic))}>
                      {t("Reveal")}
                    </Button>
                  )}
                  {cnic && <span className="text-xs text-ink-muted">{t("Shown once. This was recorded in the audit log.")}</span>}
                </span>
              ) : t("Not given")],
            ]} />
            {person.doctor && (
              <Fields title={t("Doctor details")} rows={[
                ["Speciality", person.doctor.specialty],
                ["Experience", person.doctor.experienceYears === null ? null : `${person.doctor.experienceYears} ${t("years")}`],
                ["Qualification", person.doctor.qualification],
                ["PMDC / License number", person.doctor.licenseNumber],
                ["Consultation fee", person.doctor.consultationFee && `${person.doctor.currency} ${person.doctor.consultationFee}`],
                ["Available days", person.doctor.timings && person.doctor.timings.days.map((day) => t(day)).join(", ")],
                ["From – To", person.doctor.timings && <span dir="ltr">{person.doctor.timings.start} – {person.doctor.timings.end}</span>],
              ]} />
            )}
            {person.shift && <Fields title={t("Receptionist details")} rows={[["Shift", t(person.shift)]]} />}
            <Fields title={t("Sign-up")} rows={[
              ["Signed up", formatDateTime(person.createdAt)],
              ["Terms accepted", person.termsAcceptedAt && formatDateTime(person.termsAcceptedAt)],
              ["Last sign-in", person.lastLoginAt ? formatDateTime(person.lastLoginAt) : t("Never")],
              ["Admin's note on the ID", person.expected?.note],
            ]} />

            {person.email && !person.emailVerified && person.status !== "REJECTED" && person.status !== "DELETED" && (
              <section aria-label={t("Email not verified")} className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4" data-email-help>
                <h3 className="flex items-center gap-2 font-semibold text-ink"><MailWarning className="size-5 text-amber-600" aria-hidden="true" /> {t("Email not verified yet")}</h3>
                <p className="text-sm text-ink-muted">
                  {t("We emailed a 6-digit code to")} <span dir="ltr" className="font-semibold text-ink">{person.email}</span>.{" "}
                  {t("If it didn't arrive, ask them to check their Spam and Promotions folders and that the email is spelled right. You can send a new code, or confirm the email yourself if you've checked it's theirs (for example by phone).")}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" icon={<Send className="size-4" aria-hidden="true" />} loading={busy === "code"} disabled={Boolean(busy)}
                    onClick={() => void act("code", async () => {
                      const result = await resendPersonCode(reach, personId);
                      setNotice(result.sent ? "A new code was emailed. Earlier codes no longer work." : `A code was sent less than a minute ago. Try again in ${result.waitSeconds} seconds.`);
                    })}>
                    {t("Send a new code")}
                  </Button>
                  <Button size="sm" variant="secondary" icon={<MailCheck className="size-4" aria-hidden="true" />} loading={busy === "confirm"} disabled={Boolean(busy)}
                    onClick={() => void act("confirm", async () => {
                      await confirmPersonEmail(reach, personId);
                      setPerson({ ...person, emailVerified: true });
                      setNotice(pending ? "Email confirmed. You can approve them now." : "Email confirmed. They can sign in now.");
                    })}>
                    {t("Confirm email")}
                  </Button>
                </div>
              </section>
            )}

            {!pending && person.status !== "REJECTED" && person.status !== "DELETED" && (
              <section aria-label={t("Help signing in")} className="space-y-3 rounded-2xl border border-line p-4">
                <h3 className="font-semibold text-ink">{t("Help signing in")}</h3>
                <p className="text-sm text-ink-muted">{t("You never see or set their password. Send a link that lets them choose a new one. It works once, for 30 minutes.")}</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" icon={<KeyRound className="size-4" aria-hidden="true" />} loading={busy === "reset-EMAIL"} disabled={Boolean(busy)} onClick={() => reset("EMAIL")}>{t("Email a reset link")}</Button>
                  <Button size="sm" variant="secondary" loading={busy === "reset-SMS"} disabled={Boolean(busy)} onClick={() => reset("SMS")}>{t("Text a reset link")}</Button>
                  <Button size="sm" variant="secondary" icon={<Copy className="size-4" aria-hidden="true" />} loading={busy === "reset-COPY"} disabled={Boolean(busy)} onClick={() => reset("COPY")}>{t("Make a link to copy")}</Button>
                  {person.locked && (
                    <Button size="sm" variant="secondary" icon={<Unlock className="size-4" aria-hidden="true" />} loading={busy === "unlock"} disabled={Boolean(busy)}
                      onClick={() => void act("unlock", async () => { await unlockPerson(reach, personId); setPerson({ ...person, locked: false }); setNotice("Unlocked. They can try again now."); })}>
                      {t("Unlock")}
                    </Button>
                  )}
                  {reach === "panel" && (
                    <Button size="sm" variant="ghost" icon={<LogOut className="size-4" aria-hidden="true" />} loading={busy === "logout"} disabled={Boolean(busy)}
                      onClick={() => void act("logout", async () => { await forceLogout(personId); setNotice("They were signed out everywhere in this hospital."); })}>
                      {t("Force logout")}
                    </Button>
                  )}
                </div>
                {link?.link && (
                  <div className="flex gap-2">
                    <input readOnly aria-label={t("Reset link")} dir="ltr" value={link.link} onFocus={(event) => event.target.select()} className={`${fieldControlClass} font-mono text-xs`} />
                    <Button variant="secondary" icon={copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />} onClick={() => void copyText(link.link!).then(setCopied)}>{t(copied ? "Copied" : "Copy")}</Button>
                  </div>
                )}
                {link && <p className="text-xs text-ink-muted">{t("Works once, until")} <span dir="ltr">{formatDateTime(link.expiresAt)}</span>. {t("Share it only with this person.")}</p>}
              </section>
            )}
            {notice && <Alert tone="success">{t(notice)}</Alert>}
            {error && <Alert tone="error">{t(error)}</Alert>}
          </>
        )}
      </Localized>
    </Dialog>
  );
}

function Fields({ title, rows }: { title: string; rows: Array<[string, ReactNode]> }) {
  const t = useT();
  const shown = rows.filter(([, value]) => value !== null && value !== undefined && value !== "");
  if (!shown.length) return null;
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-muted">{title}</h3>
      <dl className="grid gap-x-6 gap-y-2 rounded-2xl border border-line p-4 text-sm sm:grid-cols-2">
        {shown.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-ink-muted">{t(label)}</dt>
            <dd className="font-medium .break-words {
    overflow-wrap: break-word;
} text-ink" dir="auto">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
