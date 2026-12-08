// Shared by several portals › Custom Reports · route /dashboard/custom-reports
// Page: The "Custom reports" page. Choose what to show, then save the report or download it as a spreadsheet (CSV).
"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Download, Play, Trash2 } from "lucide-react";
import { Labelled } from "@/app/components/clinical/HealthItems";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import {
  deleteReport, getReportOptions, runReport, saveReport,
  type ReportColumn, type ReportConfig, type ReportDataset, type ReportOperator, type ReportOptions, type ReportPeriod, type ReportReminder, type ReportResult, type SavedReport,
} from "@/app/lib/cases-client";
import { downloadCsv } from "@/app/lib/csv";
import { formatDate, formatMoney } from "@/app/lib/labels";
import { currencyRow } from "@/app/lib/money";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const PERIODS: Record<ReportPeriod, string> = {
  LAST_7_DAYS: "Last 7 days", LAST_30_DAYS: "Last 30 days", THIS_MONTH: "This month", LAST_MONTH: "Last month", THIS_YEAR: "This year", CUSTOM: "Choose dates",
};
const OPERATORS: Record<ReportOperator, string> = { is: "is", is_not: "is not", contains: "contains", at_least: "is at least", at_most: "is at most" };
const REMINDERS: Record<ReportReminder, string> = { NONE: "Don't remind me", WEEKLY: "Every Monday", MONTHLY: "On the 1st of each month" };
/** Only this many rows are drawn; the download has all of them. */
const SHOWN = 500;

const operatorsFor = (column: ReportColumn | undefined): ReportOperator[] => (column?.kind === "text" ? ["is", "is_not", "contains"] : ["is", "is_not", "at_least", "at_most"]);
const blank = (dataset: ReportDataset): ReportConfig => ({ columns: dataset.columns.map((column) => column.key), filters: [], period: "LAST_30_DAYS" });
const Loading = () => <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading reports" /></div>;

export default function CustomReportsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Reports />
    </Suspense>
  );
}

function Reports() {
  const wanted = useSearchParams().get("report");
  const [options, setOptions] = useState<ReportOptions | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getReportOptions()
      .then((result) => !cancelled && setOptions(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Reports could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <PageHeader eyebrow="Revenue cycle" title="Custom reports" description="Choose what to show, then save the report or download it as a spreadsheet (CSV). Running a report is recorded in the audit log." />
      {error && <Alert tone="error">{error}</Alert>}
      {!options ? !error && <Loading /> : !options.datasets.length ? <Alert tone="info">You don&apos;t have access to any report data.</Alert> : (
        <Builder key={wanted ?? ""} options={options} onOptions={setOptions} initial={options.saved.find((row) => row.id === wanted) ?? null} />
      )}
    </>
  );
}

type Draft = { savedId: string | null; name: string; reminder: ReportReminder; dataset: string; config: ReportConfig };

function Builder({ options, onOptions, initial }: { options: ReportOptions; onOptions: (options: ReportOptions) => void; initial: SavedReport | null }) {
  const toDraft = (row: SavedReport): Draft => ({ savedId: row.id, name: row.name, reminder: row.reminder, dataset: row.dataset, config: row.config });
  const first = options.datasets[0];
  const [draft, setDraft] = useState<Draft>(() =>
    initial && options.datasets.some((row) => row.key === initial.dataset)
      ? toDraft(initial)
      : { savedId: null, name: "", reminder: "NONE", dataset: first.key, config: blank(first) });
  // Kept with the settings that produced it, so later edits don't relabel old results.
  const [shown, setShown] = useState<{ result: ReportResult; dataset: ReportDataset; config: ReportConfig } | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<"save" | "delete" | null>(null);
  const dataset = options.datasets.find((row) => row.key === draft.dataset) ?? first;
  const { config } = draft;
  const column = (key: string) => dataset.columns.find((row) => row.key === key);
  const set = (patch: Partial<ReportConfig>) => setDraft((current) => ({ ...current, config: { ...current.config, ...patch } }));
  const setFilter = (index: number, patch: Partial<ReportConfig["filters"][number]>) => set({ filters: config.filters.map((row, at) => (at === index ? { ...row, ...patch } : row)) });

  function start(next: Draft) {
    setDraft(next);
    setShown(null);
    setError("");
  }

  async function act(name: string, work: () => Promise<void>) {
    setBusy(name);
    setError("");
    try {
      await work();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "That didn't work.");
    } finally {
      setBusy("");
    }
  }

  const run = () => act("run", async () => {
    setShown({ result: await runReport(dataset.key, config), dataset, config });
  });

  const save = (asNew: boolean) => act(asNew ? "copy" : "save", async () => {
    const id = asNew ? null : draft.savedId;
    const known = new Set(options.saved.map((row) => row.id));
    const next = await saveReport(id, { name: draft.name, dataset: dataset.key, config, reminder: config.period === "CUSTOM" ? "NONE" : draft.reminder });
    onOptions(next);
    const saved = next.saved.find((row) => (id ? row.id === id : !known.has(row.id)));
    if (saved) setDraft(toDraft(saved));
    setDialog(null);
  });

  const remove = () => act("delete", async () => {
    if (!draft.savedId) return;
    onOptions(await deleteReport(draft.savedId));
    setDialog(null);
    start({ savedId: null, name: "", reminder: "NONE", dataset: first.key, config: blank(first) });
  });

  return (
    <div className="space-y-6">
      {options.saved.length > 0 && (
        <Card title="My reports">
          <div className="flex flex-wrap gap-2">
            {options.saved.map((row) => {
              const usable = options.datasets.some((item) => item.key === row.dataset);
              return (
                <Button key={row.id} size="sm" variant={row.id === draft.savedId ? "primary" : "secondary"} aria-pressed={row.id === draft.savedId} disabled={!usable} onClick={() => start(toDraft(row))}>
                  {row.name}
                </Button>
              );
            })}
            <Button size="sm" variant="ghost" onClick={() => start({ savedId: null, name: "", reminder: "NONE", dataset: first.key, config: blank(first) })}>New report</Button>
          </div>
        </Card>
      )}
      <Card title={draft.savedId ? draft.name : "New report"}>
        <div className="space-y-5">
          {error && !dialog && <Alert tone="error">{error}</Alert>}
          <div className="grid gap-4 sm:grid-cols-3">
            <Labelled label="Report on">
              <select
                className={fieldControlClass}
                value={dataset.key}
                onChange={(event) => {
                  const next = options.datasets.find((row) => row.key === event.target.value) ?? first;
                  start({ ...draft, dataset: next.key, config: { ...blank(next), period: config.period, from: config.from, to: config.to } });
                }}
              >
                {options.datasets.map((row) => <option key={row.key} value={row.key}>{row.label}</option>)}
              </select>
            </Labelled>
            <Labelled label={`Period, by ${dataset.dateLabel}`}>
              <select className={fieldControlClass} value={config.period} onChange={(event) => set({ period: event.target.value as ReportPeriod })}>
                {Object.entries(PERIODS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </Labelled>
            <Labelled label="Group by">
              <select className={fieldControlClass} value={config.groupBy ?? ""} onChange={(event) => set({ groupBy: event.target.value || undefined })}>
                <option value="">Don&apos;t group: list every row</option>
                {dataset.columns.filter((row) => row.kind !== "money").map((row) => <option key={row.key} value={row.key}>{row.label}{row.kind === "date" ? " (by month)" : ""}</option>)}
              </select>
            </Labelled>
            {config.period === "CUSTOM" && (
              <>
                <TextField label="From" type="date" value={config.from ?? ""} onChange={(event) => set({ from: event.target.value })} />
                <TextField label="To" type="date" value={config.to ?? ""} onChange={(event) => set({ to: event.target.value })} />
              </>
            )}
          </div>
          {!config.groupBy && (
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-ink">Columns</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {dataset.columns.map((row) => (
                  <label key={row.key} className="flex items-center gap-2 text-sm text-ink">
                    <input
                      type="checkbox"
                      checked={config.columns.includes(row.key)}
                      onChange={(event) => set({ columns: dataset.columns.map((item) => item.key).filter((key) => (key === row.key ? event.target.checked : config.columns.includes(key))) })}
                    />
                    {row.label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold text-ink">Filters (rows must match them all)</legend>
            {config.filters.map((row, index) => {
              const info = column(row.column);
              return (
                <div key={index} className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`Filter ${index + 1} column`}
                    className={`${fieldControlClass} max-w-52`}
                    value={row.column}
                    onChange={(event) => setFilter(index, { column: event.target.value, operator: "is", value: "" })}
                  >
                    {dataset.columns.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
                  </select>
                  <select aria-label={`Filter ${index + 1} test`} className={`${fieldControlClass} max-w-40`} value={row.operator} onChange={(event) => setFilter(index, { operator: event.target.value as ReportOperator })}>
                    {operatorsFor(info).map((key) => <option key={key} value={key}>{OPERATORS[key]}</option>)}
                  </select>
                  <input
                    aria-label={`Filter ${index + 1} value`}
                    type={info?.kind === "date" ? "date" : "text"}
                    inputMode={info?.kind === "money" ? "decimal" : undefined}
                    maxLength={200}
                    className={`${fieldControlClass} max-w-56`}
                    value={row.value}
                    onChange={(event) => setFilter(index, { value: event.target.value })}
                  />
                  <button type="button" aria-label={`Remove filter ${index + 1}`} className="rounded-lg p-2 text-ink-muted hover:text-red-600" onClick={() => set({ filters: config.filters.filter((_, at) => at !== index) })}>
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
            <Button size="sm" variant="secondary" disabled={config.filters.length >= 10} onClick={() => set({ filters: [...config.filters, { column: dataset.columns[0].key, operator: "is", value: "" }] })}>Add filter</Button>
          </fieldset>
          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            <Button icon={<Play className="size-4" aria-hidden="true" />} loading={busy === "run"} disabled={!config.columns.length} onClick={() => void run()}>Run report</Button>
            <Button variant="secondary" disabled={!config.columns.length || busy !== ""} onClick={() => setDialog("save")}>Save report</Button>
            {draft.savedId && <Button variant="ghost" disabled={busy !== ""} onClick={() => setDialog("delete")}>Delete</Button>}
          </div>
        </div>
      </Card>
      {shown && <Results {...shown} />}
      {dialog === "save" && (
        <Dialog
          open
          size="sm"
          title="Save report"
          description="Only you can see your saved reports. Results are always up to date when you run them."
          onClose={() => setDialog(null)}
          footer={
            <>
              {draft.savedId && <Button variant="secondary" loading={busy === "copy"} disabled={!draft.name.trim() || busy !== ""} onClick={() => void save(true)}>Save as new</Button>}
              <Button loading={busy === "save"} disabled={!draft.name.trim() || busy !== ""} onClick={() => void save(false)}>Save</Button>
            </>
          }
        >
          <div className="space-y-4">
            {error && <Alert tone="error">{error}</Alert>}
            <TextField label="Report name" required maxLength={120} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
            {config.period === "CUSTOM" ? (
              <p className="text-sm text-ink-muted">To get reminders, choose a period that moves forward, such as last month.</p>
            ) : (
              <Labelled label="Remind me to run it">
                <select className={fieldControlClass} value={draft.reminder} onChange={(event) => setDraft({ ...draft, reminder: event.target.value as ReportReminder })}>
                  {Object.entries(REMINDERS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </Labelled>
            )}
          </div>
        </Dialog>
      )}
      {dialog === "delete" && (
        <Dialog
          open
          size="sm"
          title={`Delete "${draft.name}"?`}
          description="This deletes the saved report, not any of the practice's records."
          onClose={() => setDialog(null)}
          footer={<Button variant="danger" loading={busy === "delete"} onClick={() => void remove()}>Delete report</Button>}
        >
          {error && <Alert tone="error">{error}</Alert>}
        </Dialog>
      )}
    </div>
  );
}

function Results({ result, dataset, config }: { result: ReportResult; dataset: ReportDataset; config: ReportConfig }) {
  const money = dataset.columns.filter((row) => row.kind === "money");
  const columns = dataset.columns.filter((row) => config.columns.includes(row.key));
  const grouping = dataset.columns.find((row) => row.key === config.groupBy);
  const groups = result.groups;
  const cell = (row: ReportColumn, value: string | null) => (!value ? "—" : row.kind === "money" ? formatMoney(value) : row.kind === "date" ? formatDate(value, { utc: true }) : value);
  const head = groups ? [grouping?.label ?? "Group", "Count", ...money.map((row) => row.label)] : columns.map((row) => row.label);
  const numeric = (index: number) => (groups ? index > 0 : columns[index].kind === "money");
  const body = groups
    ? groups.map((group) => [group.value, String(group.count), ...money.map((row) => formatMoney(group.totals[row.key]))])
    : result.rows.slice(0, SHOWN).map((row) => columns.map((item) => cell(item, row[item.key])));

  function download() {
    const rows = groups
      ? [head, ...groups.map((group) => [group.value, group.count, ...money.map((row) => group.totals[row.key])]), ["Total", result.count, ...money.map((row) => result.totals[row.key])]]
      : [head, ...result.rows.map((row) => columns.map((item) => row[item.key]))];
    downloadCsv(`medsync-${dataset.key}-${result.from}-to-${result.to}.csv`, money.length ? [...rows, [], currencyRow()] : rows);
  }

  return (
    <Card
      title={`${result.count.toLocaleString("en-US")} result${result.count === 1 ? "" : "s"}`}
      description={`${dataset.label}, ${formatDate(result.from, { utc: true })} to ${formatDate(result.to, { utc: true })}${result.count ? money.map((row) => ` · ${row.label}: ${formatMoney(result.totals[row.key])}`).join("") : ""}`}
      actions={result.count ? <Button size="sm" variant="secondary" icon={<Download className="size-4" aria-hidden="true" />} onClick={download}>Download CSV</Button> : undefined}
    >
      {!result.count ? <p className="text-sm text-ink-muted">Nothing matches.</p> : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-160 text-left text-sm">
              <thead className="border-b border-line text-xs text-ink-muted">
                <tr>{head.map((label, index) => <th key={label} scope="col" className={`px-3 py-2 font-semibold ${numeric(index) ? "text-right" : ""}`}>{label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {body.map((row, at) => <tr key={at}>{row.map((value, index) => <td key={index} className={`px-3 py-2 text-ink ${numeric(index) ? "text-right" : ""}`}>{value}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
          {!groups && result.rows.length > SHOWN && <p className="mt-3 text-xs text-ink-muted">Showing the first {SHOWN}. The download has all {result.rows.length.toLocaleString("en-US")}.</p>}
          <p className="mt-3 text-xs text-ink-muted">This can include patient information. Store and share downloads securely.</p>
        </>
      )}
    </Card>
  );
}
