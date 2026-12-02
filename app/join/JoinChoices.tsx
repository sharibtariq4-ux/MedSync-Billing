"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { QrCode } from "lucide-react";
import { LanguageToggle, Localized, useT } from "../lib/language";

const noUpdates = () => () => undefined;
const readHash = () => window.location.hash;

export default function JoinChoices() {
  const t = useT();
  const hash = useSyncExternalStore(noUpdates, readHash, () => "");
  return (
    <Localized className="text-center">
      <div className="mb-4 flex justify-end"><LanguageToggle /></div>
      <QrCode className="mx-auto size-14 text-teal" aria-hidden="true" />
      <h2 className="mt-5 text-2xl font-bold text-ink">{t("Join your hospital")}</h2>
      <p className="mt-3 text-sm leading-6 text-ink-muted">{t("Are you new here, or do you already have a MedSync account?")}</p>
      {/* Plain links keep the private code after the # and load a fresh page. */}
      <div className="mt-7 grid gap-3">
        <a href={`/portal/patient/register${hash}`} className="medsync-primary-action inline-flex h-12 items-center justify-center rounded-xl px-6 text-sm font-semibold">
          {t("I'm new: sign up")}
        </a>
        <a href={`/dashboard/hospitals${hash}`} className="inline-flex h-12 items-center justify-center rounded-xl border border-line bg-surface px-6 text-sm font-semibold text-ink hover:bg-surface-muted">
          {t("I have an account")}
        </a>
      </div>
      <p className="mt-5 text-xs leading-5 text-ink-muted">
        {t("If you need to log in first, scan the code again under My Hospitals afterwards.")}{" "}
        <Link href="/ask" className="font-semibold text-brand-blue">{t("Need help?")}</Link>
      </p>
    </Localized>
  );
}
