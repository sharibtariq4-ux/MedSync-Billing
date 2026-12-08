// Biller portal › Prior Authorizations · route /dashboard/billing/prior-auths
// Page: Prior authorizations: request, track the payer's decision, and watch dates and visits.
"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge, { type StatusTone } from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { listPatientsFromApi, type ApiPatientRecord } from "@/app/lib/api-client";
import {
  createPriorAuth,
  listPriorAuths,
  updatePriorAuth,
  type PriorAuthInput,
  type PriorAuthorization,
  type PriorAuthStatus,
} from "@/app/lib/billing-edi-client";
import { formatDate } from "@/app/lib/labels";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const message = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);
const STATUS: Record<PriorAuthStatus, { label: string; tone: StatusTone }> = {
  REQUESTED: { label: "Requested", tone: "pending" },
  APPROVED: { label: "Approved", tone: "success" },
  DENIED: { label: "Denied", tone: "danger" },
  EXPIRED: { label: "Expired", tone: "neutral" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};
const FILTERS: Array<{ value: "" | PriorAuthStatus; label: string }> = [
  { value: "", label: "All" },
  { value: "REQUESTED", label: "Requested" },
  { value: "APPROVED", label: "Approved" },
  { value: "DENIED", label: "Denied" },
];

/**
 * Prior authorizations: request, track the payer's decision, and watch dates and visits.
 * Approved numbers are put on claims automatically when the visit and service match.
 */
export default function PriorAuthsPage() {
  const [auths, setAuths] = useState<PriorAuthorization[] | null>(null);
  const [filter, setFilter] = useState<"" | PriorAuthStatus>("");
  const [editing, setEditing] = useState<PriorAuthorization | "new" | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setAuths(await listPriorAuths(filter ? { status: filter } : {}));
    } catch (loadError) {
      setError(message(loadError, "Prior authorizations could not be loaded."));
    }
  }, [filter]);

  useEffect(() => {
    let cancelled = false;
    listPriorAuths(filter ? { status: filter } : {})
      .then((result) => !cancelled && setAuths(result))
      .catch((loadError: unknown) => !cancelled && setError(message(loadError, "Prior authorizations could not be loaded.")));
    return () => {
      cancelled = true;
    };
  }, [filter]);

  const attention = auths?.filter((auth) => auth.alerts.length || auth.status === "REQUESTED").length ?? 0;

  return (
    <>
      <PageHeader
        eyebrow="Claims & Denials"
        title="Prior authorizations"
        description="Track authorizations from request to decision. Approved numbers are added to matching claims automatically."
        actions={<Button onClick={() => setEditing("new")} icon={<Plus className="size-4" aria-hidden="true" />}>New authorization</Button>}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
        {FILTERS.map((option) => (
          <Button key={option.value} size="sm" variant={filter === option.value ? "primary" : "secondary"} onClick={() => setFilter(option.value)}>
            {option.label}
          </Button>
        ))}
        {attention > 0 && <span className="text-sm text-ink-muted">{attention} need attention</span>}
      </div>

      <Card>
        {!auths ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div>
        ) : !auths.length ? (
          <p className="text-sm text-ink-muted">No prior authorizations{filter ? " with this status" : ""}.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-200 text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                  <th className="py-2 pr-3">Patient</th>
                  <th className="py-2 pr-3">Payer</th>
                  <th className="py-2 pr-3">Number</th>
                  <th className="py-2 pr-3">Services</th>
                  <th className="py-2 pr-3">Valid</th>
                  <th className="py-2 pr-3">Visits</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {auths.map((auth) => (
                  <tr key={auth.id} className="cursor-pointer align-top hover:bg-surface-muted" onClick={() => setEditing(auth)}>
                    <td className="py-3 pr-3">
                      <Link href={`/dashboard/patients/${auth.patient.id}`} onClick={(event) => event.stopPropagation()} className="font-semibold text-ink hover:text-brand-blue">
                        {auth.patient.firstName} {auth.patient.lastName}
                      </Link>
                    </td>
                    <td className="py-3 pr-3 text-ink">{auth.payerName}</td>
                    <td className="py-3 pr-3 font-mono text-ink">{auth.authNumber ?? "—"}</td>
                    <td className="py-3 pr-3 font-mono text-xs text-ink">{auth.serviceCodes.join(", ") || "Any"}</td>
                    <td className="py-3 pr-3 text-ink">{auth.startDate || auth.endDate ? `${formatDate(auth.startDate, { utc: true })} – ${formatDate(auth.endDate, { utc: true })}` : "—"}</td>
                    <td className="py-3 pr-3 text-ink">{auth.visitsAuthorized !== null ? `${auth.visitsUsed} of ${auth.visitsAuthorized}` : `${auth.visitsUsed} used`}</td>
                    <td className="py-3">
                      <StatusBadge tone={STATUS[auth.status].tone}>{STATUS[auth.status].label}</StatusBadge>
                      {auth.alerts.map((alert) => <p key={alert} className="mt-1 text-xs font-semibold text-amber-700 dark:text-amber-300">{alert}</p>)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editing && (
        <AuthDialog
          auth={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
    </>
  );
}

function AuthDialog({ auth, onClose, onSaved }: { auth: PriorAuthorization | null; onClose: () => void; onSaved: () => void }) {
  const [patients, setPatients] = useState<ApiPatientRecord[]>([]);
  const [search, setSearch] = useState("");
  const [patientId, setPatientId] = useState(auth?.patientId ?? "");
  const [form, setForm] = useState({
    payerName: auth?.payerName ?? "",
    authNumber: auth?.authNumber ?? "",
    status: (auth?.status === "EXPIRED" ? "APPROVED" : auth?.status ?? "REQUESTED") as PriorAuthStatus,
    serviceCodes: auth?.serviceCodes.join(", ") ?? "",
    diagnosisCodes: auth?.diagnosisCodes.join(", ") ?? "",
    visitsAuthorized: auth?.visitsAuthorized?.toString() ?? "",
    startDate: auth?.startDate?.slice(0, 10) ?? "",
    endDate: auth?.endDate?.slice(0, 10) ?? "",
    notes: auth?.notes ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));

  useEffect(() => {
    if (auth) return;
    let cancelled = false;
    listPatientsFromApi()
      .then((result) => !cancelled && setPatients(result))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [auth]);

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    return patients.filter((patient) => !term || `${patient.firstName} ${patient.lastName}`.toLowerCase().includes(term)).slice(0, 8);
  }, [patients, search]);
  const chosen = patients.find((patient) => patient.id === patientId);

  async function save() {
    setSaving(true);
    setError("");
    const list = (value: string) => value.split(/[\s,]+/).map((code) => code.trim()).filter(Boolean);
    const input: PriorAuthInput = {
      payerName: form.payerName.trim() || undefined,
      authNumber: form.authNumber.trim() || null,
      status: form.status,
      serviceCodes: list(form.serviceCodes),
      diagnosisCodes: list(form.diagnosisCodes),
      visitsAuthorized: form.visitsAuthorized ? Number(form.visitsAuthorized) : null,
      startDate: form.startDate || null,
      endDate: form.endDate || null,
      notes: form.notes.trim() || null,
    };
    try {
      if (auth) await updatePriorAuth(auth.id, input);
      else await createPriorAuth({ ...input, patientId });
      onSaved();
    } catch (saveError) {
      setError(message(saveError, "The authorization could not be saved."));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      size="lg"
      title={auth ? `Authorization for ${auth.patient.firstName} ${auth.patient.lastName}` : "New prior authorization"}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving} loadingLabel="Saving…" disabled={!auth && !patientId}>Save</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        {!auth && (
          <div>
            <TextField label="Patient" placeholder="Search by name" value={search} onChange={(event) => setSearch(event.target.value)} />
            <ul className="mt-2 max-h-40 divide-y divide-line overflow-y-auto rounded-xl border border-line">
              {matches.map((patient) => (
                <li key={patient.id}>
                  <button
                    type="button"
                    className={`w-full px-3 py-2 text-left text-sm hover:bg-surface-muted ${patient.id === patientId ? "bg-brand-blue/10 font-semibold" : ""}`}
                    onClick={() => {
                      setPatientId(patient.id);
                      if (!form.payerName && patient.policies[0]) set("payerName", patient.policies[0].payerName);
                    }}
                  >
                    {patient.firstName} {patient.lastName}
                    <span className="ml-2 text-xs text-ink-muted">{patient.policies.map((policy) => policy.payerName).join(", ") || "No insurance"}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-ink">Payer</span>
            {chosen && chosen.policies.length > 0 ? (
              <select className={fieldControlClass} value={form.payerName} onChange={(event) => set("payerName", event.target.value)}>
                {chosen.policies.map((policy) => <option key={policy.payerName} value={policy.payerName}>{policy.payerName}</option>)}
              </select>
            ) : (
              <input className={fieldControlClass} value={form.payerName} maxLength={120} onChange={(event) => set("payerName", event.target.value)} />
            )}
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-ink">Status</span>
            <select className={fieldControlClass} value={form.status} onChange={(event) => set("status", event.target.value)}>
              {(["REQUESTED", "APPROVED", "DENIED", "CANCELLED"] as PriorAuthStatus[]).map((status) => <option key={status} value={status}>{STATUS[status].label}</option>)}
            </select>
          </label>
          <TextField label="Authorization number" hint="Required once approved." value={form.authNumber} maxLength={50} onChange={(event) => set("authNumber", event.target.value)} />
          <TextField label="Visits authorized" type="number" min={1} max={999} value={form.visitsAuthorized} onChange={(event) => set("visitsAuthorized", event.target.value)} />
          <TextField label="Service codes (CPT/HCPCS)" hint="Separate with commas. Empty covers any service." value={form.serviceCodes} onChange={(event) => set("serviceCodes", event.target.value)} />
          <TextField label="Diagnosis codes" value={form.diagnosisCodes} onChange={(event) => set("diagnosisCodes", event.target.value)} />
          <TextField label="Valid from" type="date" value={form.startDate} onChange={(event) => set("startDate", event.target.value)} />
          <TextField label="Valid until" type="date" value={form.endDate} onChange={(event) => set("endDate", event.target.value)} />
        </div>
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-ink">Notes</span>
          <textarea className={`${fieldControlClass} resize-y`} rows={3} maxLength={1000} value={form.notes} onChange={(event) => set("notes", event.target.value)} placeholder="Reference numbers, who you spoke to, clinicals sent…" />
        </label>
      </div>
    </Dialog>
  );
}
