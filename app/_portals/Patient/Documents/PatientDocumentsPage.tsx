// Patient portal › Documents · route /dashboard/patient/documents
// Page: Documents the practice shared, and the patient's own uploads (insurance card, ID, referral).
"use client";

import { useEffect, useRef, useState } from "react";
import { FileText, Upload } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { saveBlob } from "@/app/lib/billing-edi-client";
import { formatDate } from "@/app/lib/labels";
import { downloadMyDocument, listMyDocuments, uploadMyDocument, type DocumentCategory, type PatientDocument } from "@/app/lib/records-client";
import { listMyLetters } from "@/app/lib/letters-vitals-client";
import Link from "next/link";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/** Documents the practice shared, and the patient's own uploads (insurance card, ID, referral). */
export default function MyDocumentsPage() {
  const [documents, setDocuments] = useState<PatientDocument[] | null>(null);
  const [categories, setCategories] = useState<DocumentCategory[]>([]);
  const [category, setCategory] = useState("INSURANCE_CARD");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    listMyDocuments()
      .then((result) => {
        if (cancelled) return;
        setDocuments(result.documents);
        setCategories(result.uploadCategories);
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Your documents could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await uploadMyDocument(file, category, description.trim());
      setDescription("");
      setNotice("Uploaded. The practice can see it now.");
      setReload((value) => value + 1);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "The file could not be uploaded.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function open(document: PatientDocument) {
    try {
      const file = await downloadMyDocument(document.id);
      saveBlob(file.blob, document.fileName);
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : "The document could not be opened.");
    }
  }

  return (
    <>
      <PageHeader eyebrow="My care" title="Documents" description="Upload your insurance card, ID or a referral, and see documents the practice has shared with you." />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {notice && <div className="mb-6"><Alert tone="success">{notice}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
        <MyLettersCard />
        <Card title="Your documents">
          {!documents ? (
            <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div>
          ) : !documents.length ? (
            <p className="text-sm text-ink-muted">No documents yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {documents.map((document) => (
                <li key={document.id}>
                  <button type="button" onClick={() => open(document)} className="flex w-full items-center gap-3 py-3 text-left text-sm">
                    <FileText className="size-5 shrink-0 text-teal" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-ink hover:text-brand-blue">{document.fileName}</span>
                      <span className="text-xs text-ink-muted">
                        {document.categoryLabel} · {formatDate(document.createdAt)} · {document.uploadedByPatient ? "uploaded by you" : "from the practice"}
                        {document.description ? ` · ${document.description}` : ""}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        </div>
        <Card title="Upload a document">
          <div className="space-y-3 text-sm">
            <label className="block">
              <span className="mb-1 block font-semibold text-ink">What is it?</span>
              <select className={fieldControlClass} value={category} onChange={(event) => setCategory(event.target.value)}>
                {categories.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-ink">Note (optional)</span>
              <input className={fieldControlClass} value={description} maxLength={300} onChange={(event) => setDescription(event.target.value)} placeholder="e.g. front and back" />
            </label>
            <input ref={input} type="file" accept="application/pdf,image/*" capture="environment" className="sr-only" aria-label="Choose a file" onChange={(event) => upload(event.target.files?.[0])} />
            <Button fullWidth onClick={() => input.current?.click()} loading={busy} loadingLabel="Uploading…" icon={<Upload className="size-4" aria-hidden="true" />}>
              Choose a photo or PDF
            </Button>
            <p className="text-xs text-ink-muted">PDF or photo, up to 15 MB. On a phone you can take a picture of the card.</p>
          </div>
        </Card>
      </div>
    </>
  );
}

/** Letters the care team shared (work notes, referrals...), each printable. */
function MyLettersCard() {
  const [letters, setLetters] = useState<Array<{ id: string; title: string; createdAt: string; author: string }> | null>(null);
  useEffect(() => {
    let cancelled = false;
    listMyLetters()
      .then((result) => !cancelled && setLetters(result.letters))
      .catch(() => !cancelled && setLetters([]));
    return () => {
      cancelled = true;
    };
  }, []);
  if (!letters?.length) return null;
  return (
    <Card title="Letters from your care team">
      <ul className="divide-y divide-line">
        {letters.map((letter) => (
          <li key={letter.id} className="py-3 text-sm">
            <Link href={`/dashboard/patient/letters/${letter.id}`} className="font-semibold text-brand-blue hover:text-teal">{letter.title}</Link>
            <p className="text-xs text-ink-muted">{formatDate(letter.createdAt)} · {letter.author}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
