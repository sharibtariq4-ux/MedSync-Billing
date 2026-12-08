// Website › shared component (components)
// What it does: Shows a new administrator's sign-in details once, right after a hospital is made.
"use client";

import { useState } from "react";
import { Copy, KeyRound } from "lucide-react";
import Alert from "./ui/Alert";
import Button from "./ui/Button";
import { useT } from "../lib/language";

export type ShownCredentials = {
  hospitalName: string;
  hospitalCode: string | null;
  hospitalEmail?: string | null;
  adminId: string | null;
  adminEmail?: string | null;
  temporaryPassword: string;
  expiresAt: string;
  loginUrl?: string;
  /** A single doctor signs in on the Doctor portal; everyone else on the Admin portal. */
  adminRole?: string;
};

/**
 * The new administrator's sign-in details. Shown once: only a hash of the temporary password is
 * kept, so it can't be shown again (the Super Admin can make a new one).
 */
export default function CredentialsCard({ credentials, emailed = true }: { credentials: ShownCredentials; emailed?: boolean }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const rows: Array<[string, string | null | undefined]> = [
    ["Hospital", credentials.hospitalName],
    ["Hospital code", credentials.hospitalCode],
    ["Email", credentials.adminEmail ?? credentials.hospitalEmail],
    ["Admin ID", credentials.adminId],
    ["Temporary password", credentials.temporaryPassword],
    ["Sign in at", credentials.loginUrl],
  ];
  const shown = rows.filter((row): row is [string, string] => Boolean(row[1]));
  const expires = new Date(credentials.expiresAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

  async function copy() {
    try {
      await navigator.clipboard.writeText(shown.map(([label, value]) => `${label}: ${value}`).join("\n"));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-4" data-credentials>
      <Alert tone="warning">
        {t("Save these now. The temporary password is shown only once.")} {emailed ? t("They were also emailed to the hospital email.") : ""}
      </Alert>
      <dl className="divide-y divide-line rounded-2xl border border-line bg-surface">
        {shown.map(([label, value]) => (
          <div key={label} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <dt className="text-sm text-ink-muted">{t(label)}</dt>
            <dd className={`break-all font-mono text-base font-bold ${label === "Temporary password" ? "text-brand-blue" : "text-ink"}`} dir="ltr" data-field={label}>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="flex items-start gap-2 text-sm text-ink-muted">
        <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{t(credentials.adminRole === "DOCTOR" ? "Sign in on the Doctor portal" : "Sign in on the Admin portal")} {t("with the hospital code, the email and this password. You then choose your own password. The temporary password stops working on")} <span dir="ltr">{expires}</span>.</span>
      </p>
      <Button variant="secondary" icon={<Copy className="size-4" aria-hidden="true" />} onClick={() => void copy()}>{t(copied ? "Copied" : "Copy all")}</Button>
    </div>
  );
}
