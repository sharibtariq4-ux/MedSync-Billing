// Biller portal › Claims › Detail
// Part of this tab: Which claim form the claim is billed on.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Plus, Printer, Trash2 } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import { fieldControlClass } from "@/app/components/ui/TextField";
import type { Claim, ClaimType, InstitutionalDetails } from "@/app/lib/api-client";
import { getInstitutionalCodes, setClaimType, type InstitutionalCodes } from "@/app/lib/billing-edi-client";
import { formatDate } from "@/app/lib/labels";

type Draft = Omit<Required<InstitutionalDetails>, "reasonForVisit" | "conditionCodes" | "operatingProvider"> & {
  reasonForVisit: string;
  conditionCodes: string;
  operatingName: string;
  operatingNpi: string;
};

const INPATIENT = ["11", "12", "18", "21", "22", "41", "42", "61", "62", "65", "66", "86"];

function toDraft(claim: Claim): Draft {
  const day = claim.serviceDate.slice(0, 10);
  const saved = claim.institutional;
  return {
    facilityCode: saved?.facilityCode ?? "13",
    statementFrom: saved?.statementFrom ?? day,
    statementTo: saved?.statementTo ?? day,
    admissionDate: saved?.admissionDate ?? "",
    admissionHour: saved?.admissionHour ?? "",
    dischargeHour: saved?.dischargeHour ?? "",
    admissionType: saved?.admissionType ?? "",
    admissionSource: saved?.admissionSource ?? "",
    patientStatus: saved?.patientStatus ?? "01",
    admittingDiagnosis: saved?.admittingDiagnosis ?? "",
    reasonForVisit: (saved?.reasonForVisit ?? []).join(", "),
    conditionCodes: (saved?.conditionCodes ?? []).join(", "),
    occurrenceCodes: saved?.occurrenceCodes ?? [],
    valueCodes: saved?.valueCodes ?? [],
    drg: saved?.drg ?? "",
    procedures: saved?.procedures ?? [],
    occurrenceSpans: saved?.occurrenceSpans ?? [],
    presentOnAdmission: saved?.presentOnAdmission ?? {},
    operatingName: saved?.operatingProvider?.name ?? "",
    operatingNpi: saved?.operatingProvider?.npi ?? "",
  };
}

const list = (value: string) => value.split(/[,\s]+/).map((item) => item.trim()).filter(Boolean);

/**
 * Which claim form the claim is billed on. Facilities (rural health clinics, FQHCs,
 * hospital outpatient departments) bill on the UB-04 / 837I with revenue codes and
 * the extra details below; practices bill on the CMS-1500 / 837P.
 */
export function InstitutionalCard({ claim, onChange }: { claim: Claim; onChange: (claim: Claim) => void }) {
  const editable = claim.can.editLines;
  const institutional = claim.claimType === "INSTITUTIONAL";
  const [codes, setCodes] = useState<InstitutionalCodes | null>(null);
  const [draft, setDraft] = useState<Draft>(() => toDraft(claim));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inpatient = INPATIENT.includes(draft.facilityCode);
  const initial = JSON.stringify(toDraft(claim));
  const dirty = JSON.stringify(draft) !== initial;

  useEffect(() => {
    let cancelled = false;
    getInstitutionalCodes()
      .then((result) => !cancelled && setCodes(result))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const update = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));

  async function save(claimType: ClaimType) {
    setBusy(true);
    setError("");
    try {
      const input =
        claimType === "PROFESSIONAL"
          ? { claimType }
          : {
              claimType,
              facilityCode: draft.facilityCode,
              statementFrom: draft.statementFrom,
              statementTo: draft.statementTo,
              admissionDate: draft.admissionDate || null,
              admissionHour: draft.admissionHour || null,
              dischargeHour: draft.dischargeHour || null,
              admissionType: draft.admissionType || null,
              admissionSource: draft.admissionSource || null,
              patientStatus: draft.patientStatus,
              admittingDiagnosis: draft.admittingDiagnosis || null,
              reasonForVisit: list(draft.reasonForVisit),
              conditionCodes: list(draft.conditionCodes.toUpperCase()),
              occurrenceCodes: draft.occurrenceCodes.filter((row) => row.code || row.date),
              valueCodes: draft.valueCodes.filter((row) => row.code || row.amount).map((row) => ({ code: row.code, amount: Number(row.amount) })),
              drg: draft.drg || null,
              procedures: draft.procedures.filter((row) => row.code || row.date),
              occurrenceSpans: draft.occurrenceSpans.filter((row) => row.code || row.from || row.to),
              presentOnAdmission: draft.presentOnAdmission,
              operatingProvider: draft.operatingName.trim() ? { name: draft.operatingName.trim(), npi: draft.operatingNpi } : null,
            };
      const updated = await setClaimType(claim.id, input);
      onChange(updated);
      setDraft(toDraft(updated));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The claim form could not be changed.");
    } finally {
      setBusy(false);
    }
  }

  const select = (label: string, value: string, options: Record<string, string> | undefined, onPick: (value: string) => void, blank?: string) => (
    <label className="block text-xs font-semibold text-ink">
      {label}
      <select className={`${fieldControlClass} mt-1`} disabled={!editable} value={value} onChange={(event) => onPick(event.target.value)}>
        {blank !== undefined && <option value="">{blank}</option>}
        {Object.entries(options ?? {}).map(([code, text]) => <option key={code} value={code}>{code} · {text}</option>)}
        {value && options && !(value in options) && <option value={value}>{value}</option>}
      </select>
    </label>
  );

  return (
    <Card
      title="Claim form"
      description={institutional ? "Institutional claim: UB-04 on paper, 837I electronically." : "Professional claim: CMS-1500 on paper, 837P electronically."}
    >
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Claim form">
          {(["PROFESSIONAL", "INSTITUTIONAL"] as const).map((type) => (
            <button
              key={type}
              type="button"
              aria-pressed={claim.claimType === type}
              disabled={!editable || busy || claim.claimType === type}
              onClick={() => void save(type)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 transition ${
                claim.claimType === type ? "bg-brand-blue text-white ring-brand-blue" : "text-ink ring-line hover:bg-surface-muted disabled:opacity-60"
              }`}
            >
              {type === "PROFESSIONAL" ? "CMS-1500 (practice)" : "UB-04 (facility)"}
            </button>
          ))}
          {institutional && (
            <Link href={`/dashboard/billing/claims/${claim.id}/ub04`}>
              <Button size="sm" variant="secondary" icon={<Printer className="size-4" aria-hidden="true" />}>UB-04</Button>
            </Link>
          )}
        </div>
        {!institutional && editable && (
          <p className="text-xs text-ink-muted">Bill on a UB-04 if this visit was at a rural health clinic, FQHC, hospital outpatient department or other facility that bills Part A-style claims.</p>
        )}

        {institutional && claim.institutional && (
          <>
            <p className="rounded-lg bg-surface-muted px-3 py-2 text-xs text-ink">
              Type of bill <span className="font-mono font-semibold">{claim.institutional.typeOfBill}</span>
              {claim.institutional.labels.facility ? ` · ${claim.institutional.labels.facility}` : ""}
              {" · "}statement {formatDate(claim.institutional.statementFrom, { utc: true })}
              {claim.institutional.statementTo !== claim.institutional.statementFrom ? ` to ${formatDate(claim.institutional.statementTo, { utc: true })}` : ""}
            </p>
            <div className="grid gap-3">
              {select("Facility type (type of bill)", draft.facilityCode, codes?.facilityTypes, (value) => update({ facilityCode: value }))}
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-semibold text-ink">
                  Statement from
                  <input type="date" disabled={!editable} className={`${fieldControlClass} mt-1`} value={draft.statementFrom} onChange={(event) => update({ statementFrom: event.target.value })} />
                </label>
                <label className="block text-xs font-semibold text-ink">
                  Through
                  <input type="date" disabled={!editable} className={`${fieldControlClass} mt-1`} value={draft.statementTo} onChange={(event) => update({ statementTo: event.target.value })} />
                </label>
              </div>
              {select("Patient status (box 17)", draft.patientStatus, codes?.patientStatuses, (value) => update({ patientStatus: value }))}
              {select("Admission or visit type (box 14)", draft.admissionType ?? "", codes?.admissionTypes, (value) => update({ admissionType: value }), "Not given")}
              {select("Point of origin (box 15)", draft.admissionSource ?? "", codes?.admissionSources, (value) => update({ admissionSource: value }), "Not given")}
              {inpatient && (
                <div className="grid grid-cols-3 gap-2">
                  <label className="col-span-3 block text-xs font-semibold text-ink sm:col-span-1">
                    Admitted
                    <input type="date" disabled={!editable} className={`${fieldControlClass} mt-1`} value={draft.admissionDate ?? ""} onChange={(event) => update({ admissionDate: event.target.value })} />
                  </label>
                  <label className="block text-xs font-semibold text-ink">
                    Hour
                    <input disabled={!editable} inputMode="numeric" maxLength={2} placeholder="00-23" className={`${fieldControlClass} mt-1 font-mono`} value={draft.admissionHour ?? ""} onChange={(event) => update({ admissionHour: event.target.value.replace(/\D/g, "") })} />
                  </label>
                  <label className="block text-xs font-semibold text-ink">
                    Discharge hour
                    <input disabled={!editable} inputMode="numeric" maxLength={2} placeholder="00-23" className={`${fieldControlClass} mt-1 font-mono`} value={draft.dischargeHour ?? ""} onChange={(event) => update({ dischargeHour: event.target.value.replace(/\D/g, "") })} />
                  </label>
                  <label className="col-span-3 block text-xs font-semibold text-ink">
                    Admitting diagnosis (box 69)
                    <input disabled={!editable} className={`${fieldControlClass} mt-1 font-mono uppercase`} maxLength={10} placeholder="R07.9" value={draft.admittingDiagnosis ?? ""} onChange={(event) => update({ admittingDiagnosis: event.target.value })} />
                  </label>
                </div>
              )}
              {inpatient && (
                <>
                  <label className="block text-xs font-semibold text-ink">
                    DRG (box 71) <span className="font-normal text-ink-muted">· from your grouper</span>
                    <input disabled={!editable} inputMode="numeric" maxLength={3} placeholder="470" className={`${fieldControlClass} mt-1 font-mono`} value={draft.drg ?? ""} onChange={(event) => update({ drg: event.target.value.replace(/\D/g, "") })} />
                  </label>
                  <fieldset>
                    <legend className="mb-1 text-xs font-semibold text-ink">Present on admission <span className="font-normal text-ink-muted">· leave blank only for exempt codes</span></legend>
                    {!claim.diagnoses.length && <p className="text-xs text-ink-muted">The visit has no diagnoses yet.</p>}
                    <ul className="space-y-1.5">
                      {claim.diagnoses.map((diagnosis) => {
                        const key = diagnosis.code.replace(/\./g, "");
                        return (
                          <li key={key} className="flex items-center gap-2">
                            <span className="w-20 font-mono text-xs text-ink">{diagnosis.display}</span>
                            <select
                              aria-label={`Present on admission: ${diagnosis.display}`}
                              disabled={!editable}
                              className={`${fieldControlClass} min-w-0 flex-1`}
                              value={draft.presentOnAdmission[key] ?? ""}
                              onChange={(event) => {
                                const next = { ...draft.presentOnAdmission };
                                if (event.target.value) next[key] = event.target.value as "Y" | "N" | "U" | "W";
                                else delete next[key];
                                update({ presentOnAdmission: next });
                              }}
                            >
                              <option value="">Exempt or not entered</option>
                              <option value="Y">Y · Yes</option>
                              <option value="N">N · No</option>
                              <option value="U">U · Not documented</option>
                              <option value="W">W · Can&apos;t be determined</option>
                            </select>
                          </li>
                        );
                      })}
                    </ul>
                  </fieldset>
                </>
              )}
              {(inpatient || draft.procedures.length > 0) && (
                <CodeRows
                  title="ICD-10-PCS procedures (box 74), principal first"
                  editable={editable}
                  rows={draft.procedures.map((row) => ({ code: row.code, value: row.date }))}
                  valueLabel="Date"
                  valueType="date"
                  codeLength={7}
                  max={6}
                  onChange={(rows) => update({ procedures: rows.map((row) => ({ code: row.code, date: row.value })) })}
                />
              )}
              <label className="block text-xs font-semibold text-ink">
                Reason for visit diagnoses (box 70) <span className="font-normal text-ink-muted">· up to 3, needed for emergency or urgent visits</span>
                <input disabled={!editable} className={`${fieldControlClass} mt-1 font-mono uppercase`} maxLength={40} placeholder="R50.9" value={draft.reasonForVisit} onChange={(event) => update({ reasonForVisit: event.target.value })} />
              </label>
              <label className="block text-xs font-semibold text-ink">
                Condition codes (boxes 18-28) <span className="font-normal text-ink-muted">· separate with commas</span>
                <input disabled={!editable} className={`${fieldControlClass} mt-1 font-mono uppercase`} maxLength={40} placeholder="e.g. 07" value={draft.conditionCodes} onChange={(event) => update({ conditionCodes: event.target.value })} />
              </label>

              <CodeRows
                title="Occurrence codes (boxes 31-34)"
                editable={editable}
                rows={draft.occurrenceCodes.map((row) => ({ code: row.code, value: row.date }))}
                valueLabel="Date"
                valueType="date"
                max={8}
                onChange={(rows) => update({ occurrenceCodes: rows.map((row) => ({ code: row.code, date: row.value })) })}
              />
              <CodeRows
                title="Occurrence spans (boxes 35-36)"
                editable={editable}
                rows={draft.occurrenceSpans.map((row) => ({ code: row.code, value: row.from, until: row.to }))}
                valueLabel="From"
                valueType="date"
                untilLabel="Through"
                max={4}
                onChange={(rows) => update({ occurrenceSpans: rows.map((row) => ({ code: row.code, from: row.value, to: row.until ?? "" })) })}
              />
              <CodeRows
                title="Value codes (boxes 39-41)"
                editable={editable}
                rows={draft.valueCodes.map((row) => ({ code: row.code, value: String(row.amount) }))}
                valueLabel="Amount"
                valueType="number"
                max={12}
                onChange={(rows) => update({ valueCodes: rows.map((row) => ({ code: row.code, amount: row.value })) })}
              />

              <fieldset className="grid grid-cols-2 gap-2">
                <legend className="mb-1 text-xs font-semibold text-ink">Operating physician (box 77) <span className="font-normal text-ink-muted">· surgical services only</span></legend>
                <input aria-label="Operating physician name" disabled={!editable} className={fieldControlClass} maxLength={120} placeholder="Name" value={draft.operatingName} onChange={(event) => update({ operatingName: event.target.value })} />
                <input aria-label="Operating physician NPI" disabled={!editable} className={`${fieldControlClass} font-mono`} inputMode="numeric" maxLength={10} placeholder="NPI" value={draft.operatingNpi} onChange={(event) => update({ operatingNpi: event.target.value.replace(/\D/g, "") })} />
              </fieldset>
            </div>
            <p className="text-xs text-ink-muted">
              The attending physician (box 76) is the clinician on the visit. Each service line also needs a revenue code; suggestions were filled in when the claim was switched. Check them against the payer&apos;s billing guide.
            </p>
            {editable && dirty && (
              <div className="flex gap-2">
                <Button size="sm" loading={busy} onClick={() => void save("INSTITUTIONAL")}>Save and re-check</Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDraft(toDraft(claim))}>Discard</Button>
              </div>
            )}
          </>
        )}
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    </Card>
  );
}

type CodeRow = { code: string; value: string; until?: string };

function CodeRows({
  title,
  editable,
  rows,
  valueLabel,
  valueType,
  untilLabel,
  codeLength = 2,
  max,
  onChange,
}: {
  title: string;
  editable: boolean;
  rows: CodeRow[];
  valueLabel: string;
  valueType: "date" | "number";
  /** Adds a second date to each row. */
  untilLabel?: string;
  codeLength?: number;
  max: number;
  onChange: (rows: CodeRow[]) => void;
}) {
  const set = (index: number, patch: Partial<CodeRow>) => onChange(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  return (
    <div>
      <p className="mb-1 text-xs font-semibold text-ink">{title}</p>
      {!rows.length && !editable && <p className="text-xs text-ink-muted">None</p>}
      <ul className="space-y-1.5">
        {rows.map((row, index) => (
          <li key={index} className="flex flex-wrap items-center gap-2">
            <input aria-label={`${title}: code ${index + 1}`} disabled={!editable} maxLength={codeLength} placeholder="Code" className={`${fieldControlClass} font-mono uppercase ${codeLength > 2 ? "w-32" : "w-20"}`} value={row.code} onChange={(event) => set(index, { code: event.target.value.toUpperCase() })} />
            <input
              aria-label={`${title}: ${valueLabel.toLowerCase()} ${index + 1}`}
              disabled={!editable}
              type={valueType}
              min={valueType === "number" ? 0 : undefined}
              step={valueType === "number" ? 0.01 : undefined}
              className={`${fieldControlClass} min-w-0 flex-1`}
              placeholder={valueLabel}
              value={row.value}
              onChange={(event) => set(index, { value: event.target.value })}
            />
            {untilLabel && (
              <input aria-label={`${title}: ${untilLabel.toLowerCase()} ${index + 1}`} disabled={!editable} type="date" className={`${fieldControlClass} min-w-0 flex-1`} value={row.until ?? ""} onChange={(event) => set(index, { until: event.target.value })} />
            )}
            {editable && (
              <button type="button" aria-label={`Remove ${title} row ${index + 1}`} className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted hover:text-red-600" onClick={() => onChange(rows.filter((_, at) => at !== index))}>
                <Trash2 className="size-4" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {editable && rows.length < max && (
        <button type="button" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-brand-blue hover:text-teal" onClick={() => onChange([...rows, { code: "", value: "" }])}>
          <Plus className="size-3.5" aria-hidden="true" /> Add
        </button>
      )}
    </div>
  );
}
