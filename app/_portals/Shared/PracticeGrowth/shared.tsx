// Shared by several portals › Practice Growth
// Part of this tab: Small helpers for the practice growth pages: a stat tile and CSV download.
"use client";

/** Small figure tile used by the growth tabs. */
export function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold text-ink">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

/** Download rows as a CSV file. */
export function downloadCsv(fileName: string, header: string[], rows: Array<Array<string | number | null>>) {
  const escape = (value: string | number | null) => {
    const text = value === null ? "" : String(value);
    // Neutralise spreadsheet formulas and quote every cell.
    const safe = /^[=+\-@]/.test(text) && !/^-?\d/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const csv = [header, ...rows].map((row) => row.map(escape).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
