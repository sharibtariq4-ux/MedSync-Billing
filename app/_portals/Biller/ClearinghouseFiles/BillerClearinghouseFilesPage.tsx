// Biller portal › Clearinghouse Files · route /dashboard/billing/remittances
// Page: Electronic remittance advice (ERA / X12 835): import the file from the clearinghouse, review how each claim matches, then post payments, adjustments and denials in one step.
"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { FileUp } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import {
  discardRemittance,
  getRemittance,
  importClearinghouseFile,
  listInboundFiles,
  listRemittances,
  postRemittance,
  type EdiInboundFile,
  type Remittance,
  type RemittanceSummary,
} from "@/app/lib/billing-edi-client";
import { formatDate, formatDateTime, formatMoney } from "@/app/lib/labels";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const message = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);
const STATUS_TONE = { IMPORTED: "warning", POSTED: "success", DISCARDED: "neutral" } as const;
const KIND_LABEL: Record<string, string> = {
  "999": "999 file acknowledgment",
  "277": "277 claim status",
  "271": "271 eligibility response",
};
const ACTION = {
  POST: { label: "Will post", tone: "success" },
  DENY: { label: "Will record denial", tone: "danger" },
  SKIP: { label: "Needs manual review", tone: "warning" },
} as const;

/**
 * Electronic remittance advice (ERA / X12 835): import the file from the clearinghouse,
 * review how each claim matches, then post payments, adjustments and denials in one step.
 */
export default function RemittancesPage() {
  const [list, setList] = useState<RemittanceSummary[] | null>(null);
  const [open, setOpen] = useState<Remittance | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<"" | "import" | "post" | "discard">("");
  const [responses, setResponses] = useState<EdiInboundFile[]>([]);
  const [latest, setLatest] = useState<EdiInboundFile | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const [remits, inbound] = await Promise.all([listRemittances(), listInboundFiles()]);
      setList(remits);
      setResponses(inbound);
    } catch (loadError) {
      setError(message(loadError, "Remittances could not be loaded."));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listRemittances(), listInboundFiles()])
      .then(([remits, inbound]) => {
        if (cancelled) return;
        setList(remits);
        setResponses(inbound);
      })
      .catch((loadError: unknown) => !cancelled && setError(message(loadError, "Remittances could not be loaded.")));
    return () => {
      cancelled = true;
    };
  }, []);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy("import");
    setError("");
    setNotice("");
    try {
      const imported = await importClearinghouseFile(file);
      if (imported.kind === "835") {
        setLatest(null);
        setOpen(imported.remittances[0] ?? null);
        setNotice(`${file.name} was read: ${imported.remittances.length} remittance${imported.remittances.length === 1 ? "" : "s"}. Review the matches below, then post.`);
      } else {
        setOpen(null);
        setLatest({ id: imported.id, kind: imported.kind, fileName: imported.fileName, createdAt: new Date().toISOString(), results: imported.results });
        setNotice(`${file.name} (${KIND_LABEL[imported.kind] ?? imported.kind}) was applied: ${imported.results.filter((row) => row.applied).length} of ${imported.results.length} item${imported.results.length === 1 ? "" : "s"} updated.`);
      }
      await load();
    } catch (importError) {
      setError(message(importError, "The file could not be imported."));
    } finally {
      setBusy("");
      if (input.current) input.current.value = "";
    }
  }

  async function act(kind: "post" | "discard") {
    if (!open) return;
    setBusy(kind);
    setError("");
    setNotice("");
    try {
      const updated = kind === "post" ? await postRemittance(open.id) : await discardRemittance(open.id);
      setOpen(updated);
      setNotice(kind === "post" ? "The remittance was posted. Claim balances and statuses are updated." : "The remittance was discarded.");
      await load();
    } catch (actError) {
      setError(message(actError, "That didn't work."));
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Insurance Payments"
        title="Clearinghouse files"
        description="Import what your clearinghouse sends back: 835 remittances (payments and denials), 999 file acknowledgments, 277CA/277 claim status and 271 eligibility responses."
        actions={
          <>
            <input ref={input} type="file" accept=".835,.txt,.edi,.x12,text/plain" className="sr-only" onChange={(event) => onFile(event.target.files?.[0])} aria-label="Choose a clearinghouse file" />
            <Button onClick={() => input.current?.click()} loading={busy === "import"} loadingLabel="Reading…" icon={<FileUp className="size-4" aria-hidden="true" />}>
              Import file (835, 999, 277, 271)
            </Button>
          </>
        }
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {notice && <div className="mb-6"><Alert tone="success">{notice}</Alert></div>}

      {latest && <ResponseCard file={latest} />}

      {open && (
        <Card
          className="mb-6"
          title={`${open.payerName} · ${open.paymentMethod === "EFT" ? "EFT" : open.paymentMethod === "CHECK" ? "Check" : "Payment"} ${open.traceNumber}`}
          description={`${formatDate(open.paymentDate, { utc: true })} · ${formatMoney(open.totalPaid)} paid · ${open.claimCount} claim${open.claimCount === 1 ? "" : "s"} · ${open.fileName}`}
          actions={
            open.status === "IMPORTED" ? (
              <>
                <Button variant="ghost" onClick={() => act("discard")} loading={busy === "discard"} loadingLabel="Discarding…">Discard</Button>
                <Button onClick={() => act("post")} loading={busy === "post"} loadingLabel="Posting…" disabled={!open.totals.toPost && !open.totals.toDeny}>
                  Post {open.totals.toPost + open.totals.toDeny} claim{open.totals.toPost + open.totals.toDeny === 1 ? "" : "s"}
                </Button>
              </>
            ) : (
              <StatusBadge tone={STATUS_TONE[open.status]}>{open.status === "POSTED" ? "Posted" : "Discarded"}</StatusBadge>
            )
          }
        >
          {open.problems.map((problem) => <div key={problem} className="mb-3"><Alert tone="warning">{problem}</Alert></div>)}
          {open.paymentId && (
            <p className="mb-3 text-sm">
              Posted as payment{" "}
              <Link href={`/dashboard/billing/payments/${open.paymentId}`} className="font-semibold text-brand-blue">view payment</Link>.
            </p>
          )}
          {open.providerAdjustments.length > 0 && (
            <div className="mb-3">
              <Alert tone="info" title="Provider-level adjustments (PLB)">
                {open.providerAdjustments.map((row) => `${row.reason}${row.reference ? ` ${row.reference}` : ""}: ${formatMoney(row.amount)}`).join(" · ")}.
                These aren&apos;t tied to a claim; record them by hand if needed.
              </Alert>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-215 text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                  <th className="py-2 pr-3">Claim</th>
                  <th className="py-2 pr-3">Payer status</th>
                  <th className="py-2 pr-3 text-right">Billed</th>
                  <th className="py-2 pr-3 text-right">Paid</th>
                  <th className="py-2 pr-3 text-right">Adjusted</th>
                  <th className="py-2 pr-3 text-right">Patient resp.</th>
                  <th className="py-2 pr-3">Adjustment codes</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {open.lines.map((line, index) => (
                  <tr key={`${line.claimNumber}-${index}`} className="align-top">
                    <td className="py-3 pr-3">
                      {line.claimId ? (
                        <Link href={`/dashboard/billing/claims/${line.claimId}`} className="font-mono font-semibold text-ink hover:text-brand-blue">{line.claimNumber}</Link>
                      ) : (
                        <span className="font-mono font-semibold text-ink">{line.claimNumber}</span>
                      )}
                      {line.patientName && <div className="text-xs text-ink-muted">{line.patientName}</div>}
                    </td>
                    <td className="py-3 pr-3 text-ink">{line.statusText}</td>
                    <td className="py-3 pr-3 text-right text-ink">{formatMoney(line.charge)}</td>
                    <td className="py-3 pr-3 text-right font-semibold text-ink">{formatMoney(line.paid)}</td>
                    <td className="py-3 pr-3 text-right text-ink">{formatMoney(line.adjustment)}</td>
                    <td className="py-3 pr-3 text-right text-ink">{formatMoney(line.patientResponsibility)}</td>
                    <td className="py-3 pr-3 font-mono text-xs text-ink-muted">
                      {line.adjustments.map((adjustment) => `${adjustment.group}-${adjustment.reason} ${adjustment.amount.toFixed(2)}`).join(", ") || "—"}
                    </td>
                    <td className="py-3">
                      <StatusBadge tone={ACTION[line.action].tone}>{ACTION[line.action].label}</StatusBadge>
                      {line.note && <p className="mt-1 max-w-64 text-xs text-ink-muted">{line.note}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card title="Imported remittances">
        {!list ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div>
        ) : !list.length ? (
          <p className="text-sm text-ink-muted">No remittances imported yet. Download the 835 files from your clearinghouse and import them here.</p>
        ) : (
          <ul className="divide-y divide-line">
            {list.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <button
                  type="button"
                  className="text-left"
                  onClick={async () => {
                    try {
                      setOpen(await getRemittance(row.id));
                    } catch (openError) {
                      setError(message(openError, "The remittance could not be opened."));
                    }
                  }}
                >
                  <span className="font-semibold text-ink hover:text-brand-blue">{row.payerName} · {row.traceNumber}</span>
                  <span className="block text-xs text-ink-muted">
                    {formatDate(row.paymentDate, { utc: true })} · {row.claimCount} claim{row.claimCount === 1 ? "" : "s"} · imported {formatDateTime(row.createdAt)}
                  </span>
                </button>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-ink">{formatMoney(row.totalPaid)}</span>
                  <StatusBadge tone={STATUS_TONE[row.status]}>{row.status === "IMPORTED" ? "Ready to post" : row.status === "POSTED" ? "Posted" : "Discarded"}</StatusBadge>
                </div>
              </li>
            ))}
          </ul>
        )}
        {list && <LoadOlder rows={list} load={listRemittances} onLoaded={setList} />}
      </Card>
      <div className="mt-6">
        <Card title="Other responses imported" description="999 acknowledgments, 277 claim status and 271 eligibility files, newest first.">
          {!responses.length ? (
            <p className="text-sm text-ink-muted">None yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {responses.map((file) => (
                <li key={file.id} className="py-3 text-sm">
                  <button type="button" className="w-full text-left" onClick={() => setLatest(file)}>
                    <span className="font-semibold text-ink hover:text-brand-blue">{KIND_LABEL[file.kind] ?? file.kind} · {file.fileName}</span>
                    <span className="block text-xs text-ink-muted">
                      {formatDateTime(file.createdAt)} · {file.results.filter((row) => row.applied).length} of {file.results.length} applied
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <LoadOlder rows={responses} load={listInboundFiles} onLoaded={setResponses} />
        </Card>
      </div>
    </>
  );
}

function ResponseCard({ file }: { file: EdiInboundFile }) {
  const linkFor = (row: EdiInboundFile["results"][number]) =>
    !row.link ? null : file.kind === "271" ? `/dashboard/patients/${row.link}` : `/dashboard/billing/claims/${row.link}`;
  return (
    <Card className="mb-6" title={`${KIND_LABEL[file.kind] ?? file.kind} · ${file.fileName}`} description={formatDateTime(file.createdAt)}>
      <ul className="divide-y divide-line">
        {file.results.map((row, index) => {
          const href = linkFor(row);
          return (
            <li key={`${row.reference}-${index}`} className="flex flex-wrap items-start justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                {href ? (
                  <Link href={href} className="font-mono font-semibold text-ink hover:text-brand-blue">{row.reference}</Link>
                ) : (
                  <span className="font-mono font-semibold text-ink">{row.reference}</span>
                )}
                <p className="text-ink-muted">{row.result}</p>
              </div>
              <StatusBadge tone={row.applied ? "success" : "warning"}>{row.applied ? "Applied" : "Needs review"}</StatusBadge>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
