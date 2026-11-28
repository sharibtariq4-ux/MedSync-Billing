"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { Printer } from "lucide-react";
import Alert from "../../../../../components/ui/Alert";
import Button from "../../../../../components/ui/Button";
import Spinner from "../../../../../components/ui/Spinner";
import { getClaimForm, type ClaimForm } from "../../../../../lib/billing-edi-client";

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
  return <Cms1500 form={form} />;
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

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/dashboard/billing/claims/${form.id}`} className="text-sm font-semibold text-brand-blue hover:text-teal">← Claim {form.claimNumber}</Link>
        <Button onClick={() => window.print()} icon={<Printer className="size-4" aria-hidden="true" />}>Print</Button>
      </div>
      <p className="mb-3 text-xs text-ink-muted print:hidden">
        Health Insurance Claim Form (CMS-1500 02/12) with this claim&apos;s data in each numbered box. Payers that accept paper claims usually require the official red form; print the data onto it or submit electronically.
      </p>

      <article className="mx-auto max-w-5xl bg-white p-4 text-black shadow-sm ring-1 ring-line print:max-w-none print:p-0 print:shadow-none print:ring-0">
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
          <Box n="10" label="Is condition related to employment / auto / other accident" className="col-span-3">No / No / No</Box>
          <Box n="11" label="Insured's policy group or FECA number" className="col-span-5">{form.insured.groupNumber}</Box>

          <Box n="9a" label="Other insured's policy or group number" className="col-span-4">{form.otherInsurance ? [form.otherInsurance.memberId, form.otherInsurance.groupNumber].filter(Boolean).join(" / ") : ""}</Box>
          <Box n="10d" label="Claim codes" className="col-span-3" />
          <Box n="11c" label="Insurance plan or program name" className="col-span-5">{form.insured.planName ?? form.payer.name}</Box>

          <Box n="9d" label="Other insurance plan name" className="col-span-4">{form.otherInsurance?.payerName}</Box>
          <Box n="11d" label="Is there another health benefit plan?" className="col-span-8">{form.otherInsurance ? "Yes (items 9, 9a and 9d completed)" : "No"}</Box>

          <Box n="12" label="Patient's or authorized person's signature" className="col-span-6">Signature on file</Box>
          <Box n="13" label="Insured's or authorized person's signature" className="col-span-6">Signature on file</Box>

          <Box n="14" label="Date of current illness" className="col-span-4" />
          <Box n="17" label="Name of referring provider" className="col-span-4">
            {form.referringProvider ? `${form.referringProvider.qualifier}  ${form.referringProvider.name}` : ""}
          </Box>
          <Box n="17b" label="NPI" className="col-span-4">{form.referringProvider?.npi}</Box>

          <Box n="19" label="Additional claim information" className="col-span-8">
            {form.attachments.length ? `Attachments: ${form.attachments.map((attachment) => `PWK ${attachment.reportType} EL`).join(", ")}` : ""}
          </Box>
          <Box n="20" label="Outside lab? / $ charges" className="col-span-4">No</Box>

          <Box n="21" label="Diagnosis or nature of illness or injury (ICD Ind. 0)" className="col-span-8">
            <div className="grid grid-cols-4 gap-x-3">
              {Array.from({ length: 12 }, (_, index) => {
                const diagnosis = form.diagnoses[index];
                return <span key={index}>{String.fromCharCode(65 + index)}. {diagnosis?.code ?? ""}</span>;
              })}
            </div>
          </Box>
          <div className="col-span-4 grid grid-cols-1">
            <Box n="22" label="Resubmission code / original ref. no." >{form.frequencyCode === "7" ? `7  ${form.payerClaimNumber ?? ""}` : ""}</Box>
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
                <td className="border border-red-700/60 p-1">{line ? `${mdy(line.serviceDate)} – ${mdy(line.serviceDate)}` : ""}</td>
                <td className="border border-red-700/60 p-1">{line?.placeOfService}</td>
                <td className="border border-red-700/60 p-1" />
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

          <Box n="31" label="Signature of physician or supplier" className="col-span-4">{form.renderingProvider.name}<br />Signature on file</Box>
          <Box n="32" label="Service facility location information" className="col-span-4">
            {form.serviceFacility.name}<br />{form.serviceFacility.address}<br />{cityLine(form.serviceFacility.city, form.serviceFacility.region, form.serviceFacility.postalCode)}
            <br />32a. {form.serviceFacility.npi}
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
