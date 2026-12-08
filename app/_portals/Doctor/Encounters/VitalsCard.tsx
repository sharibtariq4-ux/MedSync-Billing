// Doctor portal › Encounters
// Part of this tab: Vital signs for this visit.
"use client";

import { useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { inlineFieldClass } from "@/app/components/ui/TextField";
import { getEncounterVitals, saveEncounterVitals, type Vitals, type VitalsValues } from "@/app/lib/letters-vitals-client";

type Field = keyof VitalsValues;
const FIELDS: Array<{ key: Field; label: string; unit: string; step: string }> = [
  { key: "systolic", label: "BP systolic", unit: "mmHg", step: "1" },
  { key: "diastolic", label: "BP diastolic", unit: "mmHg", step: "1" },
  { key: "pulse", label: "Pulse", unit: "bpm", step: "1" },
  { key: "respiratoryRate", label: "Resp. rate", unit: "/min", step: "1" },
  { key: "temperatureF", label: "Temperature", unit: "°F", step: "0.1" },
  { key: "spo2", label: "SpO2", unit: "%", step: "1" },
  { key: "weightLb", label: "Weight", unit: "lb", step: "0.1" },
  { key: "heightIn", label: "Height", unit: "in", step: "0.1" },
  { key: "painScore", label: "Pain", unit: "/10", step: "1" },
];

const toDraft = (vitals: Vitals | null) =>
  Object.fromEntries(FIELDS.map(({ key }) => [key, vitals?.[key] == null ? "" : String(vitals[key])])) as Record<Field, string>;

/** Vital signs for this visit. Reports the summary up so notes can use {vitals}. */
export default function VitalsCard({ encounterId, onSummary }: { encounterId: string; onSummary: (summary: string) => void }) {
  const [vitals, setVitals] = useState<Vitals | null>(null);
  const [editable, setEditable] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<Record<Field, string>>(toDraft(null));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getEncounterVitals(encounterId)
      .then((result) => {
        if (cancelled) return;
        setVitals(result.vitals);
        setEditable(result.editable);
        setDraft(toDraft(result.vitals));
        setNote(result.vitals?.note ?? "");
        setLoaded(true);
        onSummary(result.vitals?.summary ?? "");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Vitals could not be loaded."));
    return () => {
      cancelled = true;
    };
    // onSummary is a state setter from the parent; it doesn't change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [encounterId]);

  const height = Number(draft.heightIn);
  const weight = Number(draft.weightLb);
  const liveBmi = height > 0 && weight > 0 ? Math.round(((703 * weight) / (height * height)) * 10) / 10 : null;
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(vitals)) || note !== (vitals?.note ?? "");

  async function save() {
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const input = Object.fromEntries(FIELDS.map(({ key }) => [key, draft[key].trim() === "" ? null : Number(draft[key])])) as VitalsValues;
      const result = await saveEncounterVitals(encounterId, { ...input, note: note.trim() || null });
      setVitals(result.vitals);
      setDraft(toDraft(result.vitals));
      onSummary(result.vitals.summary);
      setSaved(true);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Vitals could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Vital signs"
      description={editable ? "Type {vitals} in the note to insert these readings." : vitals ? `Recorded ${new Date(vitals.recordedAt).toLocaleString()}` : "No vitals were recorded for this visit."}
      actions={editable && dirty ? <Button size="sm" loading={busy} onClick={() => void save()}>Save vitals</Button> : undefined}
    >
      {!loaded && !error ? (
        <p className="text-sm text-ink-muted">Loading…</p>
      ) : editable ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {FIELDS.map(({ key, label, unit, step }) => (
              <label key={key} className="block text-xs font-semibold text-ink">
                {label} <span className="font-normal text-ink-muted">({unit})</span>
                <input
                  type="number"
                  inputMode="decimal"
                  step={step}
                  className={`${inlineFieldClass} mt-1 w-full py-1.5`}
                  value={draft[key]}
                  onChange={(event) => {
                    setSaved(false);
                    setDraft((current) => ({ ...current, [key]: event.target.value }));
                  }}
                />
              </label>
            ))}
            <div className="text-xs font-semibold text-ink">
              BMI <span className="font-normal text-ink-muted">(calculated)</span>
              <p className="mt-1 py-1.5 text-sm font-normal">{liveBmi ?? "—"}</p>
            </div>
          </div>
          <label className="mt-3 block text-xs font-semibold text-ink">
            Note <span className="font-normal text-ink-muted">(optional, e.g. &quot;BP repeated after 5 min&quot;)</span>
            <input className={`${inlineFieldClass} mt-1 w-full py-1.5`} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
        </>
      ) : vitals ? (
        <p className="text-sm text-ink">{vitals.summary}</p>
      ) : null}
      {vitals && vitals.flags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {vitals.flags.map((flag) => (
            <StatusBadge key={flag.field} tone={flag.level === "high" ? "danger" : "warning"}>{flag.message}</StatusBadge>
          ))}
        </div>
      )}
      {saved && <div className="mt-3"><Alert tone="success">Vitals saved.</Alert></div>}
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
    </Card>
  );
}
