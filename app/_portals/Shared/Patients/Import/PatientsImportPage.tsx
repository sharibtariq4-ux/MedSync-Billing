// Shared by several portals › Patients › Import · route /dashboard/patients/import
// Page: Bring patients over from another system: upload its CSV export, check the preview, then import.
"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { FileUp } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { downloadCsv } from "@/app/lib/csv";
import { readXlsx, rowsToCsv } from "@/app/lib/xlsx";
import { importPatients, type ImportPreview } from "@/app/lib/practice-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/**
 * Bring patients over from another system: upload its CSV export, check the preview,
 * then import. Existing patients (same name and date of birth) are skipped.
 */
export default function ImportPatientsPage() {
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "check" | "import">("");
  const input = useRef<HTMLInputElement>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return setError("The file is larger than 10 MB. Split it into smaller files.");
    let text: string;
    try {
      // Excel files are turned into the same CSV the importer already checks.
      text = /\.xlsx$/i.test(file.name) ? rowsToCsv(await readXlsx(file)) : await file.text();
    } catch (readError) {
      if (input.current) input.current.value = "";
      return setError(readError instanceof Error ? readError.message : "The file couldn't be read.");
    }
    setCsv(text);
    setFileName(file.name);
    setPreview(null);
    setError("");
    await run(text, true);
    if (input.current) input.current.value = "";
  }

  async function run(text: string, dryRun: boolean) {
    setBusy(dryRun ? "check" : "import");
    setError("");
    try {
      setPreview(await importPatients(text, dryRun));
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "The file couldn't be read.");
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <Link href="/dashboard/patients" className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">← Patients</Link>
      <PageHeader
        eyebrow="Patients"
        title="Import patients"
        description="Upload a CSV or Excel (.xlsx) file exported from your previous system. You'll see what will be imported before anything is saved."
        actions={
          <Button
            variant="secondary"
            onClick={() => downloadCsv("patient-import-template.csv", [
              ["firstName", "lastName", "dateOfBirth", "sex", "phone", "email", "address", "city", "state", "zip", "insurance", "memberId", "groupNumber"],
              ["Jane", "Example", "1980-03-14", "Female", "555-010-0100", "jane@example.com", "1 Main St", "Springfield", "IL", "62701", "Demo Health Plan", "M123456", "G100"],
            ])}
          >
            Download a template
          </Button>
        }
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      <Card>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <input ref={input} type="file" accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" aria-label="Choose a CSV or Excel file" onChange={(event) => onFile(event.target.files?.[0])} />
          <Button onClick={() => input.current?.click()} loading={busy === "check"} loadingLabel="Checking…" icon={<FileUp className="size-4" aria-hidden="true" />}>Choose CSV or Excel file</Button>
          {fileName && <span className="text-ink-muted">{fileName}</span>}
        </div>
        <p className="mt-3 text-xs text-ink-muted">
          Recognised columns: first and last name (required), date of birth (YYYY-MM-DD or MM/DD/YYYY), sex, phone, email, address, city, state, zip, insurance, member ID and group number. Other columns are ignored.
        </p>
      </Card>

      {preview && (
        <Card
          className="mt-6"
          title={preview.imported ? `Imported ${preview.imported} patient${preview.imported === 1 ? "" : "s"}` : `${preview.ready} of ${preview.total} ready to import`}
          description={`${preview.duplicates} already in MedSync or repeated · ${preview.withProblems} with problems · columns found: ${preview.columns.join(", ")}`}
          actions={
            !preview.imported && preview.ready > 0 ? (
              <Button onClick={() => run(csv, false)} loading={busy === "import"} loadingLabel="Importing…">Import {preview.ready} patient{preview.ready === 1 ? "" : "s"}</Button>
            ) : undefined
          }
        >
          {preview.imported > 0 && <div className="mb-3"><Alert tone="success">Done. Rows with problems or duplicates were skipped; fix them in the file and import again.</Alert></div>}
          <div className="overflow-x-auto">
            <table className="w-full min-w-160 text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                  <th className="py-2 pr-3">Row</th>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Born</th>
                  <th className="py-2 pr-3">Insurance</th>
                  <th className="py-2">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {preview.rows.map((row) => (
                  <tr key={row.line}>
                    <td className="py-2 pr-3 text-ink-muted">{row.line}</td>
                    <td className="py-2 pr-3 text-ink">{row.firstName} {row.lastName}</td>
                    <td className="py-2 pr-3 text-ink">{row.dateOfBirth ?? "—"}</td>
                    <td className="py-2 pr-3 text-ink">{row.payerName ?? "—"}</td>
                    <td className="py-2">
                      {row.problems.length ? (
                        <span className="text-xs text-red-700 dark:text-red-300">{row.problems.join(" ")}</span>
                      ) : row.duplicate ? (
                        <StatusBadge tone="neutral">Already exists — skipped</StatusBadge>
                      ) : (
                        <StatusBadge tone="success">{preview.imported ? "Imported" : "Ready"}</StatusBadge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.total > preview.rows.length && <p className="mt-2 text-xs text-ink-muted">Showing the first {preview.rows.length} of {preview.total} rows.</p>}
        </Card>
      )}
    </>
  );
}
