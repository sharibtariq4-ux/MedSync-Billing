"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Download } from "lucide-react";
import HealthItems from "../../../../components/clinical/HealthItems";
import LabOrders from "../../../../components/clinical/LabOrders";
import Alert from "../../../../components/ui/Alert";
import Button from "../../../../components/ui/Button";
import Spinner from "../../../../components/ui/Spinner";
import { useAuth } from "../../../../lib/auth/AuthProvider";
import { downloadHealthRecord, listHealthItems, listLabs, type HealthItem, type LabOrder } from "../../../../lib/health-client";
import { PageHeader } from "../../../components/WorkspacePage";

export default function HealthRecordPage() {
  return (
    <Suspense fallback={<Loading />}>
      <HealthRecord />
    </Suspense>
  );
}

const Loading = () => <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading health record" /></div>;

/** Clinicians: allergies, medications, problems, immunizations and labs. */
function HealthRecord() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const [items, setItems] = useState<HealthItem[] | null>(null);
  const [labs, setLabs] = useState<LabOrder[]>([]);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const canEdit = can("clinical.write");

  useEffect(() => {
    let cancelled = false;
    Promise.all([listHealthItems(id), listLabs(id)])
      .then(([itemList, labList]) => {
        if (cancelled) return;
        setItems(itemList);
        setLabs(labList);
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The health record could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);

  const reloadLabs = useCallback(async () => setLabs(await listLabs(id)), [id]);

  async function download() {
    setDownloading(true);
    setError("");
    try {
      await downloadHealthRecord(id);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "The record couldn't be downloaded.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <>
      <Link href={`/dashboard/patients/${id}`} className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">← Patient record</Link>
      <PageHeader
        eyebrow="Clinical"
        title="Health record"
        description="Allergies, medications, problems, immunizations and labs. The download uses FHIR, a standard format for moving records between systems, and is recorded in the audit log."
        actions={<Button variant="secondary" icon={<Download className="size-4" aria-hidden="true" />} loading={downloading} onClick={() => void download()}>Download record</Button>}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!items ? !error && <Loading /> : (
        <div className="space-y-6">
          <HealthItems
            items={items}
            {...(canEdit ? {
              patientId: id,
              onSaved: (saved: HealthItem) => setItems((current) => (current?.some((item) => item.id === saved.id) ? current.map((item) => (item.id === saved.id ? saved : item)) : [saved, ...(current ?? [])])),
            } : {})}
          />
          <LabOrders labs={labs} {...(canEdit ? { patientId: id, onChanged: reloadLabs } : {})} />
        </div>
      )}
    </>
  );
}
