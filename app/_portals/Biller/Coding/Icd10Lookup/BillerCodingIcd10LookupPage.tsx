// Biller portal › Coding › Icd10 Lookup · route /dashboard/coding/icd10
// Page: Look up ICD-10-CM diagnosis codes (and HCPCS Level II) in the official code files loaded into MedSync, then add a code to a visit.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Copy, Plus, Search } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField from "@/app/components/ui/TextField";
import {
  getCodingSummary,
  getEncounter,
  listEncounters,
  searchCodes,
  setEncounterDiagnoses,
  type CodeMatch,
  type CodeSetSystem,
  type EncounterSummary,
} from "@/app/lib/api-client";
import { copyText } from "@/app/lib/clipboard";
import { formatDateTime } from "@/app/lib/labels";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const SOURCES: Record<string, string> = {
  ICD10CM: "ICD-10-CM code set published by CMS and the CDC (National Center for Health Statistics)",
  HCPCS: "HCPCS Level II code set published by CMS",
};

/**
 * Look up ICD-10-CM diagnosis codes (and HCPCS Level II) in the official code files loaded into
 * MedSync, then add a code to a visit. A claim takes its diagnoses from its visit.
 */
export default function CodeLookupPage() {
  const [system, setSystem] = useState<CodeSetSystem>("ICD10CM");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ key: string; rows: CodeMatch[] } | null>(null);
  const [error, setError] = useState("");
  const [versions, setVersions] = useState<Array<{ system: string; version: string; codes: number }>>([]);
  const [adding, setAdding] = useState<CodeMatch | null>(null);
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    getCodingSummary().then((summary) => setVersions(summary.codeSets)).catch(() => undefined);
  }, []);

  const term = q.trim();
  const key = `${system}:${term}`;
  useEffect(() => {
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchCodes(system, term, controller.signal)
        .then((rows) => setResults({ key: `${system}:${term}`, rows }))
        .catch((searchError: unknown) => {
          if (!controller.signal.aborted) setError(searchError instanceof Error ? searchError.message : "The search didn't work.");
        });
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [system, term]);

  const current = results?.key === key ? results.rows : null;
  const version = versions.find((row) => row.system === system);

  return (
    <>
      <PageHeader
        eyebrow="Medical coding"
        title={system === "ICD10CM" ? "ICD-10 Lookup" : "HCPCS Lookup"}
        description="Search the official code set by code or by words. Choose the code the doctor's note supports; MedSync never picks one for you."
      />
      {notice && <div className="mb-4"><Alert tone="success">{notice}</Alert></div>}
      <Card
        title="Search"
        description={version ? `${SOURCES[system]}, version ${version.version} (${version.codes.toLocaleString()} codes).` : SOURCES[system]}
        actions={<SegmentedTabs label="Code set" value={system} onChange={(value) => { setSystem(value); setResults(null); }} options={[{ key: "ICD10CM", label: "ICD-10-CM" }, { key: "HCPCS", label: "HCPCS" }]} />}
      >
        <div className="relative">
          <TextField
            label="Code or words"
            placeholder={system === "ICD10CM" ? "E11.9, or type 2 diabetes" : "J1100, or dexamethasone"}
            value={q}
            maxLength={80}
            autoComplete="off"
            onChange={(event) => { setError(""); setQ(event.target.value); }}
          />
          <Search className="pointer-events-none absolute right-3 top-10 size-4 text-ink-muted" aria-hidden="true" />
        </div>
        {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
        <div className="mt-4">
          {term.length < 2 ? (
            <p className="text-sm text-ink-muted">Type at least 2 characters.</p>
          ) : !current ? (
            <div className="flex justify-center py-6 text-brand-blue"><Spinner label="Searching" /></div>
          ) : !current.length ? (
            <p className="text-sm text-ink-muted">No codes found. Try other words, or fewer of them.</p>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line" data-code-results>
              {current.map((row) => (
                <li key={row.code} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0">
                    <p><span className="font-mono font-semibold text-ink">{row.display}</span> <span className="text-ink">{row.description}</span></p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {row.billable ? <StatusBadge tone="success">Billable</StatusBadge> : <StatusBadge tone="warning">Header: choose a more specific code</StatusBadge>}
                      {row.terminated && <StatusBadge tone="danger">No longer valid</StatusBadge>}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" aria-hidden="true" />} onClick={async () => setCopied((await copyText(row.display)) ? row.code : "")}>{copied === row.code ? "Copied" : "Copy"}</Button>
                    {system === "ICD10CM" && (
                      <Button size="sm" variant="secondary" icon={<Plus className="size-3.5" aria-hidden="true" />} disabled={!row.billable || row.terminated} onClick={() => setAdding(row)}>Add to a visit</Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
      {adding && (
        <AddToVisitDialog
          code={adding}
          onClose={() => setAdding(null)}
          onDone={(text) => {
            setAdding(null);
            setNotice(text);
          }}
        />
      )}
    </>
  );
}

function AddToVisitDialog({ code, onClose, onDone }: { code: CodeMatch; onClose: () => void; onDone: (notice: string) => void }) {
  const [visits, setVisits] = useState<EncounterSummary[] | null>(null);
  const [chosen, setChosen] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listEncounters({ codingStatus: ["READY_FOR_CODING", "IN_REVIEW", "QUERY_OPEN"], limit: 50 })
      .then((rows) => !cancelled && setVisits(rows))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Visits couldn't be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    setSaving(true);
    setError("");
    try {
      const encounter = await getEncounter(chosen);
      if (!encounter.can.editCodes) throw new Error("You can't change this visit's codes right now. Open it and start the coding review first.");
      if (encounter.diagnoses.some((row) => row.code === code.code)) throw new Error(`${code.display} is already on this visit.`);
      if (encounter.diagnoses.length >= 12) throw new Error("This visit already has 12 diagnoses, the most a claim holds.");
      await setEncounterDiagnoses(encounter.id, [...encounter.diagnoses.map((row) => ({ code: row.code })), { code: code.code }]);
      onDone(`${code.display} was added to ${encounter.patient.firstName} ${encounter.patient.lastName}'s visit as diagnosis ${encounter.diagnoses.length + 1}.`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The code couldn't be added.");
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title={`Add ${code.display} to a visit`}
      description={code.description}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={saving} disabled={!chosen} onClick={() => void save()}>Add diagnosis</Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        {error && <Alert tone="error">{error}</Alert>}
        <p className="text-ink-muted">Visits waiting for coding. It&apos;s added at the end of the visit&apos;s list; reorder it on the visit page.</p>
        {!visits ? <div className="flex justify-center py-6 text-brand-blue"><Spinner label="Loading visits" /></div> : !visits.length ? (
          <p className="text-ink-muted">No visits are waiting for coding. <Link href="/dashboard/coding" className="font-semibold text-brand-blue">Open the coding queue</Link></p>
        ) : (
          <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line">
            {visits.map((visit) => (
              <li key={visit.id}>
                <label className={`flex cursor-pointer items-start gap-3 px-3 py-2 ${chosen === visit.id ? "bg-brand-blue/10" : "hover:bg-surface-muted"}`}>
                  <input type="radio" name="visit" className="mt-1" checked={chosen === visit.id} onChange={() => setChosen(visit.id)} />
                  <span>
                    <span className="font-semibold text-ink">{visit.patient.firstName} {visit.patient.lastName}</span>
                    <span className="block text-xs text-ink-muted">{formatDateTime(visit.serviceAt)} · {visit.provider.fullName} · {visit.diagnosisCount} diagnos{visit.diagnosisCount === 1 ? "is" : "es"}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
