// Shared by several portals › Patients › Detail › Photos · route /dashboard/patients/[id]/photos
// Page: Progress photos over time, with a side-by-side comparison of any two.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Camera, Trash2 } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDate } from "@/app/lib/labels";
import {
  deletePatientDocument,
  downloadPatientDocument,
  listPatientDocuments,
  uploadPatientDocument,
  type PatientDocument,
} from "@/app/lib/records-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const CATEGORY = "PROGRESS_PHOTO";
/** Formats browsers can show inline; HEIC and TIFF are offered as downloads. */
const VIEWABLE = ["image/jpeg", "image/png", "image/webp"];

/** Progress photos over time, with a side-by-side comparison of any two. */
export default function ProgressPhotosPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const [photos, setPhotos] = useState<PatientDocument[] | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [area, setArea] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listPatientDocuments(id)
      .then((result) => !cancelled && setPhotos(result.documents.filter((document) => document.category === CATEGORY)))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Photos could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id, reload]);

  // Load each viewable image once; release the object URLs when leaving.
  useEffect(() => {
    if (!photos) return;
    let cancelled = false;
    const created: string[] = [];
    (async () => {
      for (const photo of photos) {
        if (!VIEWABLE.includes(photo.mimeType)) continue;
        try {
          const { blob } = await downloadPatientDocument(photo.id);
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          created.push(url);
          setUrls((current) => ({ ...current, [photo.id]: url }));
        } catch {
          // Leave the placeholder; the download link still works.
        }
      }
    })();
    return () => {
      cancelled = true;
      for (const url of created) URL.revokeObjectURL(url);
    };
  }, [photos]);

  const areas = useMemo(() => [...new Set((photos ?? []).map((photo) => photo.description?.trim()).filter((value): value is string => Boolean(value)))].sort(), [photos]);
  const shown = useMemo(
    () => (photos ?? []).filter((photo) => !area || photo.description?.trim() === area).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [photos, area],
  );
  const comparing = selected.map((photoId) => photos?.find((photo) => photo.id === photoId)).filter((photo): photo is PatientDocument => Boolean(photo));
  const compared = [...comparing].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const daysApart = compared.length === 2 ? Math.round((Date.parse(compared[1].createdAt) - Date.parse(compared[0].createdAt)) / 86_400_000) : 0;

  function toggle(photoId: string) {
    setSelected((current) => (current.includes(photoId) ? current.filter((value) => value !== photoId) : [...current.slice(-1), photoId]));
  }

  async function download(photo: PatientDocument) {
    try {
      const { blob } = await downloadPatientDocument(photo.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = photo.fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "The photo could not be downloaded.");
    }
  }

  return (
    <>
      <Link href={`/dashboard/patients/${id}`} className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">← Patient record</Link>
      <PageHeader
        eyebrow="Clinical"
        title="Progress photos"
        description="Before-and-after photos kept on the patient's clinical record. Tick two photos to compare them side by side."
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}

      {can("clinical.write") && <UploadCard patientId={id} areas={areas} onUploaded={() => setReload((value) => value + 1)} />}

      {compared.length === 2 && (
        <Card
          title="Comparison"
          description={`${daysApart} day${daysApart === 1 ? "" : "s"} apart`}
          actions={<Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear</Button>}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {compared.map((photo, index) => (
              <figure key={photo.id}>
                <PhotoImage photo={photo} url={urls[photo.id]} large />
                <figcaption className="mt-1.5 text-sm text-ink">
                  <span className="font-semibold">{index === 0 ? "Before" : "After"}</span> · {formatDate(photo.createdAt)}
                  {photo.description ? <span className="text-ink-muted"> · {photo.description}</span> : null}
                </figcaption>
              </figure>
            ))}
          </div>
        </Card>
      )}

      <div className="mt-6">
        <Card
          title="Timeline"
          actions={
            areas.length > 0 ? (
              <select aria-label="Body area" className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink" value={area} onChange={(event) => setArea(event.target.value)}>
                <option value="">All areas</option>
                {areas.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            ) : undefined
          }
        >
          {!photos ? (
            <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading photos" /></div>
          ) : !shown.length ? (
            <p className="text-sm text-ink-muted">No progress photos yet.</p>
          ) : (
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {shown.map((photo) => (
                <li key={photo.id} className={`rounded-xl border p-2 ${selected.includes(photo.id) ? "border-brand-blue ring-2 ring-brand-blue/30" : "border-line"}`}>
                  <button type="button" className="block w-full" onClick={() => toggle(photo.id)} aria-pressed={selected.includes(photo.id)} aria-label={`Select photo from ${formatDate(photo.createdAt)} to compare`}>
                    <PhotoImage photo={photo} url={urls[photo.id]} />
                  </button>
                  <div className="mt-2 flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">{formatDate(photo.createdAt)}</p>
                      {photo.description && <p className="truncate text-ink-muted">{photo.description}</p>}
                      <button type="button" className="font-semibold text-brand-blue hover:text-teal" onClick={() => void download(photo)}>Download</button>
                    </div>
                    {can("clinical.write") && (
                      <button
                        type="button"
                        aria-label="Delete photo"
                        className="rounded-lg p-1 text-ink-muted hover:bg-surface-muted hover:text-red-600"
                        onClick={async () => {
                          if (!window.confirm("Delete this photo from the record?")) return;
                          try {
                            await deletePatientDocument(photo.id);
                            setSelected((current) => current.filter((value) => value !== photo.id));
                            setReload((value) => value + 1);
                          } catch (deleteError) {
                            setError(deleteError instanceof Error ? deleteError.message : "The photo could not be deleted.");
                          }
                        }}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

function PhotoImage({ photo, url, large = false }: { photo: PatientDocument; url?: string; large?: boolean }) {
  const box = large ? "aspect-[4/3]" : "aspect-square";
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element -- private blob URL, not optimisable
    return <img src={url} alt={photo.description || `Progress photo from ${formatDate(photo.createdAt)}`} className={`${box} w-full rounded-lg bg-surface-muted object-contain`} />;
  }
  return (
    <div className={`${box} flex w-full flex-col items-center justify-center rounded-lg bg-surface-muted text-xs text-ink-muted`}>
      <Camera className="mb-1 size-5" aria-hidden="true" />
      {VIEWABLE.includes(photo.mimeType) ? "Loading…" : "Preview not available"}
    </div>
  );
}

function UploadCard({ patientId, areas, onUploaded }: { patientId: string; areas: string[]; onUploaded: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [description, setDescription] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [inputKey, setInputKey] = useState(0);

  async function upload() {
    if (!file) return setError("Choose or take a photo.");
    setBusy(true);
    setError("");
    try {
      await uploadPatientDocument(patientId, file, CATEGORY, description.trim(), shared);
      setFile(null);
      setInputKey((value) => value + 1);
      onUploaded();
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "The photo could not be uploaded.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Add a photo" description="Use the same body area name each time so photos line up in the timeline. On a tablet or phone you can take the photo directly.">
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end">
        <div>
          <label htmlFor="photo-file" className="mb-1.5 block text-sm font-semibold text-ink">Photo</label>
          <input key={inputKey} id="photo-file" type="file" accept="image/*" capture="environment" className={fieldControlClass} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        </div>
        <div>
          <TextField label="Body area" maxLength={200} list="photo-areas" placeholder="Right knee, front" value={description} onChange={(event) => setDescription(event.target.value)} />
          <datalist id="photo-areas">{areas.map((value) => <option key={value} value={value} />)}</datalist>
        </div>
        <Button loading={busy} onClick={() => void upload()}>Upload</Button>
      </div>
      <div className="mt-3">
        <Toggle checked={shared} onChange={setShared} label="Share with the patient" description="They'll see it in their portal documents." />
      </div>
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
    </Card>
  );
}
