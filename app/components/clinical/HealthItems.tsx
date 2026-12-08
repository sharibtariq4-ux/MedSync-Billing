// Website › shared component (components › clinical)
// What it does: Lists and edits allergies, medications, problems and immunizations on the health record.
"use client";

import { useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import Card from "../ui/Card";
import Dialog from "../ui/Dialog";
import StatusBadge, { type StatusTone } from "../ui/StatusBadge";
import TextField, { fieldControlClass } from "../ui/TextField";
import { safetyWarnings, saveHealthItem, type HealthItem, type HealthItemInput, type ItemKind } from "../../lib/health-client";
import { formatDate } from "../../lib/labels";

const KINDS: Array<{ kind: ItemKind; title: string; one: string; empty: string }> = [
  { kind: "ALLERGY", title: "Allergies", one: "allergy", empty: "No allergies have been entered. This doesn't mean there are none." },
  { kind: "MEDICATION", title: "Medications", one: "medication", empty: "No medications entered." },
  { kind: "PROBLEM", title: "Problems", one: "problem", empty: "No problems entered." },
  { kind: "IMMUNIZATION", title: "Immunizations", one: "immunization", empty: "No immunizations entered." },
];
const STATUS: Record<HealthItem["status"], { label: string; tone: StatusTone }> = {
  ACTIVE: { label: "Active", tone: "info" },
  INACTIVE: { label: "Inactive", tone: "neutral" },
  RESOLVED: { label: "Resolved", tone: "success" },
  COMPLETED: { label: "Given", tone: "success" },
  ENTERED_IN_ERROR: { label: "Entered in error", tone: "danger" },
};
const STATUS_CHOICES: Record<ItemKind, HealthItem["status"][]> = {
  ALLERGY: ["ACTIVE", "INACTIVE", "ENTERED_IN_ERROR"],
  MEDICATION: ["ACTIVE", "INACTIVE", "ENTERED_IN_ERROR"],
  PROBLEM: ["ACTIVE", "INACTIVE", "RESOLVED", "ENTERED_IN_ERROR"],
  IMMUNIZATION: ["COMPLETED", "ENTERED_IN_ERROR"],
};

type Field = { key: "code" | "reaction" | "dose" | "route" | "frequency" | "prescriber" | "lotNumber" | "manufacturer" | "site"; label: string; max: number };
const FIELDS: Record<ItemKind, Field[]> = {
  ALLERGY: [{ key: "reaction", label: "Reaction", max: 300 }],
  MEDICATION: [
    { key: "dose", label: "Dose", max: 100 },
    { key: "route", label: "Route", max: 60 },
    { key: "frequency", label: "How often", max: 100 },
    { key: "prescriber", label: "Prescribed by", max: 120 },
  ],
  PROBLEM: [{ key: "code", label: "ICD-10 code", max: 20 }],
  IMMUNIZATION: [
    { key: "code", label: "CVX code", max: 20 },
    { key: "lotNumber", label: "Lot number", max: 60 },
    { key: "manufacturer", label: "Manufacturer", max: 120 },
    { key: "site", label: "Where on the body", max: 60 },
  ],
};

function summary(item: HealthItem): string {
  const dates = item.kind === "IMMUNIZATION"
    ? item.startDate && formatDate(item.startDate, { utc: true })
    : [item.startDate && `from ${formatDate(item.startDate, { utc: true })}`, item.endDate && `to ${formatDate(item.endDate, { utc: true })}`].filter(Boolean).join(" ");
  return [
    item.severity && `${item.severity.charAt(0)}${item.severity.slice(1).toLowerCase()}`,
    item.reaction, item.dose, item.route, item.frequency, item.prescriber && `by ${item.prescriber}`,
    item.code, item.lotNumber && `lot ${item.lotNumber}`, item.manufacturer, item.site, dates,
  ].filter(Boolean).join(" · ");
}

/**
 * Allergies, medications, problems and immunizations. Pass patientId and onSaved to
 * let a clinician add and change entries; without them it's a read-only view.
 */
export default function HealthItems({ items, patientId, onSaved }: { items: HealthItem[]; patientId?: string; onSaved?: (item: HealthItem) => void }) {
  const [editing, setEditing] = useState<{ kind: ItemKind; item: HealthItem | null } | null>(null);
  const canEdit = Boolean(patientId && onSaved);

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-2">
        {KINDS.map(({ kind, title, one, empty }) => {
          const rows = items.filter((item) => item.kind === kind);
          return (
            <Card
              key={kind}
              title={title}
              actions={canEdit ? (
                <Button size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden="true" />} aria-label={`Add ${one}`} onClick={() => setEditing({ kind, item: null })}>Add</Button>
              ) : undefined}
            >
              {!rows.length ? <p className="text-sm text-ink-muted">{empty}</p> : (
                <ul className="divide-y divide-line">
                  {rows.map((item) => (
                    <li key={item.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                      <div className="min-w-0">
                        <p className={item.status === "ENTERED_IN_ERROR" ? "text-ink-muted line-through" : "font-semibold text-ink"}>{item.name}</p>
                        {summary(item) && <p className="text-xs text-ink-muted">{summary(item)}</p>}
                        {item.notes && <p className="whitespace-pre-wrap text-xs text-ink-muted">{item.notes}</p>}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <StatusBadge tone={STATUS[item.status].tone}>{STATUS[item.status].label}</StatusBadge>
                        {canEdit && item.status !== "ENTERED_IN_ERROR" && (
                          <button type="button" className="text-xs font-semibold text-brand-blue hover:text-teal" aria-label={`Edit ${item.name}`} onClick={() => setEditing({ kind, item })}>Edit</button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          );
        })}
      </div>
      {editing && patientId && onSaved && (
        <ItemDialog
          kind={editing.kind}
          item={editing.item}
          patientId={patientId}
          onClose={() => setEditing(null)}
          onSaved={(item) => {
            setEditing(null);
            onSaved(item);
          }}
        />
      )}
    </>
  );
}

function ItemDialog({ kind, item, patientId, onClose, onSaved }: { kind: ItemKind; item: HealthItem | null; patientId: string; onClose: () => void; onSaved: (item: HealthItem) => void }) {
  const one = KINDS.find((row) => row.kind === kind)?.one ?? "entry";
  const [form, setForm] = useState<Record<string, string>>(() => ({
    name: item?.name ?? "",
    status: item?.status ?? STATUS_CHOICES[kind][0],
    severity: item?.severity ?? "",
    startDate: item?.startDate ?? "",
    endDate: item?.endDate ?? "",
    notes: item?.notes ?? "",
    ...Object.fromEntries(FIELDS[kind].map((field) => [field.key, item?.[field.key] ?? ""])),
  }));
  const [warnings, setWarnings] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function set(key: string, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
    // A changed name needs a new check.
    setWarnings(null);
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const { severity, ...rest } = form;
      const input = {
        ...rest,
        ...(kind === "ALLERGY" ? { severity } : {}),
        ...(item ? {} : { kind }),
        ...(warnings ? { confirmWarnings: true } : {}),
      } as HealthItemInput;
      if (kind === "IMMUNIZATION") delete input.endDate;
      onSaved(await saveHealthItem(patientId, item?.id ?? null, input));
    } catch (saveError) {
      const found = safetyWarnings(saveError);
      if (found) setWarnings(found);
      else setError(saveError instanceof Error ? saveError.message : "This couldn't be saved.");
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title={item ? `Edit ${one}` : `Add ${one}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant={warnings ? "danger" : "primary"} loading={saving} disabled={!form.name.trim()} onClick={() => void save()}>{warnings ? "Save anyway" : "Save"}</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {error && <div className="sm:col-span-2"><Alert tone="error">{error}</Alert></div>}
        {warnings && (
          <div className="sm:col-span-2">
            <Alert tone="warning" title="Check before saving">
              <ul className="list-disc space-y-1 pl-5">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
            </Alert>
          </div>
        )}
        <TextField className="sm:col-span-2" label="Name" required maxLength={200} value={form.name} onChange={(event) => set("name", event.target.value)} data-autofocus />
        {kind === "ALLERGY" && (
          <Labelled label="Severity">
            <select className={fieldControlClass} value={form.severity} onChange={(event) => set("severity", event.target.value)}>
              <option value="">Not recorded</option>
              <option value="MILD">Mild</option>
              <option value="MODERATE">Moderate</option>
              <option value="SEVERE">Severe</option>
            </select>
          </Labelled>
        )}
        {FIELDS[kind].map((field) => (
          <TextField key={field.key} label={field.label} maxLength={field.max} value={form[field.key]} onChange={(event) => set(field.key, event.target.value)} />
        ))}
        <TextField label={kind === "IMMUNIZATION" ? "Date given" : "Start date"} required={kind === "IMMUNIZATION"} type="date" value={form.startDate} onChange={(event) => set("startDate", event.target.value)} />
        {kind !== "IMMUNIZATION" && <TextField label="End date" type="date" value={form.endDate} onChange={(event) => set("endDate", event.target.value)} />}
        <Labelled label="Status">
          <select className={fieldControlClass} value={form.status} onChange={(event) => set("status", event.target.value)}>
            {STATUS_CHOICES[kind].filter((status) => item || status !== "ENTERED_IN_ERROR").map((status) => <option key={status} value={status}>{STATUS[status].label}</option>)}
          </select>
        </Labelled>
        <Labelled label="Notes" className="sm:col-span-2">
          <textarea className={fieldControlClass} rows={2} maxLength={1000} value={form.notes} onChange={(event) => set("notes", event.target.value)} />
        </Labelled>
        {(kind === "ALLERGY" || kind === "MEDICATION") && (
          <p className="text-xs text-ink-muted sm:col-span-2">
            MedSync checks for matching names and a few related drug groups only. It doesn&apos;t check drug interactions, so use your usual drug reference too.
          </p>
        )}
      </div>
    </Dialog>
  );
}

export function Labelled({ label, className = "", children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={`block text-sm font-semibold text-ink ${className}`}>
      <span className="mb-1.5 block">{label}</span>
      {children}
    </label>
  );
}
