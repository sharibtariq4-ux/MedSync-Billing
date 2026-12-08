// Biller portal › Electronic Claims · route /dashboard/billing/edi
// Page: Electronic claims: approved claims are written into an ANSI X12 837P file that is uploaded to the clearinghouse (for example Office Ally's Service Center or SFTP).
"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Download, FileUp, Settings2 } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import PhoneField from "@/app/components/ui/PhoneField";
import TextField from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import {
  createEdiBatch,
  downloadEdiBatch,
  getEdiReadyClaims,
  getEdiSettings,
  listEdiFiles,
  saveBlob,
  SEQUENCE_LABEL,
  updateEdiSettings,
  createStatusRequests,
  getStatusCandidates,
  type EdiBatch,
  type EdiBatchWithAck,
  type EdiReadyClaim,
  type RequestFile,
  type StatusCandidate,
  type EdiSettings,
} from "@/app/lib/billing-edi-client";
import { formatDate, formatDateTime, formatMoney } from "@/app/lib/labels";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const message = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);
const fetchAll = () => Promise.all([getEdiSettings(), getEdiReadyClaims(), listEdiFiles()]);
const KIND_LABEL: Record<string, string> = { "837P": "837P claims", "837I": "837I institutional claims", "270": "270 eligibility", "276": "276 claim status" };
const ACK: Record<string, { label: string; tone: "success" | "danger" | "warning" }> = {
  ACCEPTED: { label: "999 accepted", tone: "success" },
  REJECTED: { label: "999 rejected", tone: "danger" },
  PARTIAL: { label: "999 partly accepted", tone: "warning" },
};

/**
 * Electronic claims: approved claims are written into an ANSI X12 837P file that is
 * uploaded to the clearinghouse (for example Office Ally's Service Center or SFTP).
 */
export default function ElectronicClaimsPage() {
  const [settings, setSettings] = useState<EdiSettings | null>(null);
  const [ready, setReady] = useState<EdiReadyClaim[] | null>(null);
  const [batches, setBatches] = useState<EdiBatchWithAck[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  const apply = useCallback(([nextSettings, nextReady, nextBatches]: [EdiSettings, EdiReadyClaim[], EdiBatchWithAck[]]) => {
    setSettings(nextSettings);
    setReady(nextReady);
    setBatches(nextBatches);
    setSelected(new Set(nextReady.filter((claim) => !claim.problems.length).map((claim) => claim.id)));
  }, []);

  const load = useCallback(async () => {
    try {
      apply(await fetchAll());
    } catch (loadError) {
      setError(message(loadError, "Electronic claims could not be loaded."));
    }
  }, [apply]);

  useEffect(() => {
    let cancelled = false;
    fetchAll()
      .then((data) => !cancelled && apply(data))
      .catch((loadError: unknown) => !cancelled && setError(message(loadError, "Electronic claims could not be loaded.")));
    return () => {
      cancelled = true;
    };
  }, [apply]);

  async function download(batch: EdiBatch) {
    try {
      const file = await downloadEdiBatch(batch.id);
      saveBlob(file.blob, batch.fileName);
    } catch (downloadError) {
      setError(message(downloadError, "The file could not be downloaded."));
    }
  }

  async function createFile() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const batch = await createEdiBatch([...selected]);
      await download(batch);
      setNotice(`${batch.fileName} was created with ${batch.claimCount} claim${batch.claimCount === 1 ? "" : "s"}. Upload it to your clearinghouse; the claims are now marked submitted.`);
      await load();
    } catch (createError) {
      setError(message(createError, "The file could not be created."));
    } finally {
      setBusy(false);
    }
  }

  const sendable = ready?.filter((claim) => !claim.problems.length) ?? [];
  const chosen = ready?.filter((claim) => selected.has(claim.id)) ?? [];
  const mixed = chosen.some((claim) => claim.claimType === "INSTITUTIONAL") && chosen.some((claim) => claim.claimType !== "INSTITUTIONAL");
  const fileKind = mixed ? "837" : chosen[0]?.claimType === "INSTITUTIONAL" ? "837I" : "837P";
  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <>
      <PageHeader
        eyebrow="Claims & Denials"
        title="Electronic claims (837P / 837I)"
        description="Send approved claims to your clearinghouse as an ANSI X12 837P (CMS-1500) or 837I (UB-04) file, then import the payer's 835 remittance to post payments."
        actions={
          <>
            <Link href="/dashboard/billing/remittances">
              <Button variant="secondary" icon={<FileUp className="size-4" aria-hidden="true" />}>Import remittance (835)</Button>
            </Link>
            <Button variant="secondary" onClick={() => setEditing(true)} icon={<Settings2 className="size-4" aria-hidden="true" />}>Settings</Button>
          </>
        }
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {notice && <div className="mb-6"><Alert tone="success">{notice}</Alert></div>}

      {!settings || !ready ? (
        <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading" /></div>
      ) : (
        <div className="space-y-6">
          {!settings.configured ? (
            <Alert tone="warning" title="Set up your clearinghouse first">
              Enter the submitter ID your clearinghouse assigned to you and the clearinghouse&apos;s receiver ID. For Office Ally, both are on your enrollment
              paperwork.{" "}
              <button type="button" className="font-semibold underline" onClick={() => setEditing(true)}>Open settings</button>
            </Alert>
          ) : (
            <Alert tone="info">
              Files go to <strong>{settings.ediReceiverName}</strong> ({settings.ediReceiverId}) from submitter {settings.ediSubmitterId},
              in <strong>{settings.ediProductionMode ? "production" : "test"}</strong> mode.
              {!settings.ediProductionMode && " Test files are checked by the clearinghouse but not sent to payers."}
            </Alert>
          )}

          <Card
            title="Approved claims"
            description="Claims approved for submission. Claims with missing information can't go into a file until it's fixed."
            actions={
              <Button
                onClick={createFile}
                loading={busy}
                loadingLabel="Creating…"
                disabled={!settings.configured || !selected.size || mixed}
                icon={<Download className="size-4" aria-hidden="true" />}
              >
                Create {fileKind} file ({selected.size})
              </Button>
            }
          >
            {mixed && (
              <div className="mb-4">
                <Alert tone="warning">CMS-1500 (837P) and UB-04 (837I) claims go in separate files. Select one kind, create its file, then the other.</Alert>
              </div>
            )}
            {!ready.length ? (
              <p className="text-sm text-ink-muted">
                No approved claims are waiting. Approve claims on the <Link href="/dashboard/billing/claims" className="font-semibold text-brand-blue">Claims</Link> page.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-180 text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                      <th className="py-2 pr-3">
                        <input
                          type="checkbox"
                          aria-label="Select all sendable claims"
                          checked={sendable.length > 0 && sendable.every((claim) => selected.has(claim.id))}
                          onChange={(event) => setSelected(new Set(event.target.checked ? sendable.map((claim) => claim.id) : []))}
                        />
                      </th>
                      <th className="py-2 pr-3">Claim</th>
                      <th className="py-2 pr-3">Patient</th>
                      <th className="py-2 pr-3">Payer</th>
                      <th className="py-2 pr-3">Service date</th>
                      <th className="py-2 pr-3 text-right">Charges</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {ready.map((claim) => (
                      <tr key={claim.id} className="align-top">
                        <td className="py-3 pr-3">
                          <input
                            type="checkbox"
                            aria-label={`Include claim ${claim.claimNumber}`}
                            disabled={claim.problems.length > 0}
                            checked={selected.has(claim.id)}
                            onChange={() => toggle(claim.id)}
                          />
                        </td>
                        <td className="py-3 pr-3">
                          <Link href={`/dashboard/billing/claims/${claim.id}`} className="font-mono font-semibold text-ink hover:text-brand-blue">{claim.claimNumber}</Link>
                          <div className="mt-1 flex flex-wrap gap-1">
                            <StatusBadge tone={claim.claimType === "INSTITUTIONAL" ? "info" : "neutral"}>{claim.claimType === "INSTITUTIONAL" ? "UB-04 · 837I" : "CMS-1500 · 837P"}</StatusBadge>
                            {claim.payerSequence !== "PRIMARY" && <StatusBadge tone="pending">{SEQUENCE_LABEL[claim.payerSequence]}</StatusBadge>}
                          </div>
                          {claim.problems.length > 0 && (
                            <ul className="mt-2 space-y-1 text-xs text-red-700 dark:text-red-300">
                              {claim.problems.map((problem) => <li key={problem}>{problem}</li>)}
                            </ul>
                          )}
                        </td>
                        <td className="py-3 pr-3 text-ink">{claim.patient}</td>
                        <td className="py-3 pr-3 text-ink">
                          {claim.payerName}
                          <div className="text-xs text-ink-muted">Payer ID {claim.payerCode ?? "missing"}</div>
                        </td>
                        <td className="py-3 pr-3 text-ink">{formatDate(claim.serviceDate)}</td>
                        <td className="py-3 pr-3 text-right font-semibold text-ink">{formatMoney(claim.totalCharges)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <StatusRequestsCard
            onCreated={async (file) => {
              await download({ id: file.id, fileName: file.fileName } as EdiBatch);
              setNotice(`${file.fileName} was created with ${file.count} request${file.count === 1 ? "" : "s"}. Upload it to your clearinghouse, then import the 277 it returns.`);
              await load();
            }}
            onError={setError}
          />

          <Card title="Files created" description="Every file is kept so it can be downloaded again. Import the clearinghouse's 999 to see whether each was accepted.">
            {!batches.length ? (
              <p className="text-sm text-ink-muted">No files yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {batches.map((batch) => (
                  <li key={batch.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <div>
                      <p className="font-mono font-semibold text-ink">{batch.fileName}</p>
                      <p className="text-xs text-ink-muted">
                        {KIND_LABEL[batch.kind] ?? batch.kind} · control #{batch.controlNumber} · {batch.claimCount}{" "}
                        {batch.kind === "837P" || batch.kind === "837I" ? `claim${batch.claimCount === 1 ? "" : "s"} · ${formatMoney(batch.totalCharges)}` : `request${batch.claimCount === 1 ? "" : "s"}`} · {formatDateTime(batch.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {batch.ackStatus && <StatusBadge tone={ACK[batch.ackStatus].tone}>{ACK[batch.ackStatus].label}</StatusBadge>}
                      <StatusBadge tone={batch.productionMode ? "success" : "neutral"}>{batch.productionMode ? "Production" : "Test"}</StatusBadge>
                      <Button size="sm" variant="secondary" onClick={() => download(batch)} icon={<Download className="size-4" aria-hidden="true" />}>Download</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <LoadOlder rows={batches} load={listEdiFiles} onLoaded={setBatches} />
          </Card>
        </div>
      )}

      {editing && settings && (
        <SettingsDialog
          settings={settings}
          onClose={() => setEditing(false)}
          onSaved={(next) => {
            setSettings(next);
            setEditing(false);
          }}
        />
      )}
    </>
  );
}

function SettingsDialog({ settings, onClose, onSaved }: { settings: EdiSettings; onClose: () => void; onSaved: (settings: EdiSettings) => void }) {
  const [form, setForm] = useState({
    ediSubmitterId: settings.ediSubmitterId ?? "",
    ediSubmitterContact: settings.ediSubmitterContact ?? "",
    ediSubmitterPhone: settings.ediSubmitterPhone ?? "",
    ediReceiverId: settings.ediReceiverId ?? "",
    ediReceiverName: settings.ediReceiverName ?? "",
    ediProductionMode: settings.ediProductionMode,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (key: keyof typeof form, value: string | boolean) => setForm((current) => ({ ...current, [key]: value }));

  async function save() {
    setSaving(true);
    setError("");
    try {
      onSaved(await updateEdiSettings(form));
    } catch (saveError) {
      setError(message(saveError, "Settings could not be saved."));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title="Clearinghouse settings"
      description="These identify your practice and the clearinghouse in every 837P and 837I file."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving} loadingLabel="Saving…">Save settings</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Submitter ID (ETIN)" hint="Assigned to you by the clearinghouse." value={form.ediSubmitterId} maxLength={15} onChange={(event) => set("ediSubmitterId", event.target.value)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Contact name" value={form.ediSubmitterContact} maxLength={60} onChange={(event) => set("ediSubmitterContact", event.target.value)} />
          {/* US claim files: a US number unless you choose another country. */}
          <PhoneField label="Contact phone" defaultCountry="US" value={form.ediSubmitterPhone} onChange={(value) => set("ediSubmitterPhone", value)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Receiver name" placeholder="OFFICE ALLY" value={form.ediReceiverName} maxLength={60} onChange={(event) => set("ediReceiverName", event.target.value)} />
          <TextField label="Receiver ID" hint="From the clearinghouse's companion guide." value={form.ediReceiverId} maxLength={15} onChange={(event) => set("ediReceiverId", event.target.value)} />
        </div>
        <Toggle
          label="Production mode"
          description="Off sends test files, which the clearinghouse checks but doesn't forward to payers. Turn on once your test files pass."
          checked={form.ediProductionMode}
          onChange={(checked) => set("ediProductionMode", checked)}
        />
      </div>
    </Dialog>
  );
}

/** Claims with the payer and no answer for a while: ask for their status in a 276 file. */
function StatusRequestsCard({ onCreated, onError }: { onCreated: (file: RequestFile) => Promise<void>; onError: (message: string) => void }) {
  const [days, setDays] = useState(21);
  const [rows, setRows] = useState<StatusCandidate[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getStatusCandidates(days)
      .then((result) => {
        if (cancelled) return;
        setRows(result);
        setSelected(new Set(result.filter((row) => !row.problems.length).map((row) => row.id)));
      })
      .catch((loadError: unknown) => !cancelled && onError(message(loadError, "Claims waiting for an answer could not be loaded.")));
    return () => {
      cancelled = true;
    };
  }, [days, onError]);

  async function create() {
    setBusy(true);
    try {
      await onCreated(await createStatusRequests([...selected]));
    } catch (createError) {
      onError(message(createError, "The 276 file could not be created."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Claim status requests (276)"
      description="Claims with the payer and no answer yet. Ask for their status in one file, then import the 277 that comes back."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm text-ink-muted">
            Waiting at least
            <select className="rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink" value={days} onChange={(event) => setDays(Number(event.target.value))}>
              {[7, 14, 21, 30, 45, 60].map((value) => <option key={value} value={value}>{value} days</option>)}
            </select>
          </label>
          <Button size="sm" onClick={create} loading={busy} loadingLabel="Creating…" disabled={!selected.size}>Create 276 file ({selected.size})</Button>
        </div>
      }
    >
      {!rows ? (
        <div className="flex justify-center py-6 text-brand-blue"><Spinner label="Loading" /></div>
      ) : !rows.length ? (
        <p className="text-sm text-ink-muted">No claims have been waiting that long.</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
              <label className="flex min-w-0 items-center gap-3">
                <input
                  type="checkbox"
                  disabled={row.problems.length > 0}
                  checked={selected.has(row.id)}
                  onChange={() =>
                    setSelected((current) => {
                      const next = new Set(current);
                      if (next.has(row.id)) next.delete(row.id);
                      else next.add(row.id);
                      return next;
                    })
                  }
                />
                <span className="min-w-0">
                  <Link href={`/dashboard/billing/claims/${row.id}`} className="font-mono font-semibold text-ink hover:text-brand-blue">{row.claimNumber}</Link>
                  <span className="ml-2 text-ink-muted">{row.patient} · {row.payerName}</span>
                  {row.problems.map((problem) => <span key={problem} className="block text-xs text-red-700 dark:text-red-300">{problem}</span>)}
                </span>
              </label>
              <span className="text-xs text-ink-muted">{row.daysWaiting ?? "?"} days · {formatMoney(row.billedAmount)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
