// Biller portal › Batch Eligibility · route /dashboard/billing/eligibility-batch
// Page: Batch eligibility: one 270 file asks every payer about the patients coming in, the clearinghouse returns a 271 that updates each policy (Clearinghouse files page).
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Download, FileUp } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge, { type StatusTone } from "@/app/components/ui/StatusBadge";
import {
  createEligibilityRequests,
  downloadEdiBatch,
  getEligibilityCandidates,
  saveBlob,
  type EligibilityCandidate,
} from "@/app/lib/billing-edi-client";
import { formatDateTime } from "@/app/lib/labels";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const message = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);
const STATUS: Record<string, { label: string; tone: StatusTone }> = {
  NOT_CHECKED: { label: "Not checked", tone: "neutral" },
  PENDING: { label: "Request sent", tone: "pending" },
  VERIFIED_ACTIVE: { label: "Active", tone: "success" },
  INACTIVE: { label: "Inactive", tone: "danger" },
  INFORMATION_REQUIRED: { label: "Info required", tone: "warning" },
  FAILED: { label: "Failed", tone: "danger" },
  MANUAL_REVIEW: { label: "Needs review", tone: "warning" },
};

/**
 * Batch eligibility: one 270 file asks every payer about the patients coming in,
 * the clearinghouse returns a 271 that updates each policy (Clearinghouse files page).
 */
export default function EligibilityBatchPage() {
  const [days, setDays] = useState(7);
  const [rows, setRows] = useState<EligibilityCandidate[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getEligibilityCandidates(days)
      .then((result) => {
        if (cancelled) return;
        setRows(result);
        // Preselect what hasn't been confirmed active yet.
        setSelected(new Set(result.filter((row) => !row.problems.length && row.eligibilityStatus !== "VERIFIED_ACTIVE").map((row) => row.policyId)));
      })
      .catch((loadError: unknown) => !cancelled && setError(message(loadError, "Upcoming visits could not be loaded.")));
    return () => {
      cancelled = true;
    };
  }, [days, reload]);

  async function create() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const file = await createEligibilityRequests([...selected]);
      const download = await downloadEdiBatch(file.id);
      saveBlob(download.blob, file.fileName);
      setNotice(`${file.fileName} was created with ${file.count} request${file.count === 1 ? "" : "s"}. Upload it to your clearinghouse, then import the 271 response on the Clearinghouse files page.`);
      setReload((value) => value + 1);
    } catch (createError) {
      setError(message(createError, "The 270 file could not be created."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Claims & Denials"
        title="Batch eligibility (270)"
        description="Check insurance for everyone coming in, in one file. Answers come back as a 271 and update each policy's eligibility, copay and deductible."
        actions={
          <Link href="/dashboard/billing/remittances">
            <Button variant="secondary" icon={<FileUp className="size-4" aria-hidden="true" />}>Import 271 response</Button>
          </Link>
        }
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {notice && <div className="mb-6"><Alert tone="success">{notice}</Alert></div>}

      <Card
        title="Policies for upcoming visits"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-ink-muted">
              Visits in the next
              <select className="rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink" value={days} onChange={(event) => setDays(Number(event.target.value))}>
                {[1, 3, 7, 14, 30].map((value) => <option key={value} value={value}>{value} day{value === 1 ? "" : "s"}</option>)}
              </select>
            </label>
            <Button size="sm" onClick={create} loading={busy} loadingLabel="Creating…" disabled={!selected.size} icon={<Download className="size-4" aria-hidden="true" />}>
              Create 270 file ({selected.size})
            </Button>
          </div>
        }
      >
        {!rows ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div>
        ) : !rows.length ? (
          <p className="text-sm text-ink-muted">No insured patients have visits in this period.</p>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((row) => {
              const status = STATUS[row.eligibilityStatus] ?? { label: row.eligibilityStatus, tone: "neutral" as StatusTone };
              return (
                <li key={row.policyId} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                  <label className="flex min-w-0 items-center gap-3">
                    <input
                      type="checkbox"
                      disabled={row.problems.length > 0}
                      checked={selected.has(row.policyId)}
                      onChange={() =>
                        setSelected((current) => {
                          const next = new Set(current);
                          if (next.has(row.policyId)) next.delete(row.policyId);
                          else next.add(row.policyId);
                          return next;
                        })
                      }
                    />
                    <span className="min-w-0">
                      <Link href={`/dashboard/patients/${row.patientId}`} className="font-semibold text-ink hover:text-brand-blue">{row.patient}</Link>
                      <span className="ml-2 text-ink-muted">
                        {row.payerName}{row.isPrimary ? "" : " (secondary)"} · {row.memberId ?? "no member ID"} · visit {formatDateTime(row.visitAt)}
                      </span>
                      {row.problems.map((problem) => <span key={problem} className="block text-xs text-red-700 dark:text-red-300">{problem}</span>)}
                    </span>
                  </label>
                  <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
