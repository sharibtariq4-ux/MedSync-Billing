// Doctor portal › Note Templates · route /dashboard/note-templates
// Page: Reusable SOAP text, inserted into a visit note with "Insert template".
"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import { listNoteTemplates, saveNoteTemplate, type NoteTemplate } from "@/app/lib/practice-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

type Library = Awaited<ReturnType<typeof listNoteTemplates>>["library"];
const SECTIONS = [
  { key: "chiefComplaint", label: "Chief complaint", rows: 1 },
  { key: "clinicalNote", label: "History & examination", rows: 8 },
  { key: "assessment", label: "Assessment", rows: 4 },
  { key: "plan", label: "Plan", rows: 5 },
] as const;

/** Reusable SOAP text, inserted into a visit note with "Insert template". */
export default function NoteTemplatesPage() {
  const [templates, setTemplates] = useState<NoteTemplate[] | null>(null);
  const [library, setLibrary] = useState<Library>([]);
  const [editing, setEditing] = useState<NoteTemplate | "new" | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listNoteTemplates()
      .then((result) => {
        if (cancelled) return;
        setTemplates(result.templates);
        setLibrary(result.library);
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Templates could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function fromLibrary(key: string) {
    try {
      setEditing(await saveNoteTemplate(null, { fromLibrary: key }));
      setReload((value) => value + 1);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "The template could not be created.");
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Clinical"
        title="Note templates"
        description="Reusable text for visit notes. In a draft note, choose “Insert template” to fill it in."
        actions={<Button onClick={() => setEditing("new")} icon={<Plus className="size-4" aria-hidden="true" />}>New template</Button>}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!templates ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>
      ) : (
        <div className="space-y-6">
          <Card>
            {!templates.length ? (
              <p className="text-sm text-ink-muted">No templates yet. Start from a ready-made one below.</p>
            ) : (
              <ul className="divide-y divide-line">
                {templates.map((template) => (
                  <li key={template.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <button type="button" className="text-left" onClick={() => setEditing(template)}>
                      <span className="block font-semibold text-ink hover:text-brand-blue">{template.name}</span>
                      {template.specialty && <span className="text-xs text-ink-muted">{template.specialty}</span>}
                    </button>
                    <StatusBadge tone={template.active ? "success" : "neutral"}>{template.active ? "Active" : "Off"}</StatusBadge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Ready-made templates">
            <ul className="grid gap-3 md:grid-cols-3">
              {library.map((item) => (
                <li key={item.key} className="flex flex-col rounded-2xl border border-line p-4 text-sm">
                  <p className="font-semibold text-ink">{item.name}</p>
                  <p className="mt-1 line-clamp-3 flex-1 whitespace-pre-wrap text-xs text-ink-muted">{item.plan}</p>
                  <Button className="mt-3" size="sm" variant="secondary" onClick={() => fromLibrary(item.key)}>Use this template</Button>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
      {editing && (
        <TemplateDialog
          template={editing === "new" ? null : editing}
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

function TemplateDialog({ template, onClose, onSaved }: { template: NoteTemplate | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    name: template?.name ?? "",
    specialty: template?.specialty ?? "",
    chiefComplaint: template?.chiefComplaint ?? "",
    clinicalNote: template?.clinicalNote ?? "",
    assessment: template?.assessment ?? "",
    plan: template?.plan ?? "",
    active: template?.active ?? true,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setSaving(true);
    setError("");
    try {
      await saveNoteTemplate(template?.id ?? null, {
        ...form,
        specialty: form.specialty || null,
        chiefComplaint: form.chiefComplaint || null,
        clinicalNote: form.clinicalNote || null,
        assessment: form.assessment || null,
        plan: form.plan || null,
      });
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The template could not be saved.");
      setSaving(false);
    }
  }

  return (
    <Dialog open size="lg" title={template ? "Edit note template" : "New note template"} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving} disabled={!form.name.trim()}>Save template</Button></>}>
      <div className="space-y-4 text-sm">
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Name" value={form.name} maxLength={120} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          <TextField label="Specialty (optional)" value={form.specialty} maxLength={80} onChange={(event) => setForm({ ...form, specialty: event.target.value })} />
        </div>
        {SECTIONS.map((section) => (
          <label key={section.key} className="block">
            <span className="mb-1.5 block font-semibold text-ink">{section.label}</span>
            {section.rows === 1 ? (
              <input className={fieldControlClass} value={form[section.key]} maxLength={500} onChange={(event) => setForm({ ...form, [section.key]: event.target.value })} />
            ) : (
              <textarea className={`${fieldControlClass} resize-y font-mono text-xs`} rows={section.rows} value={form[section.key]} onChange={(event) => setForm({ ...form, [section.key]: event.target.value })} />
            )}
          </label>
        ))}
        <Toggle label="Active" checked={form.active} onChange={(checked) => setForm({ ...form, active: checked })} />
      </div>
    </Dialog>
  );
}
