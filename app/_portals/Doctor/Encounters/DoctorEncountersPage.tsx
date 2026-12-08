// Doctor portal › Encounters · route /dashboard/encounters
// Page: The "Encounters & Notes" page. Document visits, add diagnoses and services, and sign.
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import EmptyState from "@/app/components/ui/EmptyState";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import Spinner from "@/app/components/ui/Spinner";
import { fieldControlClass } from "@/app/components/ui/TextField";
import {
  getDocumentationAttention,
  listEncounters,
  listPatientsFromApi,
  startEncounter,
  type ApiPatientRecord,
  type DocumentationAttention,
  type EncounterStatus,
  type EncounterSummary,
} from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { VISIT_TYPE_LABEL } from "@/app/lib/labels";
import { formatDateTimeIn } from "@/app/lib/zoned-time";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import EncounterTable from "@/app/_portals/Doctor/Encounters/EncounterTable";

type Filter = "all" | "drafts" | "signed" | "cosign";
const FILTERS: Array<{ key: Filter; label: string; status?: EncounterStatus[] }> = [
  { key: "all", label: "All" },
  { key: "drafts", label: "Drafts", status: ["OPEN"] },
  { key: "signed", label: "Signed", status: ["SIGNED", "AMENDED"] },
  { key: "cosign", label: "To co-sign" },
];

export default function EncountersPage() {
  const { user } = useAuth();
  const router = useRouter();
  const timeZone = user.organization.timezone;
  const [filter, setFilter] = useState<Filter>("all");
  const [encounters, setEncounters] = useState<EncounterSummary[] | null>(null);
  const [attention, setAttention] = useState<DocumentationAttention | null>(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState<string | null>(null);
  const [startError, setStartError] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const status = FILTERS.find((item) => item.key === filter)?.status;
    listEncounters(filter === "cosign" ? { awaitingMyCosign: true } : { mine: true, status })
      .then((rows) => !cancelled && setEncounters(rows))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Encounters could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [filter]);

  useEffect(() => {
    let cancelled = false;
    getDocumentationAttention()
      .then((result) => !cancelled && setAttention(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Documentation alerts could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  async function startFromVisit(appointmentId: string) {
    setStarting(appointmentId);
    setStartError("");
    try {
      const encounter = await startEncounter({ appointmentId });
      router.push(`/dashboard/encounters/${encounter.id}`);
    } catch (actionError) {
      setStartError(actionError instanceof Error ? actionError.message : "The encounter could not be started.");
      setStarting(null);
    }
  }

  const alerts = attention ? attention.undocumentedVisits.length + attention.drafts.filter((draft) => draft.late).length + attention.openQueries.length : 0;

  return (
    <>
      <PageHeader
        eyebrow="Clinical"
        title="Encounters & Notes"
        description="Document visits, add diagnoses and services, and sign. Signed encounters go to billing for coding."
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>Unscheduled encounter</Button>}
      />

      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}

      {attention && alerts > 0 && (
        <div className="mb-6 grid gap-6 lg:grid-cols-3">
          {attention.undocumentedVisits.length > 0 && (
            <Card title="Visits without a note" description="Checked in or completed in the last 30 days.">
              <ul className="space-y-3">
                {attention.undocumentedVisits.map((visit) => (
                  <li key={visit.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0">
                      <span className="block font-semibold text-ink">{visit.patient.firstName} {visit.patient.lastName}</span>
                      <span className="block text-xs text-ink-muted">{formatDateTimeIn(visit.startsAt, timeZone)} · {VISIT_TYPE_LABEL[visit.visitType]}</span>
                    </span>
                    <Button size="sm" loading={starting === visit.id} disabled={starting !== null} onClick={() => void startFromVisit(visit.id)}>
                      Start note
                    </Button>
                  </li>
                ))}
              </ul>
              {startError && <div className="mt-3"><Alert tone="error">{startError}</Alert></div>}
            </Card>
          )}
          {attention.drafts.some((draft) => draft.late) && (
            <Card title="Unsigned for over 24 hours">
              <ul className="space-y-3">
                {attention.drafts.filter((draft) => draft.late).map((draft) => (
                  <li key={draft.id} className="text-sm">
                    <Link href={`/dashboard/encounters/${draft.id}`} className="font-semibold text-ink hover:text-brand-blue">
                      {draft.patient.firstName} {draft.patient.lastName}
                    </Link>
                    <span className="block text-xs text-ink-muted">{formatDateTimeIn(draft.serviceAt, timeZone)}{draft.chiefComplaint ? ` · ${draft.chiefComplaint}` : ""}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {attention.openQueries.length > 0 && (
            <Card title="Questions from billing">
              <ul className="space-y-3">
                {attention.openQueries.map((query) => (
                  <li key={query.id} className="text-sm">
                    <Link href={`/dashboard/encounters/${query.encounter.id}`} className="font-semibold text-ink hover:text-brand-blue">
                      {query.encounter.patient.firstName} {query.encounter.patient.lastName}
                    </Link>
                    <span className="block line-clamp-2 text-xs text-ink-muted">{query.question}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      <Card
        title="My encounters"
        actions={
          <SegmentedTabs
            label="Filter encounters"
            value={filter}
            options={FILTERS}
            onChange={(next) => {
              setEncounters(null);
              setFilter(next);
            }}
          />
        }
      >
        {!encounters ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading encounters" /></div>
        ) : !encounters.length ? (
          <EmptyState
            title={filter === "drafts" ? "No drafts" : filter === "cosign" ? "Nothing to co-sign" : "No encounters yet"}
            description={filter === "cosign" ? "Notes colleagues ask you to co-sign appear here." : "Start a note from a checked-in visit on your schedule, or from the list above."}
          />
        ) : (
          <EncounterTable rows={encounters} timeZone={timeZone} />
        )}
        {encounters && (
          <LoadOlder
            key={filter}
            rows={encounters}
            load={(after) => listEncounters({ ...(filter === "cosign" ? { awaitingMyCosign: true } : { mine: true, status: FILTERS.find((item) => item.key === filter)?.status }), after })}
            onLoaded={setEncounters}
          />
        )}
      </Card>

      {creating && <UnscheduledDialog onClose={() => setCreating(false)} onCreated={(id) => router.push(`/dashboard/encounters/${id}`)} />}
    </>
  );
}

function UnscheduledDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [patients, setPatients] = useState<ApiPatientRecord[] | null>(null);
  const [query, setQuery] = useState("");
  const [patientId, setPatientId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listPatientsFromApi()
      .then((rows) => !cancelled && setPatients(rows.filter((row) => row.status === "ACTIVE")))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Patients could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (patients ?? []).filter((patient) => !term || `${patient.firstName} ${patient.lastName}`.toLowerCase().includes(term)).slice(0, 100);
  }, [patients, query]);

  async function create() {
    if (!patientId) return setError("Choose a patient.");
    setPending(true);
    setError("");
    try {
      onCreated((await startEncounter({ patientId })).id);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "The encounter could not be started.");
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Unscheduled encounter"
      description="For care given outside a booked visit, such as a phone consultation. Visits on your schedule should be started from the visit."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={() => void create()}>Start encounter</Button>
        </>
      }
    >
      <label htmlFor="encounter-patient-search" className="mb-1.5 block text-sm font-semibold text-ink">Patient</label>
      <input id="encounter-patient-search" data-autofocus className={fieldControlClass} placeholder="Search by name" value={query} onChange={(event) => setQuery(event.target.value)} />
      <select aria-label="Choose patient" size={6} className={`${fieldControlClass} mt-2`} value={patientId} onChange={(event) => setPatientId(event.target.value)}>
        {!patients && <option disabled>Loading…</option>}
        {matches.map((patient) => (
          <option key={patient.id} value={patient.id}>{patient.firstName} {patient.lastName}</option>
        ))}
      </select>
      {error && <p role="alert" className="mt-2 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}
