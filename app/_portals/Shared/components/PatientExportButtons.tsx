// Shared by several portals › shared parts
// Part of this tab: Downloads the patient list as CSV or Excel.
"use client";

import { useState } from "react";
import { FileDown, FileSpreadsheet } from "lucide-react";
import { downloadCsv } from "@/app/lib/csv";
import { exportPatients } from "@/app/lib/frontdesk-client";
import { buildXlsx } from "@/app/lib/xlsx";

/**
 * Downloads the patient list as CSV or Excel. The server decides the columns by role: insurance for
 * staff, clinical fields only for doctors, never national ID numbers. The file is built in the browser.
 */
export default function PatientExportButtons() {
  const [busy, setBusy] = useState<"" | "csv" | "xlsx">("");
  const [error, setError] = useState("");

  async function run(kind: "csv" | "xlsx") {
    setBusy(kind);
    setError("");
    try {
      const data = await exportPatients();
      const name = `patients-${new Date().toLocaleDateString("en-CA")}`;
      if (kind === "csv") downloadCsv(`${name}.csv`, [data.columns, ...data.rows]);
      else {
        const url = URL.createObjectURL(buildXlsx("Patients", data.columns, data.rows));
        const link = document.createElement("a");
        link.href = url;
        link.download = `${name}.xlsx`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "The export didn't work. Please try again.");
    } finally {
      setBusy("");
    }
  }

  const buttonClass = "inline-flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-2.5 text-sm font-medium text-ink hover:bg-surface-muted disabled:opacity-50";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={() => void run("csv")}>
        <FileDown className="size-4" aria-hidden="true" /> {busy === "csv" ? "Exporting…" : "Export CSV"}
      </button>
      <button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={() => void run("xlsx")}>
        <FileSpreadsheet className="size-4" aria-hidden="true" /> {busy === "xlsx" ? "Exporting…" : "Export Excel"}
      </button>
      {error && <p role="alert" className="w-full text-sm text-red-600">{error}</p>}
    </div>
  );
}
