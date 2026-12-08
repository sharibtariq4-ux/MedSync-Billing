// Doctor portal › Encounters
// Part of this tab: The diagnosis (ICD-10) and procedure (CPT/HCPCS) editors on an encounter.
"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass, inlineFieldClass } from "@/app/components/ui/TextField";
import {
  setEncounterDiagnoses,
  setEncounterProcedures,
  type Encounter,
  type EncounterDiagnosis,
  type ProcedureInput,
  type ProcedureSystem,
} from "@/app/lib/api-client";
import CodeSearch from "@/app/_portals/Doctor/Encounters/CodeSearch";
import DiagnosisSuggestions from "@/app/_portals/Doctor/Encounters/DiagnosisSuggestions";

const MAX_DIAGNOSES = 12;
const MAX_POINTERS = 4;

function sourceBadge(source: string) {
  return source === "CODER" ? <StatusBadge tone="pending">Added in coding</StatusBadge> : null;
}

/** Ordered ICD-10-CM diagnoses; the first is the primary diagnosis on the claim. */
export function DiagnosesCard({ encounter, onSaved }: { encounter: Encounter; onSaved: (encounter: Encounter) => void }) {
  const editable = encounter.can.editCodes;
  const [draft, setDraft] = useState<Array<Pick<EncounterDiagnosis, "code" | "display" | "description" | "source">>>(encounter.diagnoses);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = draft.map((item) => item.code).join() !== encounter.diagnoses.map((item) => item.code).join();

  function move(index: number, step: -1 | 1) {
    setDraft((items) => {
      const next = [...items];
      [next[index], next[index + step]] = [next[index + step], next[index]];
      return next;
    });
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const saved = await setEncounterDiagnoses(encounter.id, draft.map((item) => ({ code: item.code })));
      setDraft(saved.diagnoses);
      onSaved(saved);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Diagnoses could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card
      title="Diagnoses"
      description="ICD-10-CM, in claim order. The first is the primary diagnosis."
      actions={editable && dirty ? (
        <>
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => setDraft(encounter.diagnoses)}>Discard</Button>
          <Button size="sm" loading={saving} onClick={() => void save()}>Save diagnoses</Button>
        </>
      ) : undefined}
    >
      {draft.length ? (
        <ol className="divide-y divide-line rounded-xl border border-line">
          {draft.map((item, index) => (
            <li key={item.code} className="flex items-start gap-3 px-4 py-3 text-sm">
              <span className="mt-0.5 w-5 shrink-0 text-xs font-semibold text-ink-muted">{index + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="font-mono font-semibold text-ink">{item.display}</p>
                <p className="text-ink-muted">{item.description ?? "—"}</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  {index === 0 && <StatusBadge tone="info">Primary</StatusBadge>}
                  {sourceBadge(item.source)}
                </div>
              </div>
              {editable && (
                <div className="flex shrink-0 gap-1">
                  <IconButton label="Move up" disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp className="size-4" /></IconButton>
                  <IconButton label="Move down" disabled={index === draft.length - 1} onClick={() => move(index, 1)}><ArrowDown className="size-4" /></IconButton>
                  <IconButton label={`Remove ${item.display}`} onClick={() => setDraft((items) => items.filter((_, position) => position !== index))}>
                    <Trash2 className="size-4" />
                  </IconButton>
                </div>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-ink-muted">No diagnoses yet.</p>
      )}

      {editable && draft.length < MAX_DIAGNOSES && (
        <div className="mt-4">
          <CodeSearch
            system="ICD10CM"
            label="Add a diagnosis"
            placeholder="Search by code (J20.9) or words (acute bronchitis)"
            exclude={draft.map((item) => item.code)}
            onPick={(match) => setDraft((items) => [...items, { code: match.code, display: match.display, description: match.description, source: "NEW" }])}
          />
          <DiagnosisSuggestions
            encounterId={encounter.id}
            exclude={draft.map((item) => item.code)}
            onAdd={(match) => setDraft((items) => (items.some((item) => item.code === match.code) ? items : [...items, { code: match.code, display: match.display, description: match.description, source: "NEW" }]))}
          />
        </div>
      )}
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
    </Card>
  );
}

type ProcedureDraft = ProcedureInput & { key: string; source: string; modifiersText: string };

let draftKey = 0;
function toDraft(encounter: Encounter): ProcedureDraft[] {
  return encounter.procedures.map((procedure) => ({
    key: procedure.id,
    codeSystem: procedure.codeSystem,
    code: procedure.code,
    description: procedure.description,
    units: procedure.units,
    modifiers: procedure.modifiers,
    modifiersText: procedure.modifiers.join(", "),
    diagnosisPointers: procedure.diagnosisPointers,
    source: procedure.source,
  }));
}

function serialize(items: ProcedureDraft[]) {
  return JSON.stringify(items.map(({ codeSystem, code, description, units, modifiersText, diagnosisPointers }) => [
    codeSystem, code, description ?? "", units, modifiersText.replace(/\s/g, ""), diagnosisPointers,
  ]));
}

/** Services performed (CPT or HCPCS Level II), each linked to the diagnoses it treats. */
export function ProceduresCard({ encounter, onSaved }: { encounter: Encounter; onSaved: (encounter: Encounter) => void }) {
  const editable = encounter.can.editCodes;
  const [draft, setDraft] = useState<ProcedureDraft[]>(() => toDraft(encounter));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState<ProcedureSystem | null>(null);
  const dirty = serialize(draft) !== serialize(toDraft(encounter));
  const diagnoses = encounter.diagnoses;

  function update(key: string, patch: Partial<ProcedureDraft>) {
    setDraft((items) => items.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function addLine(line: Omit<ProcedureDraft, "key" | "source" | "modifiersText" | "modifiers" | "units" | "diagnosisPointers">) {
    draftKey += 1;
    setDraft((items) => [
      ...items,
      { ...line, key: `new-${draftKey}`, source: "NEW", units: 1, modifiers: [], modifiersText: "", diagnosisPointers: diagnoses.length ? [1] : [] },
    ]);
    setAdding(null);
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const saved = await setEncounterProcedures(
        encounter.id,
        draft.map((item) => ({
          codeSystem: item.codeSystem,
          code: item.code,
          description: item.codeSystem === "CPT" ? item.description : undefined,
          units: Number(item.units),
          modifiers: item.modifiersText.split(/[,\s]+/).filter(Boolean),
          diagnosisPointers: item.diagnosisPointers,
        })),
      );
      setDraft(toDraft(saved));
      onSaved(saved);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Procedures could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card
      title="Procedures & services"
      description="CPT or HCPCS Level II. Link each line to the diagnoses it treats (up to 4)."
      actions={editable && dirty ? (
        <>
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => setDraft(toDraft(encounter))}>Discard</Button>
          <Button size="sm" loading={saving} onClick={() => void save()}>Save procedures</Button>
        </>
      ) : undefined}
    >
      {draft.length ? (
        <ul className="space-y-3">
          {draft.map((item, index) => (
            <li key={item.key} className="rounded-xl border border-line p-4 text-sm">
              <div className="flex flex-wrap items-start gap-3">
                <span className="mt-0.5 w-5 shrink-0 text-xs font-semibold text-ink-muted">{index + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-mono font-semibold text-ink">
                    {item.codeSystem} {item.code}
                    {!editable && item.modifiers.length > 0 && <span className="ml-2 text-ink-muted">-{item.modifiers.join(" -")}</span>}
                  </p>
                  {editable && item.codeSystem === "CPT" ? (
                    <input
                      aria-label={`Description for CPT ${item.code}`}
                      className={`${fieldControlClass} mt-2`}
                      maxLength={200}
                      value={item.description ?? ""}
                      onChange={(event) => update(item.key, { description: event.target.value })}
                      placeholder="Description (your practice's wording)"
                    />
                  ) : (
                    <p className="text-ink-muted">{item.description}</p>
                  )}
                  {sourceBadge(item.source) && <div className="mt-1">{sourceBadge(item.source)}</div>}
                </div>
                {editable && (
                  <IconButton label={`Remove ${item.code}`} onClick={() => setDraft((items) => items.filter((line) => line.key !== item.key))}>
                    <Trash2 className="size-4" />
                  </IconButton>
                )}
              </div>

              <div className="mt-3 grid gap-3 pl-8 sm:grid-cols-[100px_140px_minmax(0,1fr)]">
                <label className="text-xs text-ink-muted">
                  Units
                  {editable ? (
                    <input
                      type="number"
                      min={0.01}
                      max={999}
                      step={1}
                      className={`${inlineFieldClass} mt-1 w-full py-2`}
                      value={item.units}
                      onChange={(event) => update(item.key, { units: Number(event.target.value) })}
                    />
                  ) : (
                    <span className="mt-1 block text-sm text-ink">{item.units}</span>
                  )}
                </label>
                <label className="text-xs text-ink-muted">
                  Modifiers
                  {editable ? (
                    <input
                      className={`${inlineFieldClass} mt-1 w-full py-2 font-mono uppercase`}
                      value={item.modifiersText}
                      maxLength={14}
                      placeholder="e.g. 25"
                      onChange={(event) => update(item.key, { modifiersText: event.target.value.toUpperCase() })}
                    />
                  ) : (
                    <span className="mt-1 block text-sm text-ink">{item.modifiers.join(", ") || "—"}</span>
                  )}
                </label>
                <fieldset className="text-xs text-ink-muted">
                  <legend>Diagnosis pointers</legend>
                  {diagnoses.length ? (
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {diagnoses.map((diagnosis) => {
                        const selected = item.diagnosisPointers.includes(diagnosis.sequence);
                        const full = !selected && item.diagnosisPointers.length >= MAX_POINTERS;
                        return (
                          <button
                            key={diagnosis.sequence}
                            type="button"
                            aria-pressed={selected}
                            disabled={!editable || full}
                            title={`${diagnosis.display} ${diagnosis.description ?? ""}`}
                            onClick={() =>
                              update(item.key, {
                                diagnosisPointers: selected
                                  ? item.diagnosisPointers.filter((pointer) => pointer !== diagnosis.sequence)
                                  : [...item.diagnosisPointers, diagnosis.sequence],
                              })
                            }
                            className={`rounded-lg px-2.5 py-1.5 font-mono text-xs font-semibold ring-1 ring-inset transition disabled:cursor-not-allowed ${
                              selected ? "bg-brand-blue text-white ring-brand-blue" : "text-ink ring-line hover:ring-brand-blue/50 disabled:opacity-50"
                            }`}
                          >
                            {diagnosis.sequence}·{diagnosis.display}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <span className="mt-1 block text-sm">Save diagnoses first.</span>
                  )}
                </fieldset>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-muted">No procedures or services yet.</p>
      )}

      {editable && (
        <div className="mt-4">
          {adding === "HCPCS" ? (
            <CodeSearch
              system="HCPCS"
              label="Add an HCPCS Level II code"
              placeholder="Search by code (G0439) or words (wellness visit)"
              exclude={draft.filter((item) => item.codeSystem === "HCPCS").map((item) => item.code)}
              onPick={(match) => addLine({ codeSystem: "HCPCS", code: match.code, description: match.description })}
            />
          ) : adding === "CPT" ? (
            <CptEntry onAdd={(code, description) => addLine({ codeSystem: "CPT", code, description })} onCancel={() => setAdding(null)} />
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setAdding("CPT")}>Add CPT code</Button>
              <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setAdding("HCPCS")}>Add HCPCS code</Button>
            </div>
          )}
          {adding && adding !== "CPT" && (
            <button type="button" className="mt-2 text-xs font-semibold text-ink-muted hover:text-ink" onClick={() => setAdding(null)}>Cancel</button>
          )}
        </div>
      )}
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
    </Card>
  );
}

/**
 * CPT codes and descriptions are licensed by the AMA, so MedSync doesn't ship them:
 * the code's shape is checked here and on the server, and the practice supplies the wording.
 */
function CptEntry({ onAdd, onCancel }: { onAdd: (code: string, description: string) => void; onCancel: () => void }) {
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");

  function add() {
    const normalized = code.trim().toUpperCase();
    if (!/^(\d{5}|\d{4}[FTU])$/.test(normalized)) return setError("A CPT code is 5 digits, or 4 digits followed by F, T or U.");
    if (description.trim().length < 3) return setError("Enter a description.");
    onAdd(normalized, description.trim());
  }

  return (
    <div className="rounded-xl border border-line bg-surface-muted p-4">
      <div className="grid gap-3 sm:grid-cols-[140px_minmax(0,1fr)]">
        <label className="text-sm font-semibold text-ink">
          CPT code
          <input className={`${fieldControlClass} mt-1.5 font-mono`} data-autofocus maxLength={5} value={code} onChange={(event) => setCode(event.target.value)} placeholder="99213" />
        </label>
        <label className="text-sm font-semibold text-ink">
          Description
          <input className={`${fieldControlClass} mt-1.5`} maxLength={200} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Office visit, established patient" />
        </label>
      </div>
      <p className="mt-2 text-xs text-ink-muted">CPT descriptions are AMA-licensed and aren&apos;t included in MedSync. Only the code&apos;s format is checked.</p>
      {error && <p role="alert" className="mt-2 text-sm font-medium text-red-600">{error}</p>}
      <div className="mt-3 flex gap-2">
        <Button size="sm" onClick={add}>Add line</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

function IconButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="rounded-lg p-1.5 text-ink-muted transition hover:bg-surface-muted hover:text-ink disabled:opacity-30"
    >
      {children}
    </button>
  );
}
