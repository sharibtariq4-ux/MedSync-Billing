// Shared by several portals › Account › Settings › Account · route /dashboard/settings/account
// Page: The "Account" settings page. Sign-in identity, date and time display, and sign out.
"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { usePreferences } from "@/app/lib/hooks/usePreferences";
import { useSaveState } from "@/app/lib/hooks/useSaveState";
import { ROLE_LABELS } from "@/app/lib/roles";

const US_ZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
  "America/Puerto_Rico",
];

function zoneLabel(zone: string): string {
  try {
    const offset = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value;
    return `${zone.replaceAll("_", " ")}${offset ? ` (${offset})` : ""}`;
  } catch {
    return zone;
  }
}

export default function AccountSettingsPage() {
  const { user, signOut } = useAuth();
  const { preferences, update } = usePreferences();
  const save = useSaveState("Time zone saved.");
  const [signingOut, setSigningOut] = useState(false);
  const zones = useMemo(() => {
    const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : US_ZONES;
    return all.filter((zone) => !US_ZONES.includes(zone));
  }, []);

  const rows: Array<[string, string]> = [
    ["Email", user.email],
    ["Role", ROLE_LABELS[user.role]],
    ["Organization", user.organization.name],
    ["Practice code", user.organization.slug],
  ];

  return (
    <>
      <Card
        title="Account"
        description="Your sign-in identity. Email and role are managed by your organization's administrator."
        actions={
          <Link href="/dashboard/profile" className="text-sm font-semibold text-brand-blue hover:text-teal">
            Edit profile →
          </Link>
        }
      >
        <dl className="grid gap-4 sm:grid-cols-2">
          {rows.map(([term, value]) => (
            <div key={term} className="rounded-xl border border-line bg-surface-muted px-4 py-3">
              <dt className="text-xs text-ink-muted">{term}</dt>
              <dd className="mt-0.5 truncate text-sm font-medium text-ink" title={value}>{value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card title="General" description="How dates and times are shown to you.">
        <label htmlFor="timezone" className="mb-1.5 block text-sm font-semibold text-ink">Time zone</label>
        <select
          id="timezone"
          className={`${fieldControlClass} max-w-md`}
          value={preferences.general.timeZone ?? ""}
          disabled={save.saving}
          onChange={(event) => {
            const timeZone = event.target.value || null;
            void save.run(() => update({ general: { timeZone } }));
          }}
        >
          <option value="">Use organization time zone — {zoneLabel(user.organization.timezone)}</option>
          <optgroup label="United States">
            {US_ZONES.map((zone) => <option key={zone} value={zone}>{zoneLabel(zone)}</option>)}
          </optgroup>
          <optgroup label="All time zones">
            {zones.map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
          </optgroup>
        </select>
        <p className="mt-2 text-xs text-ink-muted" role={save.status === "error" ? "alert" : "status"}>
          {save.status === "saved" ? <span className="font-medium text-emerald-600">{save.message}</span>
            : save.status === "error" ? <span className="font-medium text-red-600">{save.message}</span>
              : "Appointments and activity will display in this time zone as those features roll out."}
        </p>
      </Card>

      <Card title="Sign out" description="End your session on this device. Your other devices stay signed in.">
        <Button
          variant="secondary"
          loading={signingOut}
          loadingLabel="Signing out…"
          onClick={() => {
            setSigningOut(true);
            void signOut();
          }}
        >
          Sign out of MedSync
        </Button>
      </Card>
    </>
  );
}
