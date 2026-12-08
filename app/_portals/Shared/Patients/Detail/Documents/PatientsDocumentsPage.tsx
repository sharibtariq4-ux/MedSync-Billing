// Shared by several portals › Patients › Detail › Documents · route /dashboard/patients/[id]/documents
// Page: The "Documents" page of a patient record. Upload, view and organize the patient's files.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Eye, EyeOff, FileText, Trash2, Upload } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { saveBlob } from "@/app/lib/billing-edi-client";
import { formatDate } from "@/app/lib/labels";
import {
  deletePatientDocument,
  downloadPatientDocument,
  listPatientDocuments,
  updatePatientDocument,
  uploadPatientDocument,
  type DocumentCategory,
  type PatientDocument,
} from "@/app/lib/records-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

export default function PatientDocumentsPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>}>
      <Documents />
    </Suspense>
  );
}

/** Files on a patient's record. Clinical documents are visible only to clinicians. */
function Documents() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const canWrite = can("patients.write") || can("clinical.write");
  const canClinical = can("clinical.write");
  const [documents, setDocuments] = useState<PatientDocument[] | null>(null);
  const [categories, setCategories] = useState<DocumentCategory[]>([]);
  const [seesClinical, setSeesClinical] = useState(false);
  const [category, setCategory] = useState("INSURANCE_CARD");
  const [description, setDescription] = useState("");
  const [share, setShare] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    listPatientDocuments(id)
      .then((result) => {
        if (cancelled) return;
        setDocuments(result.documents);
        setCategories(result.categories);
        setSeesClinical(result.canSeeClinical);
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Documents could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id, reload]);

  async function act(work: () => Promise<unknown>) {
    setError("");
    try {
      await work();
      setReload((value) => value + 1);
    } catch (actError) {
      setError(actError instanceof Error ? actError.message : "That didn't work.");
    }
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    await act(async () => {
      await uploadPatientDocument(id, file, category, description.trim(), share);
      setDescription("");
    });
    setBusy(false);
    if (input.current) input.current.value = "";
  }

  async function open(document: PatientDocument) {
    try {
      const file = await downloadPatientDocument(document.id);
      saveBlob(file.blob, document.fileName);
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : "The document could not be opened.");
    }
  }

  const uploadable = categories.filter((option) => !option.clinical || canClinical);

  return (
    <>
      <Link href={`/dashboard/patients/${id}`} className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">← Patient record</Link>
      <PageHeader
        eyebrow="Patient record"
        title="Documents"
        description={`Insurance cards, IDs, referrals, consents${seesClinical ? ", results and clinical documents" : ""}. Choose what the patient can see in their portal. Every view is recorded in the audit log.`}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          {!documents ? (
            <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div>
          ) : !documents.length ? (
            <p className="text-sm text-ink-muted">No documents on file.</p>
          ) : (
            <ul className="divide-y divide-line">
              {documents.map((document) => (
                <li key={document.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <button type="button" onClick={() => open(document)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <FileText className="size-5 shrink-0 text-teal" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-ink hover:text-brand-blue">{document.fileName}</span>
                      <span className="text-xs text-ink-muted">
                        {document.categoryLabel} · {formatDate(document.createdAt)} · {Math.ceil(document.sizeBytes / 1024)} KB
                        {document.uploadedByPatient ? " · from the patient" : ""}
                        {document.description ? ` · ${document.description}` : ""}
                      </span>
                    </span>
                  </button>
                  <div className="flex items-center gap-1">
                    {document.sharedWithPatient && <StatusBadge tone="info">Shared</StatusBadge>}
                    {canWrite && !document.uploadedByPatient && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={document.sharedWithPatient ? "Stop sharing with the patient" : "Share with the patient"}
                        title={document.sharedWithPatient ? "Stop sharing with the patient" : "Share with the patient"}
                        onClick={() => act(() => updatePatientDocument(document.id, { sharedWithPatient: !document.sharedWithPatient }))}
                      >
                        {document.sharedWithPatient ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
                      </Button>
                    )}
                    {canWrite && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete ${document.fileName}`}
                        onClick={() => window.confirm(`Delete ${document.fileName}? This can't be undone.`) && act(() => deletePatientDocument(document.id))}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {canWrite && (
          <Card title="Add a document">
            <div className="space-y-3 text-sm">
              <label className="block">
                <span className="mb-1 block font-semibold text-ink">Type</span>
                <select className={fieldControlClass} value={category} onChange={(event) => setCategory(event.target.value)}>
                  {uploadable.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-ink">Description (optional)</span>
                <input className={fieldControlClass} value={description} maxLength={300} onChange={(event) => setDescription(event.target.value)} />
              </label>
              <label className="flex items-center gap-2 text-ink">
                <input type="checkbox" checked={share} onChange={(event) => setShare(event.target.checked)} />
                Show it to the patient in their portal
              </label>
              <input ref={input} type="file" accept="application/pdf,image/*" className="sr-only" aria-label="Choose a file" onChange={(event) => upload(event.target.files?.[0])} />
              <Button fullWidth onClick={() => input.current?.click()} loading={busy} loadingLabel="Uploading…" icon={<Upload className="size-4" aria-hidden="true" />}>
                Choose a PDF or image
              </Button>
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
