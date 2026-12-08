// Website › shared logic (lib)
// What it does: Makes and downloads CSV files from tables.
export type CsvRow = Array<string | number | null | undefined>;

/** One quoted cell; text that looks like a spreadsheet formula is neutralized. */
function cell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@]/.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCsv(rows: CsvRow[]): string {
  return rows.map((row) => row.map(cell).join(",")).join("\r\n");
}

/** Saves rows as a CSV file in the browser; nothing is uploaded. */
export function downloadCsv(filename: string, rows: CsvRow[]) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
