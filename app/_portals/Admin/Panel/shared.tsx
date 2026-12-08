// Admin portal › Panel
// Part of this tab: Helpers shared by the Admin Panel tabs: data loading, search bar, rows, badges and the confirm dialog type.
"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass } from "@/app/components/ui/TextField";
import type { AccessState, PanelHospital, PanelQuery } from "@/app/lib/accounts-client";
import { Localized, useT } from "@/app/lib/language";

export const errorText = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

/** What every tab needs: the hospitals, who's looking, and the search and hospital filter. */
export type PanelContext = {
  isSuperAdmin: boolean;
  hospitals: PanelHospital[];
  /** The search box and the hospital filter. */
  query: PanelQuery;
  /** Reads the hospital list again after it changes. */
  reloadHospitals: () => Promise<void>;
};

/** Loads a tab's data, and loads it again when the search changes or after an action. */
export function usePanelData<T>(key: string, load: () => Promise<T>) {
  const [state, setState] = useState<{ key: string; data: T } | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const loader = useRef(load);
  useEffect(() => {
    loader.current = load;
  });

  useEffect(() => {
    let cancelled = false;
    loader.current()
      .then((data) => {
        if (cancelled) return;
        setState({ key, data });
        setError("");
      })
      .catch((loadError: unknown) => !cancelled && setError(errorText(loadError)));
    return () => {
      cancelled = true;
    };
  }, [key, version]);

  return {
    // Results from an earlier search aren't shown under a new one.
    data: state?.key === key ? state.data : null,
    error,
    reload: () => setVersion((value) => value + 1),
    setData: (data: T) => setState({ key, data }),
  };
}

export function Loading({ error }: { error: string }) {
  const t = useT();
  return error ? <Alert tone="error">{t(error)}</Alert> : <div className="flex justify-center py-12 text-brand-blue"><Spinner label={t("Loading")} /></div>;
}

/** The search box and hospital filter at the top of every tab. */
export function SearchBar({ value, onChange, hospitals, hospitalId, onHospital, showHospitals }: {
  value: string;
  onChange: (value: string) => void;
  hospitals: PanelHospital[];
  hospitalId: string;
  onHospital: (id: string) => void;
  showHospitals: boolean;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-3 sm:flex-row">
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute inset-y-0 start-4 my-auto size-5 text-ink-muted" aria-hidden="true" />
        <input type="search" aria-label={t("Search by name or ID")} placeholder={t("Search by name or ID")} maxLength={80} value={value} onChange={(event) => onChange(event.target.value)} className={`${fieldControlClass} ps-12 text-base`} />
      </div>
      {showHospitals && (
        <select aria-label={t("Hospital")} value={hospitalId} onChange={(event) => onHospital(event.target.value)} className={`${fieldControlClass} text-base sm:w-72`}>
          <option value="">{t("All hospitals")}</option>
          {hospitals.map((hospital) => <option key={hospital.id} value={hospital.id}>{hospital.name}</option>)}
        </select>
      )}
    </div>
  );
}

const ACCESS: Record<AccessState, { label: string; tone: "success" | "neutral" | "danger" | "warning" }> = {
  ON: { label: "On", tone: "success" },
  OFF: { label: "Off", tone: "neutral" },
  BLOCKED: { label: "Blocked", tone: "danger" },
  PENDING: { label: "Pending", tone: "warning" },
  NO_ACCOUNT: { label: "No account yet", tone: "neutral" },
};

export function AccessBadge({ access }: { access: AccessState }) {
  const t = useT();
  return <StatusBadge tone={ACCESS[access].tone}>{t(ACCESS[access].label)}</StatusBadge>;
}

/** One row: ID + Name + Hospital + Status first, then more details and the buttons. */
export function PanelRow({ id, name, hospital, status, details, children }: {
  id: string | null;
  name: string;
  hospital: string;
  status: ReactNode;
  /** [label, value] pairs. Blank values are left out. */
  details?: Array<[string, ReactNode]>;
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <li className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <div className="grid gap-x-6 gap-y-2 sm:grid-cols-[minmax(8rem,auto)_1fr_1fr_auto] sm:items-center">
        <p className="break-all font-mono text-base font-bold text-brand-blue" dir="ltr">{id ?? "—"}</p>
        <p className="text-base font-semibold text-ink" dir="auto">{name}</p>
        <p className="text-sm text-ink-muted" dir="auto">{hospital}</p>
        <div>{status}</div>
      </div>
      {details && (
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          {details.filter(([, value]) => value !== null && value !== undefined && value !== "").map(([label, value]) => (
            <div key={label} className="flex gap-1.5">
              <dt className="text-ink-muted">{t(label)}:</dt>
              <dd className="font-medium text-ink" dir="auto">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {children && <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">{children}</div>}
    </li>
  );
}

export type Confirm = { title: string; text: string; action: string; danger?: boolean; run: () => Promise<unknown> };

/** Asks before something that takes someone's access away, and shows any error in the same window. */
export function ConfirmDialog({ confirm, onClose, onDone }: { confirm: Confirm; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run() {
    setBusy(true);
    setError("");
    try {
      await confirm.run();
      onDone();
    } catch (runError) {
      setError(errorText(runError));
      setBusy(false);
    }
  }
  return (
    <Dialog open size="sm" title={t(confirm.title)} onClose={onClose} footer={
      <>
        <Button variant="ghost" disabled={busy} onClick={onClose}>{t("Cancel")}</Button>
        <Button variant={confirm.danger ? "danger" : "primary"} loading={busy} onClick={() => void run()}>{t(confirm.action)}</Button>
      </>
    }>
      <Localized className="space-y-4">
        <p className="text-sm leading-6 text-ink">{t(confirm.text)}</p>
        {error && <Alert tone="error">{t(error)}</Alert>}
      </Localized>
    </Dialog>
  );
}
