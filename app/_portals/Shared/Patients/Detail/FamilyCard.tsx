// Shared by several portals › Patients › Detail
// Part of this tab: Family members linked to this patient.
"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import { listPatientsFromApi, type ApiPatientRecord } from "@/app/lib/api-client";
import { addFamilyMember, listFamily, removeFamilyLink, updateFamilyLink, type FamilyLink } from "@/app/lib/clinical-client";
import { formatDate } from "@/app/lib/labels";

type Relationships = Array<{ code: string; label: string }>;

/**
 * Family members linked to this patient. A guardian with portal access can see
 * and book the member's visits from their own portal account.
 */
export default function FamilyCard({ patientId, lastName, canEdit }: { patientId: string; lastName: string; canEdit: boolean }) {
  const [links, setLinks] = useState<FamilyLink[] | null>(null);
  const [relationships, setRelationships] = useState<Relationships>([]);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listFamily(patientId)
      .then((result) => {
        if (cancelled) return;
        setLinks(result.links);
        setRelationships(result.relationships);
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Family could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [patientId, reload]);

  async function change(id: string, action: () => Promise<unknown>) {
    setBusy(id);
    setError("");
    try {
      await action();
      setReload((value) => value + 1);
    } catch (changeError) {
      setError(changeError instanceof Error ? changeError.message : "The family link could not be changed.");
    } finally {
      setBusy(null);
    }
  }

  const members = links?.filter((link) => link.direction === "member") ?? [];
  const guardians = links?.filter((link) => link.direction === "guardian") ?? [];

  return (
    <Card
      title="Family"
      description="Link children, partners or other dependants. With portal access, this patient can book and see their visits."
      actions={canEdit ? <Button size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setAdding(true)}>Add family member</Button> : undefined}
    >
      {error && <div className="mb-3"><Alert tone="error">{error}</Alert></div>}
      {links && !links.length && <p className="text-sm text-ink-muted">No family members linked.</p>}
      {guardians.length > 0 && (
        <ul className="mb-3 space-y-2">
          {guardians.map((link) => (
            <li key={link.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-muted px-3 py-2 text-sm">
              <span className="text-ink">
                Managed by <Link href={`/dashboard/patients/${link.other.id}`} className="font-semibold text-brand-blue hover:text-teal">{link.other.name}</Link>
                <span className="text-ink-muted"> · this patient is their {link.relationshipLabel.toLowerCase()}{link.portalAccess ? " · portal access" : ""}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {members.length > 0 && (
        <ul className="divide-y divide-line">
          {members.map((link) => (
            <li key={link.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
              <div>
                <Link href={`/dashboard/patients/${link.other.id}`} className="font-semibold text-brand-blue hover:text-teal">{link.other.name}</Link>
                <span className="text-ink-muted">
                  {" "}· {link.relationshipLabel}
                  {link.other.dateOfBirth ? ` · born ${formatDate(link.other.dateOfBirth, { utc: true })}` : ""}
                  {link.other.status !== "ACTIVE" ? " · inactive" : ""}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <Toggle
                  label="Portal access"
                  checked={link.portalAccess}
                  disabled={!canEdit || busy === link.id}
                  onChange={(on) => void change(link.id, () => updateFamilyLink(link.id, { portalAccess: on }))}
                />
                {canEdit && (
                  <button
                    type="button"
                    aria-label={`Unlink ${link.other.name}`}
                    disabled={busy === link.id}
                    className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted hover:text-red-600"
                    onClick={() => void change(link.id, () => removeFamilyLink(link.id))}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <AddFamilyDialog
          patientId={patientId}
          lastName={lastName}
          relationships={relationships}
          linkedIds={(links ?? []).map((link) => link.other.id)}
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            setReload((value) => value + 1);
          }}
        />
      )}
    </Card>
  );
}

function AddFamilyDialog({
  patientId,
  lastName,
  relationships,
  linkedIds,
  onClose,
  onAdded,
}: {
  patientId: string;
  lastName: string;
  relationships: Relationships;
  linkedIds: string[];
  onClose: () => void;
  onAdded: () => void;
}) {
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [relationship, setRelationship] = useState("CHILD");
  const [portalAccess, setPortalAccess] = useState(true);
  const [member, setMember] = useState({ firstName: "", lastName, dateOfBirth: "", sex: "" });
  const [patients, setPatients] = useState<ApiPatientRecord[] | null>(null);
  const [query, setQuery] = useState("");
  const [memberId, setMemberId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (mode !== "existing" || patients) return;
    let cancelled = false;
    listPatientsFromApi()
      .then((rows) => !cancelled && setPatients(rows))
      .catch(() => !cancelled && setPatients([]));
    return () => {
      cancelled = true;
    };
  }, [mode, patients]);

  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (patients ?? [])
      .filter((row) => row.id !== patientId && !linkedIds.includes(row.id))
      .filter((row) => !term || `${row.firstName} ${row.lastName}`.toLowerCase().includes(term))
      .slice(0, 50);
  }, [patients, query, patientId, linkedIds]);

  async function submit() {
    setError("");
    if (mode === "new" && !member.firstName.trim()) return setError("Enter the family member's first name.");
    if (mode === "existing" && !memberId) return setError("Choose the patient to link.");
    setBusy(true);
    try {
      await addFamilyMember(patientId, {
        relationship,
        portalAccess,
        ...(mode === "existing"
          ? { memberId }
          : { newMember: { firstName: member.firstName.trim(), lastName: member.lastName.trim() || undefined, dateOfBirth: member.dateOfBirth || undefined, sex: member.sex || undefined } }),
      });
      onAdded();
    } catch (addError) {
      setError(addError instanceof Error ? addError.message : "The family member could not be added.");
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Add family member"
      description="A new family member gets their own patient record with this household's address and phone, and this patient as emergency contact."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button loading={busy} onClick={() => void submit()}>{mode === "new" ? "Create and link" : "Link patient"}</Button>
        </>
      }
    >
      <SegmentedTabs
        label="New or existing patient"
        value={mode}
        options={[{ key: "new", label: "New patient" }, { key: "existing", label: "Existing patient" }]}
        onChange={setMode}
      />
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {mode === "new" ? (
          <>
            <TextField label="First name" maxLength={80} value={member.firstName} onChange={(event) => setMember({ ...member, firstName: event.target.value })} required />
            <TextField label="Last name" maxLength={80} value={member.lastName} onChange={(event) => setMember({ ...member, lastName: event.target.value })} />
            <TextField label="Date of birth" type="date" value={member.dateOfBirth} onChange={(event) => setMember({ ...member, dateOfBirth: event.target.value })} />
            <div>
              <label htmlFor="family-sex" className="mb-1.5 block text-sm font-semibold text-ink">Sex</label>
              <select id="family-sex" className={fieldControlClass} value={member.sex} onChange={(event) => setMember({ ...member, sex: event.target.value })}>
                <option value="">Not recorded</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </>
        ) : (
          <div className="sm:col-span-2">
            <TextField label="Search patients" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name" />
            <ul className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-line" role="listbox" aria-label="Patients">
              {!patients && <li className="px-3 py-2 text-sm text-ink-muted">Loading…</li>}
              {patients && !matches.length && <li className="px-3 py-2 text-sm text-ink-muted">No matching patients.</li>}
              {matches.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={row.id === memberId}
                    onClick={() => setMemberId(row.id)}
                    className={`w-full px-3 py-2 text-left text-sm ${row.id === memberId ? "bg-brand-blue/10 font-semibold text-ink" : "text-ink hover:bg-surface-muted"}`}
                  >
                    {row.firstName} {row.lastName}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <label htmlFor="family-relationship" className="mb-1.5 block text-sm font-semibold text-ink">They are this patient&apos;s</label>
          <select id="family-relationship" className={fieldControlClass} value={relationship} onChange={(event) => setRelationship(event.target.value)}>
            {relationships.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
          </select>
        </div>
        <div className="self-end">
          <Toggle label="Portal access" description="This patient can book and see their visits." checked={portalAccess} onChange={setPortalAccess} />
        </div>
      </div>
      {error && <div className="mt-4"><Alert tone="error">{error}</Alert></div>}
    </Dialog>
  );
}
