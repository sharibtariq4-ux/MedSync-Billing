// Website › shared component (components › auth)
// What it does: The short explanation above the sign-up form.
"use client";

import { LanguageToggle, useT } from "../../lib/language";
import type { ApiRole } from "../../lib/roles";
import MedBotOrb from "../MedBotOrb";

const TITLES: Record<ApiRole, string> = {
  PATIENT: "Patient sign up",
  DOCTOR: "Doctor sign up",
  RECEPTIONIST: "Receptionist sign up",
  BILLING_SPECIALIST: "Biller sign up",
  ADMIN: "Hospital Admin sign up",
};

export default function SignUpIntro({ role }: { role: ApiRole }) {
  const t = useT();
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <MedBotOrb size={64} />
        <LanguageToggle />
      </div>
      <h2 className="mt-5 text-3xl font-bold tracking-tight text-ink">{t(TITLES[role])}</h2>
      <p className="mt-2 text-sm leading-6 text-ink-muted">
        {t(role === "PATIENT"
          ? "You need the Patient ID from your hospital. With your private QR code, the Admin doesn't need to approve you."
          : "You need the ID the Admin created for you. You can log in after the Admin approves you.")}
      </p>
    </>
  );
}
