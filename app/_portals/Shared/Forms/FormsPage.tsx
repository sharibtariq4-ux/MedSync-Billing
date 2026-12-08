// Shared by several portals › Forms · route /dashboard/forms
// Page: Intake, consent and questionnaire forms: build them, choose when they go out, track what's outstanding.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { FormRenderer } from "@/app/components/forms/FormRenderer";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDate, VISIT_TYPE_LABEL } from "@/app/lib/labels";
import {
  createFormTemplate,
  getFormsMeta,
  listFormTemplates,
  listOutstandingForms,
  updateFormTemplate,
  type FieldType,
  type FormField,
  type FormKind,
  type FormsMeta,
  type FormTemplate,
  type OutstandingForm,
} from "@/app/lib/records-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const TYPE_LABEL: Record<FieldType, string> = {
  heading: "Section heading",
  text: "Short answer",
  textarea: "Long answer",
  yesno: "Yes / no",
  choice: "One choice",
  multichoice: "Several choices",
  date: "Date",
  number: "Number",
  consent: "Agreement checkbox",
  signature: "Signature",
};
const KIND_LABEL: Record<FormKind, string> = { INTAKE: "Intake", CONSENT: "Consent", QUESTIONNAIRE: "Questionnaire" };

/** Intake, consent and questionnaire forms: build them, choose when they go out, track what's outstanding. */
export default function FormsPage() {
  const { can } = useAuth();
  const canWrite = can("patients.write") || can("clinical.write") || can("organization.manage");
  const [tab, setTab] = useState<"templates" | "outstanding">("templates");
  const [templates, setTemplates] = useState<FormTemplate[] | null>(null);
  const [meta, setMeta] = useState<FormsMeta | null>(null);
  const [outstanding, setOutstanding] = useState<OutstandingForm[] | null>(null);
  const [editing, setEditing] = useState<FormTemplate | "new" | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listFormTemplates(), getFormsMeta(), listOutstandingForms()])
      .then(([templateList, formsMeta, waiting]) => {
        if (cancelled) return;
        setTemplates(templateList);
        setMeta(formsMeta);
        setOutstanding(waiting);
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Forms could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function fromLibrary(key: string) {
    try {
      const created = await createFormTemplate({ fromLibrary: key });
      setEditing(created);
      setReload((value) => value + 1);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "The form could not be created.");
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Patients"
        title="Forms"
        description="Intake, consent and questionnaires patients fill in online before their visit, or with you at the desk. Signed forms are kept with the record."
        actions={canWrite ? <Button onClick={() => setEditing("new")} icon={<Plus className="size-4" aria-hidden="true" />}>New form</Button> : undefined}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      <div role="tablist" aria-label="Forms" className="mb-4 inline-flex rounded-xl border border-line bg-surface p-1">
        {([["templates", "Forms"], ["outstanding", `Waiting for patients (${outstanding?.length ?? "…"})`]] as const).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${tab === key ? "bg-navy text-white" : "text-ink-muted hover:text-ink"}`}>
            {label}
          </button>
        ))}
      </div>

      {!templates || !meta ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>
      ) : tab === "templates" ? (
        <div className="space-y-6">
          <Card>
            {!templates.length ? (
              <p className="text-sm text-ink-muted">No forms yet. Start from one of the ready-made forms below, or build your own.</p>
            ) : (
              <ul className="divide-y divide-line">
                {templates.map((template) => (
                  <li key={template.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEditing(template)}>
                      <span className="block font-semibold text-ink hover:text-brand-blue">{template.name}</span>
                      <span className="text-xs text-ink-muted">
                        {KIND_LABEL[template.kind]} · {template.fields.length} fields · sent {template.submissions} time{template.submissions === 1 ? "" : "s"}
                        {template.autoSend ? ` · sent automatically for ${template.visitTypes.length ? template.visitTypes.map((type) => VISIT_TYPE_LABEL[type as keyof typeof VISIT_TYPE_LABEL] ?? type).join(", ") : "every"} visit${template.visitTypes.length === 1 ? "" : "s"}` : ""}
                      </span>
                    </button>
                    <StatusBadge tone={template.active ? "success" : "neutral"}>{template.active ? "Active" : "Off"}</StatusBadge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {canWrite && (
            <Card title="Ready-made forms" description="Start from one of these and change anything you like.">
              <ul className="grid gap-3 md:grid-cols-3">
                {meta.library.map((item) => (
                  <li key={item.key} className="flex flex-col rounded-2xl border border-line p-4 text-sm">
                    <p className="font-semibold text-ink">{item.name}</p>
                    <p className="mt-1 flex-1 text-ink-muted">{item.description}</p>
                    <Button className="mt-3" size="sm" variant="secondary" onClick={() => fromLibrary(item.key)}>Use this form</Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      ) : (
        <Card title="Forms waiting for patients" description="Overdue forms first. Patients with a portal account see these online; others can complete them at check-in.">
          {!outstanding?.length ? (
            <p className="text-sm text-ink-muted">Nothing outstanding.</p>
          ) : (
            <ul className="divide-y divide-line">
              {outstanding.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div>
                    <Link href={`/dashboard/patients/${row.patient.id}/forms`} className="font-semibold text-ink hover:text-brand-blue">{row.patient.firstName} {row.patient.lastName}</Link>
                    <p className="text-xs text-ink-muted">{row.formName} · sent {formatDate(row.sentAt)}{row.dueAt ? ` · due ${formatDate(row.dueAt)}` : ""}{row.patient.hasPortal ? "" : " · no portal account"}</p>
                  </div>
                  {row.overdue ? <StatusBadge tone="danger">Overdue</StatusBadge> : <StatusBadge tone="warning">Waiting</StatusBadge>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {editing && meta && (
        <TemplateEditor
          template={editing === "new" ? null : editing}
          meta={meta}
          readOnly={!canWrite}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setReload((value) => value + 1);
          }}
        />
      )}
    </>
  );
}

function TemplateEditor({ template, meta, readOnly, onClose, onSaved }: { template: FormTemplate | null; meta: FormsMeta; readOnly: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(template?.name ?? "");
  const [description, setDescription] = useState(template?.description ?? "");
  const [kind, setKind] = useState<FormKind>(template?.kind ?? "INTAKE");
  const [active, setActive] = useState(template?.active ?? true);
  const [autoSend, setAutoSend] = useState(template?.autoSend ?? false);
  const [visitTypes, setVisitTypes] = useState<string[]>(template?.visitTypes ?? []);
  const [fields, setFields] = useState<FormField[]>(template?.fields ?? [{ id: "f1", type: "text", label: "", required: false }]);
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const update = (index: number, patch: Partial<FormField>) => setFields((current) => current.map((field, i) => (i === index ? { ...field, ...patch } : field)));
  const move = (index: number, by: number) =>
    setFields((current) => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      next.splice(index + by, 0, item);
      return next;
    });
  const nextId = () => {
    let n = fields.length + 1;
    while (fields.some((field) => field.id === `f${n}`)) n += 1;
    return `f${n}`;
  };

  async function save() {
    setSaving(true);
    setError("");
    const input = { name: name.trim(), description: description.trim() || null, kind, active, autoSend, visitTypes, fields };
    try {
      if (template) await updateFormTemplate(template.id, input);
      else await createFormTemplate({ ...input, description: input.description ?? undefined });
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The form could not be saved.");
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      size="lg"
      title={template ? `Edit: ${template.name}` : "New form"}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={() => setPreview((value) => !value)}>{preview ? "Back to editing" : "Preview"}</Button>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          {!readOnly && <Button onClick={save} loading={saving} loadingLabel="Saving…" disabled={!name.trim()}>Save form</Button>}
        </>
      }
    >
      {preview ? (
        <FormRenderer fields={fields.filter((field) => field.label.trim())} submitLabel="(Preview — not submitted)" onSubmit={async () => undefined} />
      ) : (
        <div className="space-y-5 text-sm">
          {error && <Alert tone="error">{error}</Alert>}
          {template && template.submissions > 0 && <Alert tone="info">Changes apply to forms sent from now on. Forms already sent keep the questions they had.</Alert>}
          <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
            <TextField label="Form name" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
            <label className="block">
              <span className="mb-1.5 block font-semibold text-ink">Kind</span>
              <select className={fieldControlClass} value={kind} onChange={(event) => setKind(event.target.value as FormKind)}>
                {meta.kinds.map((value) => <option key={value} value={value}>{KIND_LABEL[value]}</option>)}
              </select>
            </label>
          </div>
          <TextField label="Description (shown to the patient)" value={description} maxLength={500} onChange={(event) => setDescription(event.target.value)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Toggle label="Active" description="Inactive forms can't be sent." checked={active} onChange={setActive} />
            <Toggle label="Send automatically when a visit is booked" description="Not sent again if the patient completed it in the last year." checked={autoSend} onChange={setAutoSend} />
          </div>
          {autoSend && (
            <fieldset>
              <legend className="mb-1 font-semibold text-ink">For which visits? (none ticked = every visit)</legend>
              <div className="flex flex-wrap gap-2">
                {Object.entries(VISIT_TYPE_LABEL).map(([value, label]) => (
                  <label key={value} className="flex items-center gap-2 rounded-xl border border-line px-3 py-1.5">
                    <input type="checkbox" checked={visitTypes.includes(value)} onChange={(event) => setVisitTypes((current) => (event.target.checked ? [...current, value] : current.filter((item) => item !== value)))} />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <div>
            <p className="mb-2 font-semibold text-ink">Questions</p>
            <ol className="space-y-3">
              {fields.map((field, index) => (
                <li key={`${field.id}-${index}`} className="rounded-2xl border border-line p-3">
                  <div className="grid gap-2 sm:grid-cols-[170px_1fr_auto]">
                    <select className={fieldControlClass} aria-label="Question type" value={field.type} onChange={(event) => update(index, { type: event.target.value as FieldType, options: ["choice", "multichoice"].includes(event.target.value) ? field.options ?? ["Option 1", "Option 2"] : undefined })}>
                      {meta.fieldTypes.map((type) => <option key={type} value={type}>{TYPE_LABEL[type]}</option>)}
                    </select>
                    <input className={fieldControlClass} aria-label="Question" placeholder={field.type === "heading" ? "Section title" : field.type === "consent" ? "Statement the patient agrees to" : "Question"} value={field.label} maxLength={500} onChange={(event) => update(index, { label: event.target.value })} />
                    <div className="flex items-center gap-1">
                      <Button size="sm" variant="ghost" aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp className="size-4" aria-hidden="true" /></Button>
                      <Button size="sm" variant="ghost" aria-label="Move down" disabled={index === fields.length - 1} onClick={() => move(index, 1)}><ArrowDown className="size-4" aria-hidden="true" /></Button>
                      <Button size="sm" variant="ghost" aria-label="Remove question" onClick={() => setFields((current) => current.filter((_, i) => i !== index))}><Trash2 className="size-4" aria-hidden="true" /></Button>
                    </div>
                  </div>
                  {field.type !== "heading" && (
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-2 text-ink">
                        <input type="checkbox" checked={Boolean(field.required)} onChange={(event) => update(index, { required: event.target.checked })} />
                        Required
                      </label>
                      {(field.type === "text" || field.type === "textarea") && (
                        <label className="flex items-center gap-2 text-ink-muted">
                          Save answer to chart:
                          <select className="rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink" value={field.mapsTo ?? ""} onChange={(event) => update(index, { mapsTo: event.target.value || undefined })}>
                            <option value="">No</option>
                            {meta.chartFields.map((chart) => <option key={chart.key} value={chart.key}>{chart.label}</option>)}
                          </select>
                        </label>
                      )}
                      <input className="min-w-40 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink" placeholder="Help text (optional)" value={field.help ?? ""} maxLength={300} onChange={(event) => update(index, { help: event.target.value || undefined })} />
                    </div>
                  )}
                  {(field.type === "choice" || field.type === "multichoice") && (
                    <label className="mt-2 block">
                      <span className="mb-1 block text-xs font-semibold text-ink">Options, one per line (at least two)</span>
                      <textarea
                        className={`${fieldControlClass} resize-y`}
                        rows={3}
                        value={(field.options ?? []).join("\n")}
                        onChange={(event) => update(index, { options: event.target.value.split("\n") })}
                      />
                    </label>
                  )}
                </li>
              ))}
            </ol>
            <Button className="mt-3" size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setFields((current) => [...current, { id: nextId(), type: "text", label: "", required: false }])}>
              Add question
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
