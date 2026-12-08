// Shared by several portals › Appointments
// Part of this tab: Shows which package or membership covers this visit, and lets staff apply or undo one.
"use client";

import { useEffect, useState } from "react";
import { Package } from "lucide-react";
import Button from "@/app/components/ui/Button";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { getAppointmentPackages, redeemPackage, undoPackage, type AppointmentPackages } from "@/app/lib/sales-client";

/** Shows which package or membership covers this visit, and lets staff apply or undo one. */
export default function PackagePanel({ appointmentId, cancelled }: { appointmentId: string; cancelled: boolean }) {
  const [data, setData] = useState<AppointmentPackages | null>(null);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let stop = false;
    getAppointmentPackages(appointmentId).then((result) => !stop && setData(result)).catch(() => undefined);
    return () => {
      stop = true;
    };
  }, [appointmentId]);

  if (!data || (!data.redeemed && (!data.options.length || cancelled))) return null;

  async function act(work: () => Promise<AppointmentPackages>) {
    setBusy(true);
    setError("");
    try {
      setData(await work());
      setChoice("");
    } catch (actError) {
      setError(actError instanceof Error ? actError.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-5 rounded-xl border border-line p-3 text-sm">
      <p className="mb-2 flex items-center gap-2 font-semibold text-ink"><Package className="size-4" aria-hidden="true" /> Package or membership</p>
      {data.redeemed ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-ink">Covered by <span className="font-semibold">{data.redeemed.name}</span></span>
          <Button size="sm" variant="ghost" loading={busy} onClick={() => void act(() => undoPackage(appointmentId))}>Undo</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Choose a package" className={`${fieldControlClass} max-w-xs`} value={choice} onChange={(event) => setChoice(event.target.value)}>
            <option value="">Use a visit from…</option>
            {data.options.map((option) => (
              <option key={option.id} value={option.id}>{option.name} ({option.visitsLeft} left)</option>
            ))}
          </select>
          <Button size="sm" variant="secondary" loading={busy} disabled={!choice} onClick={() => void act(() => redeemPackage(appointmentId, choice))}>Apply</Button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm font-medium text-red-600">{error}</p>}
    </div>
  );
}
