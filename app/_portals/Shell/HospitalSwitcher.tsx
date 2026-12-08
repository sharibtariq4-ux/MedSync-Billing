// Dashboard frame (all portals)
// What it does: Shows which hospital is open.
"use client";

import { useEffect, useState } from "react";
import { Building2 } from "lucide-react";
import { switchHospital } from "@/app/lib/accounts-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { useT } from "@/app/lib/language";
import { workspaceHome } from "@/app/lib/roles";

/** Shows which hospital is open. People with more than one can switch here. */
export default function HospitalSwitcher() {
  const t = useT();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(""), 6000);
    return () => window.clearTimeout(timer);
  }, [error]);

  async function change(id: string) {
    if (id === user.organizationId) return;
    setBusy(true);
    setError("");
    try {
      const { user: next } = await switchHospital(id);
      // A full reload, so nothing from the last hospital stays on the screen.
      window.location.assign(workspaceHome(next.role));
    } catch (switchError) {
      setError(switchError instanceof Error ? switchError.message : "The hospital couldn't be opened.");
      setBusy(false);
    }
  }

  if (user.hospitals.length < 2) {
    return (
      <span className="hidden max-w-44 items-center gap-1.5 truncate text-sm font-semibold text-ink lg:inline-flex" title={user.organization.name}>
        <Building2 className="size-4 shrink-0 text-teal" aria-hidden="true" />
        <span className="truncate" dir="auto">{user.organization.name}</span>
      </span>
    );
  }

  return (
    <div className="relative">
      <Building2 className="pointer-events-none absolute inset-y-0 left-2.5 my-auto size-4 text-teal" aria-hidden="true" />
      <select
        aria-label={t("Hospital")}
        title={user.organization.name}
        value={user.organizationId}
        disabled={busy}
        onChange={(event) => void change(event.target.value)}
        className="h-10 w-11 cursor-pointer truncate rounded-xl border border-line bg-surface pl-8 pr-1 text-sm font-semibold text-ink disabled:opacity-60 sm:w-44"
      >
        {user.hospitals.map((hospital) => <option key={hospital.id} value={hospital.id}>{hospital.name}</option>)}
      </select>
      {error && <p role="alert" className="absolute right-0 top-12 w-64 rounded-xl border border-line bg-surface p-3 text-sm font-medium text-red-600 shadow-lg">{error}</p>}
    </div>
  );
}
