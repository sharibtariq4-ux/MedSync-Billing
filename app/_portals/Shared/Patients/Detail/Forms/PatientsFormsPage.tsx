// Shared by several portals › Patients › Detail › Forms · route /dashboard/patients/[id]/forms
// Page: The "Forms" page. Intake, consent and questionnaires.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Send } from "lucide-react";
import { FormAnswersView, FormRenderer } from "@/app/components/forms/FormRenderer";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDate } from "@/app/lib/labels";
import {
  cancelFormSubmission,
  completeFormAtDesk,
  listFormTemplates,
  listPatientForms,
  sendForm,
  type FormSubmission,
  type FormTemplate,
} from "@/app/lib/records-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const STATUS = { SENT: { label: "Waiting for patient", tone: "warning" }, COMPLETED: { label: "Completed", tone: "success" }, CANCELLED: { label: "Cancelled", tone: "neutral" } } as const;

export default function PatientFormsPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>}>
      <PatientForms />
    </Suspense>
  );
}

/** A patient's forms: send one, read answers, or complete it with them at the desk. */
function PatientForms() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const canWrite = can("patients.write") || can("clinical.write");
  const [forms, setForms] = useState<FormSubmission[] | null>(null);
  const [templates, setTemplates] = useState<FormTemplate[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [open, setOpen] = useState<FormSubmission | null>(null);
  const [desk, setDesk] = useState<FormSubmission | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listPatientForms(id), listFormTemplates()])
      .then(([submissions, templateList]) => {
        if (cancelled) return;
        setForms(submissions);
        const active = templateList.filter((template) => template.active);
        setTemplates(active);
        setTemplateId((current) => current || active[0]?.id || "");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Forms could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id, reload]);

  async function send() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await sendForm({ templateId, patientId: id, dueAt: dueAt || undefined });
      setNotice("Sent. The patient sees it in their portal; you can also complete it with them here.");
      setReload((value) => value + 1);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "The form could not be sent.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Link href={`/dashboard/patients/${id}`} className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">← Patient record</Link>
      <PageHeader eyebrow="Patient record" title="Forms" description="Intake, consent and questionnaires. Answers to chart questions (allergies, medications, history, contacts) update the record when the form is completed." />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {notice && <div className="mb-6"><Alert tone="success">{notice}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          {!forms ? (
            <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div>
          ) : !forms.length ? (
            <p className="text-sm text-ink-muted">No forms yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {forms.map((form) => (
                <li key={form.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <button type="button" className="text-left" onClick={() => setOpen(form)}>
                    <span className="block font-semibold text-ink hover:text-brand-blue">{form.templateSnapshot.name}</span>
                    <span className="text-xs text-ink-muted">
                      Sent {formatDate(form.sentAt)}{form.dueAt ? ` · due ${formatDate(form.dueAt)}` : ""}{form.completedAt ? ` · completed ${formatDate(form.completedAt)}` : ""}
                      {form.signatureName ? ` · signed by ${form.signatureName}` : ""}
                    </span>
                  </button>
                  <div className="flex items-center gap-2">
                    <StatusBadge tone={STATUS[form.status].tone}>{STATUS[form.status].label}</StatusBadge>
                    {form.status === "SENT" && canWrite && (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => setDesk(form)}>Fill in now</Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            try {
                              await cancelFormSubmission(form.id);
                              setReload((value) => value + 1);
                            } catch (cancelError) {
                              setError(cancelError instanceof Error ? cancelError.message : "It couldn't be cancelled.");
                            }
                          }}
                        >
                          Cancel
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {canWrite && (
          <Card title="Send a form">
            {!templates.length ? (
              <p className="text-sm text-ink-muted">
                No forms are set up yet. <Link href="/dashboard/forms" className="font-semibold text-brand-blue">Create one</Link>.
              </p>
            ) : (
              <div className="space-y-3 text-sm">
                <label className="block">
                  <span className="mb-1 block font-semibold text-ink">Form</span>
                  <select className={fieldControlClass} value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
                    {templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
                  </select>
                </label>
                <TextField label="Due by (optional)" type="date" value={dueAt} onChange={(event) => setDueAt(event.target.value)} />
                <Button fullWidth onClick={send} loading={busy} loadingLabel="Sending…" disabled={!templateId} icon={<Send className="size-4" aria-hidden="true" />}>Send to patient</Button>
              </div>
            )}
          </Card>
        )}
      </div>

      {open && (
        <Dialog open size="lg" title={open.templateSnapshot.name} description={`${STATUS[open.status].label} · sent ${formatDate(open.sentAt)}`} onClose={() => setOpen(null)}>
          {open.status === "COMPLETED" ? (
            <FormAnswersView fields={open.templateSnapshot.fields} answers={open.answers} signatureName={open.signatureName} signedAt={open.signedAt} />
          ) : (
            <p className="text-sm text-ink-muted">Not completed yet.</p>
          )}
        </Dialog>
      )}
      {desk && (
        <Dialog open size="lg" title={`${desk.templateSnapshot.name} — with the patient`} description="Hand the device to the patient, or read the questions with them. They type their own name to sign." onClose={() => setDesk(null)}>
          <FormRenderer
            fields={desk.templateSnapshot.fields}
            submitLabel="Save completed form"
            onSubmit={async (answers, signatureName) => {
              await completeFormAtDesk(desk.id, answers, signatureName);
              setDesk(null);
              setNotice("Form completed and saved to the record.");
              setReload((value) => value + 1);
            }}
          />
        </Dialog>
      )}
    </>
  );
}
