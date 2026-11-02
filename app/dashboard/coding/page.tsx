"use client";

import { useEffect, useState } from "react";
import Alert from "../../components/ui/Alert";
import Card from "../../components/ui/Card";
import EmptyState from "../../components/ui/EmptyState";
import Spinner from "../../components/ui/Spinner";
import { getCodingSummary, listEncounters, type CodingStatus, type CodingSummary, type EncounterSummary } from "../../lib/api-client";
import { useAuth } from "../../lib/auth/AuthProvider";
import { CODING_STATUS } from "../../lib/labels";
import { PageHeader } from "../components/WorkspacePage";
import EncounterTable from "../encounters/EncounterTable";

const QUEUE: CodingStatus[] = ["READY_FOR_CODING", "IN_REVIEW", "QUERY_OPEN", "CODED"];
const SYSTEM_LABEL: Record<string, string> = { ICD10CM: "ICD-10-CM", HCPCS: "HCPCS Level II" };

/**
 * Billing: the coding work queue for signed encounters.
 * Doctors: where their signed notes stand in coding, and billing's open questions.
 */
export default function CodingPage() {
  const { user } = useAuth();
  const isDoctor = user.role === "DOCTOR";
  const timeZone = user.organization.timezone;
  const [tab, setTab] = useState<CodingStatus>(isDoctor ? "QUERY_OPEN" : "READY_FOR_CODING");
  const [rows, setRows] = useState<EncounterSummary[] | null>(null);
  const [summary, setSummary] = useState<CodingSummary | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listEncounters({ codingStatus: [tab], mine: isDoctor ? true : undefined, limit: 200 })
      .then((result) => !cancelled && setRows(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The queue could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [tab, isDoctor]);

  useEffect(() => {
    if (isDoctor) return;
    let cancelled = false;
    getCodingSummary()
      .then((result) => !cancelled && setSummary(result))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isDoctor, tab]);

  return (
    <>
      <PageHeader
        eyebrow="Revenue Cycle"
        title={isDoctor ? "Coding Review" : "Medical Coding"}
        description={
          isDoctor
            ? "Where your signed encounters stand in coding, and questions billing has asked you."
            : "Review the codes on signed encounters, ask clinicians when documentation is unclear, and approve coding for charge entry."
        }
      />

      {!isDoctor && summary && (
        <p className="-mt-3 mb-6 text-xs text-ink-muted">
          Code sets:{" "}
          {summary.codeSets.length
            ? summary.codeSets.map((set) => `${SYSTEM_LABEL[set.system] ?? set.system} ${set.version}`).join(" · ")
            : "none loaded. Ask an administrator to run the code-set import."}{" "}
          · CPT codes are format-checked only (AMA-licensed descriptions aren&apos;t included).
        </p>
      )}

      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}

      <Card
        title={CODING_STATUS[tab].label}
        actions={
          <div role="tablist" aria-label="Coding status" className="flex flex-wrap gap-1 rounded-xl bg-surface-muted p-1">
            {QUEUE.map((status) => (
              <button
                key={status}
                role="tab"
                aria-selected={tab === status}
                onClick={() => {
                  setRows(null);
                  setTab(status);
                }}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${tab === status ? "bg-surface text-ink shadow-sm" : "text-ink-muted hover:text-ink"}`}
              >
                {CODING_STATUS[status].label}
                {summary && <span className="ml-1.5 text-xs font-normal text-ink-muted">{summary.counts[status]}</span>}
              </button>
            ))}
          </div>
        }
      >
        {!rows ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div>
        ) : !rows.length ? (
          <EmptyState
            title="Nothing here"
            description={
              tab === "READY_FOR_CODING" ? "Encounters appear here when clinicians sign them." :
              tab === "QUERY_OPEN" ? (isDoctor ? "Billing hasn't asked you anything." : "No questions are waiting on clinicians.") :
              undefined
            }
          />
        ) : (
          <EncounterTable rows={rows} timeZone={timeZone} showProvider={!isDoctor} />
        )}
      </Card>
    </>
  );
}
