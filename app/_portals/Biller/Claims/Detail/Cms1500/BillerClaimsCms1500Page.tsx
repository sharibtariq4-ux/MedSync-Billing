// Biller portal › Claims › Detail › Cms1500 · route /dashboard/billing/claims/[id]/cms1500
// Page: The printable CMS-1500 (professional) claim form for one claim, with a check of required boxes.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { Printer } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Spinner from "@/app/components/ui/Spinner";
import { getClaimForm, saveClaimPaperForm, type ClaimForm, type PaperForm } from "@/app/lib/billing-edi-client";

const RELATIONSHIP: Record<string, string> = { "18": "Self", "01": "Spouse", "19": "Child", G8: "Other" };
const PAYER_TYPE: Record<string, string> = {
  MEDICARE: "Medicare", MEDICAID: "Medicaid", OTHER_GOVERNMENT: "Other government", WORKERS_COMP: "Workers' comp", COMMERCIAL: "Group health plan", OTHER: "Other",
};

const mdy = (iso: string | null | undefined) => {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${m} ${d} ${y}`;
};
const cityLine = (city: string | null, region: string | null, zip: string | null) => [city, [region, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
const money = (value: string | number) => Number(value).toFixed(2);

export default function Cms1500Page() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading claim form" /></div>}>
      <Loader />
    </Suspense>
  );
}

function Loader() {
  const { id } = useParams<{ id: string }>();
  const [form, setForm] = useState<ClaimForm | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    getClaimForm(id)
      .then((result) => !cancelled && setForm(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The claim form could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);
  if (error) return <Alert tone="error" title="Claim form unavailable">{error}</Alert>;
  if (!form) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading claim form" /></div>;
  return (
    <>
      <FormEditor form={form} onSaved={setForm} />
      <Cms1500 form={form} />
    </>
  );
}

const CURRENT_QUALIFIERS: Record<string, string> = { "431": "431 Onset of current symptoms or illness", "484": "484 Last menstrual period" };
const OTHER_QUALIFIERS: Record<string, string> = {
  "454": "454 Initial treatment", "304": "304 Latest visit or consultation", "453": "453 Acute manifestation of a chronic condition", "439": "439 Accident",
  "455": "455 Last X-ray", "471": "471 Prescription", "090": "090 Report start", "091": "091 Report end", "444": "444 First visit or consultation",
};
const editorField = "h-10 w-full rounded-lg border border-line bg-surface px-2 text-sm text-ink";

/**
 * The boxes that only exist on the paper form (accidents, illness dates, work and hospital dates,
 * outside lab, resubmission, emergency lines, facility). Everything else fills in from the claim's
 * records. Checked on the server; the list shows the required boxes still empty.
 */
function FormEditor({ form, onSaved }: { form: ClaimForm; onSaved: (form: ClaimForm) => void }) {
  const [boxes, setBoxes] = useState<PaperForm>(() => ({ acceptAssignment: form.acceptAssignment, ...(form.paper ?? {}) }));
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const editable = form.editable !== false;
  const set = (patch: Partial<PaperForm>) => { setSaved(""); setBoxes((current) => ({ ...current, ...patch })); };
  const setLine = (lineNumber: number, patch: { toDate?: string; emergency?: boolean }) =>
    set({ lines: { ...(boxes.lines ?? {}), [String(lineNumber)]: { ...(boxes.lines?.[String(lineNumber)] ?? {}), ...patch } } });
  const setFacility = (patch: NonNullable<PaperForm["facility"]>) => set({ facility: { ...(boxes.facility ?? {}), ...patch } });

  async function save() {
    setSaving(true);
    setError("");
    try {
      const updated = await saveClaimPaperForm(form.id, boxes);
      onSaved(updated);
      setSaved("Saved. The form below shows your changes.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The form couldn't be saved.");
    } finally {
      setSaving(false);
    }
  }

  const problems = form.problems ?? [];
  return (
    <section className="mb-4 space-y-3 rounded-2xl border border-line bg-surface p-4 print:hidden" data-cms1500-editor>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-ink">Check and complete the form</h2>
          <p className="text-sm text-ink-muted">Most boxes fill in from the patient, insurance, provider and claim records. Change those records to change them here.</p>
        </div>
        {editable
          ? <Button variant="secondary" onClick={() => setOpen((value) => !value)}>{open ? "Hide extra boxes" : "Edit extra boxes"}</Button>
          : <span className="text-sm text-ink-muted">This claim was sent, so the form is read-only.</span>}
      </div>
      {problems.length ? (
        <Alert tone="warning" title={`${problems.length} required box${problems.length === 1 ? "" : "es"} still need${problems.length === 1 ? "s" : ""} attention`}>
          <ul className="mt-1 list-disc ps-5" data-cms1500-problems>
            {problems.map((problem, index) => <li key={`${problem.box}-${index}`}><b>Box {problem.box}:</b> {problem.message}</li>)}
          </ul>
        </Alert>
      ) : form.problems ? <Alert tone="success">Every required box is filled in.</Alert> : null}
      {error && <Alert tone="error">{error}</Alert>}
      {saved && <Alert tone="success">{saved}</Alert>}
      {open && editable && (
        <div className="space-y-4 text-sm">
          <fieldset className="grid gap-3 sm:grid-cols-4">
            <legend className="mb-1 font-semibold text-ink">10. Is the condition related to:</legend>
            <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(boxes.employment)} onChange={(event) => set({ employment: event.target.checked })} /> 10a Employment</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(boxes.autoAccident)} onChange={(event) => set({ autoAccident: event.target.checked })} /> 10b Auto accident</label>
            <label className="flex items-center gap-2">State <input className={`${editorField} w-16 uppercase`} maxLength={2} disabled={!boxes.autoAccident} value={boxes.autoAccidentState ?? ""} onChange={(event) => set({ autoAccidentState: event.target.value })} /></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(boxes.otherAccident)} onChange={(event) => set({ otherAccident: event.target.checked })} /> 10c Other accident</label>
            <label className="sm:col-span-2">10d Claim codes<input className={editorField} maxLength={19} value={boxes.claimCodes ?? ""} onChange={(event) => set({ claimCodes: event.target.value })} /></label>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-4">
            <label>11a Insured&apos;s date of birth<input type="date" className={editorField} value={boxes.insuredDateOfBirth ?? ""} onChange={(event) => set({ insuredDateOfBirth: event.target.value })} /></label>
            <label>11a Insured&apos;s sex
              <select className={editorField} value={boxes.insuredSex ?? ""} onChange={(event) => set({ insuredSex: event.target.value as PaperForm["insuredSex"] })}>
                <option value="">—</option><option value="M">M</option><option value="F">F</option>
              </select>
            </label>
            <label className="sm:col-span-2">11b Other claim ID (Y4)<input className={editorField} maxLength={30} value={boxes.otherClaimId ?? ""} onChange={(event) => set({ otherClaimId: event.target.value })} /></label>
            <label>14 Date of current illness<input type="date" className={editorField} value={boxes.currentIllnessDate ?? ""} onChange={(event) => set({ currentIllnessDate: event.target.value })} /></label>
            <label>14 Qualifier
              <select className={editorField} value={boxes.currentIllnessQualifier ?? "431"} onChange={(event) => set({ currentIllnessQualifier: event.target.value as PaperForm["currentIllnessQualifier"] })}>
                {Object.entries(CURRENT_QUALIFIERS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label>15 Other date<input type="date" className={editorField} value={boxes.otherDate ?? ""} onChange={(event) => set({ otherDate: event.target.value })} /></label>
            <label>15 Qualifier
              <select className={editorField} value={boxes.otherDateQualifier ?? ""} onChange={(event) => set({ otherDateQualifier: event.target.value || undefined })}>
                <option value="">—</option>
                {Object.entries(OTHER_QUALIFIERS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label>16 Unable to work from<input type="date" className={editorField} value={boxes.unableToWorkFrom ?? ""} onChange={(event) => set({ unableToWorkFrom: event.target.value })} /></label>
            <label>16 to<input type="date" className={editorField} value={boxes.unableToWorkTo ?? ""} onChange={(event) => set({ unableToWorkTo: event.target.value })} /></label>
            <label>18 Hospitalized from<input type="date" className={editorField} value={boxes.hospitalizedFrom ?? ""} onChange={(event) => set({ hospitalizedFrom: event.target.value })} /></label>
            <label>18 to<input type="date" className={editorField} value={boxes.hospitalizedTo ?? ""} onChange={(event) => set({ hospitalizedTo: event.target.value })} /></label>
            <label className="sm:col-span-4">19 Additional claim information<input className={editorField} maxLength={71} value={boxes.additionalInfo ?? ""} onChange={(event) => set({ additionalInfo: event.target.value })} /></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(boxes.outsideLab)} onChange={(event) => set({ outsideLab: event.target.checked })} /> 20 Outside lab</label>
            <label>20 Lab charges ($)<input className={editorField} inputMode="decimal" maxLength={12} disabled={!boxes.outsideLab} value={boxes.outsideLabCharges ?? ""} onChange={(event) => set({ outsideLabCharges: event.target.value })} /></label>
            <label>22 Resubmission code
              <select className={editorField} value={boxes.resubmissionCode ?? ""} onChange={(event) => set({ resubmissionCode: event.target.value as PaperForm["resubmissionCode"] })}>
                <option value="">— (original claim)</option><option value="7">7 Replacement</option><option value="8">8 Void</option>
              </select>
            </label>
            <label>22 Original ref. no.<input className={editorField} maxLength={30} value={boxes.originalReference ?? ""} onChange={(event) => set({ originalReference: event.target.value })} /></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={boxes.acceptAssignment !== false} onChange={(event) => set({ acceptAssignment: event.target.checked })} /> 27 Accept assignment</label>
            <label>31 Date signed<input type="date" className={editorField} value={boxes.signedDate ?? ""} onChange={(event) => set({ signedDate: event.target.value })} /></label>
          </div>
          {form.lines.length > 0 && (
            <div>
              <p className="mb-1 font-semibold text-ink">24. Service lines</p>
              <div className="space-y-2">
                {form.lines.map((line) => (
                  <div key={line.lineNumber} className="flex flex-wrap items-center gap-3">
                    <span className="w-48 font-mono text-xs text-ink-muted">Line {line.lineNumber}: {line.code} on {line.serviceDate.slice(0, 10)}</span>
                    <label className="flex items-center gap-2">24A to<input type="date" className={`${editorField} w-40`} value={boxes.lines?.[String(line.lineNumber)]?.toDate ?? ""} onChange={(event) => setLine(line.lineNumber, { toDate: event.target.value })} /></label>
                    <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(boxes.lines?.[String(line.lineNumber)]?.emergency)} onChange={(event) => setLine(line.lineNumber, { emergency: event.target.checked })} /> 24C Emergency</label>
                  </div>
                ))}
              </div>
            </div>
          )}
          <fieldset className="grid gap-3 sm:grid-cols-4">
            <legend className="mb-1 font-semibold text-ink">32. Service facility (only if it isn&apos;t the address in Hospital Settings)</legend>
            <label className="sm:col-span-2">Name<input className={editorField} maxLength={60} value={boxes.facility?.name ?? ""} onChange={(event) => setFacility({ name: event.target.value })} /></label>
            <label className="sm:col-span-2">Street address<input className={editorField} maxLength={55} value={boxes.facility?.address ?? ""} onChange={(event) => setFacility({ address: event.target.value })} /></label>
            <label>City<input className={editorField} maxLength={30} value={boxes.facility?.city ?? ""} onChange={(event) => setFacility({ city: event.target.value })} /></label>
            <label>State<input className={`${editorField} uppercase`} maxLength={2} value={boxes.facility?.region ?? ""} onChange={(event) => setFacility({ region: event.target.value })} /></label>
            <label>ZIP<input className={editorField} maxLength={10} value={boxes.facility?.postalCode ?? ""} onChange={(event) => setFacility({ postalCode: event.target.value })} /></label>
            <label>32a NPI<input className={editorField} inputMode="numeric" maxLength={10} value={boxes.facility?.npi ?? ""} onChange={(event) => setFacility({ npi: event.target.value })} /></label>
          </fieldset>
          <div className="flex justify-end">
            <Button loading={saving} onClick={() => void save()}>Save form</Button>
          </div>
        </div>
      )}
    </section>
  );
}

function Box({ n, label, children, className = "" }: { n: string; label: string; children?: ReactNode; className?: string }) {
  return (
    <div className={`border border-red-700/60 p-1.5 ${className}`}>
      <p className="text-[9px] font-semibold uppercase leading-tight text-red-800">{n}. {label}</p>
      <div className="mt-0.5 min-h-[1.1rem] font-mono text-[11px] leading-snug text-black">{children}</div>
    </div>
  );
}

function Cms1500({ form }: { form: ClaimForm }) {
  const lines = [...form.lines];
  while (lines.length < 6) lines.push(null as unknown as ClaimForm["lines"][number]);
  const insured = `${form.insured.lastName}, ${form.insured.firstName}`.replace(/^, |, $/g, "");
  const balance = Number(form.totalCharges) - Number(form.amountPaid);
  const paper = form.paper ?? {};
  const yesNo = (value: boolean | undefined) => (value ? "Yes" : "No");
  const facility = paper.facility?.name ? paper.facility : null;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/dashboard/billing/claims/${form.id}`} className="text-sm font-semibold text-brand-blue hover:text-teal">← Claim {form.claimNumber}</Link>
        <Button onClick={() => window.print()} icon={<Printer className="size-4" aria-hidden="true" />}>Print</Button>
      </div>
      <p className="mb-3 text-xs text-ink-muted print:hidden">
        Health Insurance Claim Form (CMS-1500 02/12) with this claim&apos;s data in each numbered box. Payers that accept paper claims usually require the official red form; print the data onto it or submit electronically.
      </p>

      {/* The real form is one US Letter page: print it on one. */}
      <style>{"@media print { @page { size: letter; margin: 0.3in; } }"}</style>
      <article className="mx-auto max-w-5xl bg-white p-4 text-black shadow-sm ring-1 ring-line print:max-w-none print:p-0 print:shadow-none print:ring-0 print:[zoom:0.78]">
        <header className="mb-2 flex items-end justify-between border-b-2 border-red-700 pb-1">
          <div>
            <p className="text-lg font-bold tracking-wide text-red-800">HEALTH INSURANCE CLAIM FORM</p>
            <p className="text-[10px] text-red-800">APPROVED BY NATIONAL UNIFORM CLAIM COMMITTEE (NUCC) 02/12</p>
          </div>
          <div className="text-right font-mono text-[11px]">
            <p className="font-semibold">{form.payer.name}</p>
            <p className="whitespace-pre-line">{form.payer.address}</p>
          </div>
        </header>

        <div className="grid grid-cols-12">
          <Box n="1" label="Insurance type" className="col-span-7">{PAYER_TYPE[form.payer.type ?? "COMMERCIAL"] ?? "Group health plan"}{form.payerSequence !== "PRIMARY" ? ` (${form.payerSequence.toLowerCase()})` : ""}</Box>
          <Box n="1a" label="Insured's ID number" className="col-span-5">{form.insured.memberId}</Box>

          <Box n="2" label="Patient's name" className="col-span-4">{form.patient.lastName}, {form.patient.firstName}</Box>
          <Box n="3" label="Patient's birth date / sex" className="col-span-3">{mdy(form.patient.dateOfBirth)} · {form.patient.sex}</Box>
          <Box n="4" label="Insured's name" className="col-span-5">{insured}</Box>

          <Box n="5" label="Patient's address" className="col-span-4">
            {form.patient.address}<br />{cityLine(form.patient.city, form.patient.region, form.patient.postalCode)}<br />{form.patient.phone}
          </Box>
          <Box n="6" label="Patient relationship to insured" className="col-span-3">{RELATIONSHIP[form.insured.relationship] ?? form.insured.relationshipText}</Box>
          <Box n="7" label="Insured's address" className="col-span-5">
            {form.insured.relationship === "18" ? <>{form.patient.address}<br />{cityLine(form.patient.city, form.patient.region, form.patient.postalCode)}</> : "On file"}
          </Box>

          <Box n="9" label="Other insured's name" className="col-span-4">{form.otherInsurance ? form.otherInsurance.policyHolder ?? `${form.patient.lastName}, ${form.patient.firstName}` : ""}</Box>
          <Box n="10" label="Is condition related to employment / auto / other accident" className="col-span-3">
            {yesNo(paper.employment)} / {yesNo(paper.autoAccident)}{paper.autoAccident && paper.autoAccidentState ? ` (${paper.autoAccidentState})` : ""} / {yesNo(paper.otherAccident)}
          </Box>
          <Box n="11" label="Insured's policy group or FECA number" className="col-span-5">{form.insured.groupNumber}</Box>

          <Box n="9a" label="Other insured's policy or group number" className="col-span-4">{form.otherInsurance ? [form.otherInsurance.memberId, form.otherInsurance.groupNumber].filter(Boolean).join(" / ") : ""}</Box>
          <Box n="10d" label="Claim codes" className="col-span-3">{paper.claimCodes}</Box>
          <Box n="11a" label="Insured's date of birth / sex" className="col-span-5">
            {paper.insuredDateOfBirth || paper.insuredSex ? `${mdy(paper.insuredDateOfBirth)}${paper.insuredSex ? ` · ${paper.insuredSex}` : ""}` : form.insured.relationship === "18" ? `${mdy(form.patient.dateOfBirth)} · ${form.patient.sex}` : ""}
          </Box>

          <Box n="9d" label="Other insurance plan name" className="col-span-4">{form.otherInsurance?.payerName}</Box>
          <Box n="11b" label="Other claim ID" className="col-span-3">{paper.otherClaimId ? `Y4  ${paper.otherClaimId}` : ""}</Box>
          <Box n="11c" label="Insurance plan or program name" className="col-span-5">{form.insured.planName ?? form.payer.name}</Box>

          <Box n="11d" label="Is there another health benefit plan?" className="col-span-12">{form.otherInsurance ? "Yes (items 9, 9a and 9d completed)" : "No"}</Box>

          <Box n="12" label="Patient's or authorized person's signature" className="col-span-6">Signature on file</Box>
          <Box n="13" label="Insured's or authorized person's signature" className="col-span-6">Signature on file</Box>

          <Box n="14" label="Date of current illness" className="col-span-4">{paper.currentIllnessDate ? `${mdy(paper.currentIllnessDate)}  Qual. ${paper.currentIllnessQualifier ?? "431"}` : ""}</Box>
          <Box n="15" label="Other date" className="col-span-4">{paper.otherDate ? `Qual. ${paper.otherDateQualifier ?? ""}  ${mdy(paper.otherDate)}` : ""}</Box>
          <Box n="16" label="Dates patient unable to work" className="col-span-4">{paper.unableToWorkFrom || paper.unableToWorkTo ? `${mdy(paper.unableToWorkFrom)} – ${mdy(paper.unableToWorkTo)}` : ""}</Box>

          <Box n="17" label="Name of referring provider" className="col-span-4">
            {form.referringProvider ? `${form.referringProvider.qualifier}  ${form.referringProvider.name}` : ""}
          </Box>
          <Box n="17b" label="NPI" className="col-span-4">{form.referringProvider?.npi}</Box>
          <Box n="18" label="Hospitalization dates" className="col-span-4">{paper.hospitalizedFrom || paper.hospitalizedTo ? `${mdy(paper.hospitalizedFrom)} – ${mdy(paper.hospitalizedTo)}` : ""}</Box>

          <Box n="19" label="Additional claim information" className="col-span-8">
            {[paper.additionalInfo, form.attachments.length ? `Attachments: ${form.attachments.map((attachment) => `PWK ${attachment.reportType} EL`).join(", ")}` : ""].filter(Boolean).join(" · ")}
          </Box>
          <Box n="20" label="Outside lab? / $ charges" className="col-span-4">{paper.outsideLab ? `Yes${paper.outsideLabCharges ? `  ${money(paper.outsideLabCharges)}` : ""}` : "No"}</Box>

          <Box n="21" label="Diagnosis or nature of illness or injury (ICD Ind. 0)" className="col-span-8">
            <div className="grid grid-cols-4 gap-x-3">
              {Array.from({ length: 12 }, (_, index) => {
                const diagnosis = form.diagnoses[index];
                return <span key={index}>{String.fromCharCode(65 + index)}. {diagnosis?.code ?? ""}</span>;
              })}
            </div>
          </Box>
          <div className="col-span-4 grid grid-cols-1">
            <Box n="22" label="Resubmission code / original ref. no." >
              {paper.resubmissionCode ? `${paper.resubmissionCode}  ${paper.originalReference ?? ""}` : form.frequencyCode === "7" ? `7  ${form.payerClaimNumber ?? ""}` : ""}
            </Box>
            <Box n="23" label="Prior authorization number">{form.priorAuthNumber}</Box>
          </div>
        </div>

        {/* 24: service lines */}
        <table className="mt-0 w-full border-collapse font-mono text-[11px]">
          <thead>
            <tr className="text-left text-[9px] uppercase text-red-800">
              <th className="border border-red-700/60 p-1">24A. Date(s) of service</th>
              <th className="border border-red-700/60 p-1">B. POS</th>
              <th className="border border-red-700/60 p-1">C. EMG</th>
              <th className="border border-red-700/60 p-1">D. CPT/HCPCS · Modifier</th>
              <th className="border border-red-700/60 p-1">E. Dx pointer</th>
              <th className="border border-red-700/60 p-1 text-right">F. $ Charges</th>
              <th className="border border-red-700/60 p-1">G. Units</th>
              <th className="border border-red-700/60 p-1">J. Rendering NPI</th>
            </tr>
          </thead>
          <tbody>
            {lines.slice(0, 6).map((line, index) => [
              // Shaded supplemental row: NDC (N4) for drugs, taxonomy (ZZ) for the rendering provider.
              <tr key={`${index}-shaded`} className="h-5 bg-red-50/60 text-[10px]">
                <td colSpan={7} className="border border-red-700/60 px-1">
                  {line?.ndc ? `N4${line.ndc.code} ${line.ndc.unit}${line.ndc.quantity ?? ""}` : ""}
                </td>
                <td className="border border-red-700/60 px-1">{line?.renderingTaxonomy ? `ZZ ${line.renderingTaxonomy}` : ""}</td>
              </tr>,
              <tr key={index} className="h-7">
                <td className="border border-red-700/60 p-1">{line ? `${mdy(line.serviceDate)} – ${mdy(paper.lines?.[String(line.lineNumber)]?.toDate || line.serviceDate)}` : ""}</td>
                <td className="border border-red-700/60 p-1">{line?.placeOfService}</td>
                <td className="border border-red-700/60 p-1">{line && paper.lines?.[String(line.lineNumber)]?.emergency ? "Y" : ""}</td>
                <td className="border border-red-700/60 p-1">{line ? `${line.code} ${line.modifiers.join(" ")}` : ""}</td>
                <td className="border border-red-700/60 p-1">{line?.pointers.join("")}</td>
                <td className="border border-red-700/60 p-1 text-right">{line ? money(line.charge) : ""}</td>
                <td className="border border-red-700/60 p-1">{line?.units}</td>
                <td className="border border-red-700/60 p-1">{line?.renderingNpi}</td>
              </tr>,
            ])}
          </tbody>
        </table>
        {form.lines.length > 6 && <p className="mt-1 text-[10px] text-red-800">This claim has {form.lines.length} lines; a paper claim holds 6. Lines 7+ need a second form.</p>}

        <div className="grid grid-cols-12">
          <Box n="25" label="Federal tax I.D. number (EIN)" className="col-span-3">{form.billingProvider.taxId}</Box>
          <Box n="26" label="Patient's account no." className="col-span-3">{form.claimNumber}</Box>
          <Box n="27" label="Accept assignment?" className="col-span-2">{form.acceptAssignment ? "Yes" : "No"}</Box>
          <Box n="28" label="Total charge" className="col-span-2">{money(form.totalCharges)}</Box>
          <Box n="29" label="Amount paid" className="col-span-2">{money(form.amountPaid)}</Box>

          <Box n="31" label="Signature of physician or supplier" className="col-span-4">{form.renderingProvider.name}<br />Signature on file{paper.signedDate ? `  ${mdy(paper.signedDate)}` : ""}</Box>
          <Box n="32" label="Service facility location information" className="col-span-4">
            {facility ? (
              <>
                {facility.name}<br />{facility.address}<br />{cityLine(facility.city ?? null, facility.region ?? null, facility.postalCode ?? null)}
                <br />32a. {facility.npi}
              </>
            ) : (
              <>
                {form.serviceFacility.name}<br />{form.serviceFacility.address}<br />{cityLine(form.serviceFacility.city, form.serviceFacility.region, form.serviceFacility.postalCode)}
                <br />32a. {form.serviceFacility.npi}
              </>
            )}
          </Box>
          <Box n="33" label="Billing provider info & phone" className="col-span-4">
            {form.billingProvider.name} {form.billingProvider.phone}<br />{form.billingProvider.address}<br />{cityLine(form.billingProvider.city, form.billingProvider.region, form.billingProvider.postalCode)}
            <br />33a. {form.billingProvider.npi}{form.billingProvider.taxonomy ? `   33b. ZZ ${form.billingProvider.taxonomy}` : ""}
          </Box>
        </div>
        <p className="mt-2 text-right font-mono text-[10px] text-black/70/70">Balance after earlier payers: {money(balance)} · {form.claimNumber}</p>
      </article>
    </>
  );
}
