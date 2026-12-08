// Dashboard frame (all portals)
// What it does: How long the free trial lasts, and what stops when a trial or plan ends.
"use client";

import { Clock } from "lucide-react";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDate } from "@/app/lib/labels";
import { useT } from "@/app/lib/language";

/** How long the free trial lasts, and what stops when a trial or plan ends. */
export default function PlanNotice() {
  const t = useT();
  const { plan } = useAuth().user;
  if (!plan || (!plan.trial && !plan.ended)) return null;
  const patient = plan.kind === "PATIENT";
  const text = plan.ended
    ? patient
      ? "Your plan has ended, so the AI assistant is off. Your records, appointments and bills still work."
      : "This account's package has ended. The AI assistant is off and nobody new can be added. Everything else still works."
    : patient
      ? "You're on the free trial. After it ends, only the AI assistant stops."
      : "This account is on the free trial. After it ends, the AI assistant stops and nobody new can be added.";
  return (
    <p
      role="status"
      className={`mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-4 py-2 text-sm text-ink print:hidden ${
        plan.ended ? "border-amber-500/50 bg-amber-500/10" : "border-line bg-surface"
      }`}
    >
      <Clock className="size-4 shrink-0 text-brand-blue" aria-hidden="true" />
      <span>{t(text)}</span>
      <strong>
        {plan.ended ? t("Ended") : `${t("Days left")}: ${plan.daysLeft}`} · <span dir="ltr">{formatDate(plan.endsAt)}</span>
      </strong>
    </p>
  );
}
