// Shared by several portals › shared parts
// Part of this tab: "Send by Email" (from MedSync's email, replies go to the hospital) and "Send by WhatsApp" (opens WhatsApp with the message ready, to send from the hospital's number).
"use client";

import { useState, type SubmitEvent } from "react";
import { Lock, Mail, MessageCircle } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import TextField from "@/app/components/ui/TextField";
import { shareIdByEmail, shareIdByWhatsApp } from "@/app/lib/accounts-client";
import type { Feature } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { useT } from "@/app/lib/language";

/** Whether the open hospital's plan includes a feature. The Super Admin has everything. */
export function useFeature(feature: Feature): boolean {
  const { user } = useAuth();
  if (user.isSuperAdmin || !user.entitlements) return true;
  return user.entitlements.features.includes(feature);
}

/** A feature the plan doesn't include: shown, not hidden, with what to do about it. */
export function LockedButton({ children, size = "sm" }: { children: React.ReactNode; size?: "sm" | "md" }) {
  const t = useT();
  return (
    <span className="inline-flex flex-col items-start" data-locked>
      <Button size={size} variant="secondary" disabled icon={<Lock className="size-4" aria-hidden="true" />} title={t("Upgrade your plan")}>{children}</Button>
      <span className="mt-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400">{t("Upgrade your plan")}</span>
    </span>
  );
}

type Props = {
  /** The ID to send: DOC-, REC-, BILL-, ADM- or PAT-. */
  code: string;
  /** A patient's private QR sign-up link, when there is one. */
  link?: string;
  email?: string | null;
  phone?: string | null;
  size?: "sm" | "md";
};

/**
 * "Send by Email" (from MedSync's email, replies go to the hospital) and "Send by WhatsApp"
 * (opens WhatsApp with the message ready, to send from the hospital's number).
 */
export default function ShareIdButtons({ code, link, email, phone, size = "sm" }: Props) {
  const t = useT();
  const canEmail = useFeature("EMAIL_SHARING");
  const canWhatsApp = useFeature("WHATSAPP_SHARING");
  const [open, setOpen] = useState<"EMAIL" | "WHATSAPP" | null>(null);

  return (
    <>
      <span className="inline-flex flex-wrap items-start gap-2">
        {canEmail
          ? <Button size={size} variant="secondary" icon={<Mail className="size-4" aria-hidden="true" />} onClick={() => setOpen("EMAIL")}>{t("Send by Email")}</Button>
          : <LockedButton size={size}>{t("Send by Email")}</LockedButton>}
        {canWhatsApp
          ? <Button size={size} variant="secondary" icon={<MessageCircle className="size-4" aria-hidden="true" />} onClick={() => setOpen("WHATSAPP")}>{t("Send by WhatsApp")}</Button>
          : <LockedButton size={size}>{t("Send by WhatsApp")}</LockedButton>}
      </span>
      {open && <SendDialog how={open} code={code} link={link} initial={(open === "EMAIL" ? email : phone) ?? ""} onClose={() => setOpen(null)} />}
    </>
  );
}

function SendDialog({ how, code, link, initial, onClose }: { how: "EMAIL" | "WHATSAPP"; code: string; link?: string; initial: string; onClose: () => void }) {
  const t = useT();
  const [to, setTo] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const byEmail = how === "EMAIL";

  async function submit(event?: SubmitEvent<HTMLFormElement>) {
    event?.preventDefault();
    setError("");
    if (byEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())) return setError("Enter a valid email address.");
    // Opened now, while the click still counts, so the browser doesn't block it.
    const tab = byEmail ? null : window.open("", "_blank");
    setBusy(true);
    try {
      if (byEmail) {
        await shareIdByEmail({ code, to: to.trim(), link });
        setDone(`${t("Sent to")} ${to.trim()}.`);
      } else {
        const result = await shareIdByWhatsApp({ code, to: to.trim() || undefined, link });
        if (result.mode === "link") {
          if (tab) tab.location.href = result.url;
          else window.location.href = result.url;
          setDone(t("WhatsApp opened with the message ready. Press Send there, from the hospital's WhatsApp."));
        } else {
          tab?.close();
          setDone(t("Sent on WhatsApp."));
        }
      }
    } catch (sendError) {
      tab?.close();
      setError(sendError instanceof Error ? sendError.message : "It couldn't be sent.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t(byEmail ? "Send by Email" : "Send by WhatsApp")}
      description={`${t("The message has the ID")} ${code}, ${t("the hospital's name and code, and the sign-up link.")}`}
      footer={
        done
          ? <Button onClick={onClose}>{t("Done")}</Button>
          : <>
              <Button variant="ghost" onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
              <Button onClick={() => void submit()} loading={busy} loadingLabel={t("Sending…")}>{t(byEmail ? "Send email" : "Open WhatsApp")}</Button>
            </>
      }
    >
      {done ? <Alert tone="success">{done}</Alert> : (
        <form noValidate onSubmit={(event) => void submit(event)} className="space-y-4">
          <TextField
            label={t(byEmail ? "Their email" : "Their WhatsApp number")}
            type={byEmail ? "email" : "tel"}
            dir="ltr"
            data-autofocus
            maxLength={254}
            value={to}
            placeholder={byEmail ? "name@example.com" : "+92 300 1234567"}
            hint={byEmail ? t("Replies go to the hospital email.") : t("Leave empty to choose the chat in WhatsApp.")}
            onChange={(event) => setTo(event.target.value)}
          />
          {error && <Alert tone="error">{t(error)}</Alert>}
        </form>
      )}
    </Dialog>
  );
}
