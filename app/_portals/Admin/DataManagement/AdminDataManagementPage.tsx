// Admin portal › Data Management · route /dashboard/admin/data
// Page: Organization data exports, duplicate patient review and retention.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { downloadExport, listDuplicatePatients, type DuplicateGroup, type ExportDataset } from "@/app/lib/api-client";
import { formatDate } from "@/app/lib/labels";
import AdminSectionPage from "@/app/_portals/Admin/components/AdminSectionPage";
import MergeDialog from "@/app/_portals/Admin/DataManagement/MergeDialog";

const EXPORTS: Array<{ key: ExportDataset; title: string; description: string }> = [
  { key: "patients", title: "Patients", description: "Demographics, contact details and primary insurance. No clinical history." },
  { key: "appointments", title: "Appointments", description: "Every visit with status, provider and reason." },
  { key: "claims", title: "Claims", description: "Claim numbers, statuses, payers, amounts and submission details." },
  { key: "payments", title: "Payments", description: "Payer and patient payments with posting and reconciliation status." },
  { key: "audit", title: "Audit log", description: "Who did what and when, for compliance review." },
];

/** Organization data exports, duplicate patient review and retention. */
export default function DataManagementPage() {
  const [downloading, setDownloading] = useState<ExportDataset | null>(null);
  const [exportError, setExportError] = useState("");
  const [groups, setGroups] = useState<DuplicateGroup[] | null>(null);
  const [error, setError] = useState("");
  const [merging, setMerging] = useState<{ first: string; second: string } | null>(null);
  const [merged, setMerged] = useState<number | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listDuplicatePatients()
      .then((result) => !cancelled && setGroups(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Duplicate review could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function download(dataset: ExportDataset) {
    setDownloading(dataset);
    setExportError("");
    try {
      const { blob, filename } = await downloadExport(dataset);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      setExportError(downloadError instanceof Error ? downloadError.message : "The export failed.");
    } finally {
      setDownloading(null);
    }
  }

  return (
    <AdminSectionPage title="Data Management" description="Export your organization's records, review possible duplicate patients, and see how data is retained.">
      <div className="space-y-6">
        <Card title="Exports" description="CSV files open in any spreadsheet. They contain patient information: store and share them securely. Every export is recorded in the audit log.">
          {exportError && <div className="mb-4"><Alert tone="error">{exportError}</Alert></div>}
          <ul className="divide-y divide-line">
            {EXPORTS.map((item) => (
              <li key={item.key} className="flex items-center justify-between gap-4 py-3">
                <div className="text-sm">
                  <p className="font-semibold text-ink">{item.title}</p>
                  <p className="text-xs text-ink-muted">{item.description}</p>
                </div>
                <Button size="sm" variant="secondary" icon={<Download className="size-4" />} loading={downloading === item.key} disabled={downloading !== null} onClick={() => void download(item.key)}>
                  Export CSV
                </Button>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Possible duplicate patients" description="Charts that share a name and date of birth, an email or a phone number. Compare them before merging: family members can share an email or phone number.">
          {merged !== null && <div className="mb-4"><Alert tone="success">Charts merged. {merged} record{merged === 1 ? "" : "s"} moved.</Alert></div>}
          {error && <Alert tone="error">{error}</Alert>}
          {!groups ? (
            <Spinner size="sm" label="Checking for duplicates" />
          ) : !groups.length ? (
            <p className="text-sm text-ink-muted">No likely duplicates found.</p>
          ) : (
            <ul className="space-y-4">
              {groups.map((group, index) => (
                <li key={`${group.reason}-${index}`} className="rounded-xl border border-line p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{group.reason}</p>
                  <ul className="mt-2 space-y-1.5">
                    {group.patients.map((patient) => (
                      <li key={patient.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <Link href={`/dashboard/patients/${patient.id}`} className="font-semibold text-ink hover:text-brand-blue">{patient.firstName} {patient.lastName}</Link>
                        <span className="flex items-center gap-2 text-xs text-ink-muted">
                          {patient.dateOfBirth ? `DOB ${formatDate(patient.dateOfBirth, { utc: true })} · ` : ""}created {formatDate(patient.createdAt)}
                          {patient.hasPortal && <StatusBadge tone="info">Portal</StatusBadge>}
                        </span>
                        {patient.id !== group.patients[0].id && (
                          <Button size="sm" variant="secondary" onClick={() => setMerging({ first: group.patients[0].id, second: patient.id })}>
                            Compare with {group.patients[0].firstName}
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
          {merging && (
            <MergeDialog
              {...merging}
              onClose={() => setMerging(null)}
              onMerged={(moved) => {
                setMerging(null);
                setMerged(moved);
                setReload((value) => value + 1);
              }}
            />
          )}
        </Card>

        <Card title="Retention">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-muted">
            <li>MedSync never deletes clinical, billing or audit records automatically. Inactive and archived patients keep their history.</li>
            <li>Signed notes change only through amendments that keep the original text. Claims, payments and refunds are corrected by reversal or voiding, never by deletion.</li>
            <li>Backups and disaster recovery are handled by your hosting provider. Confirm their schedule and test restores; HIPAA requires a contingency plan.</li>
            <li>Medical record retention periods are set by state law (often 7–10 years for adults, longer for minors). Check your state&apos;s rules before purging anything.</li>
          </ul>
        </Card>
      </div>
    </AdminSectionPage>
  );
}
