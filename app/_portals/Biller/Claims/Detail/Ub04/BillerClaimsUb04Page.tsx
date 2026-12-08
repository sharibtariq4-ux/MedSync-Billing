// Biller portal › Claims › Detail › Ub04 · route /dashboard/billing/claims/[id]/ub04
// Page: The printable UB-04 (institutional) claim form for one claim.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { Printer } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Spinner from "@/app/components/ui/Spinner";
import { getClaimForm, type ClaimForm } from "@/app/lib/billing-edi-client";

/** UB-04 relationship codes (box 59). */
const RELATIONSHIP: Record<string, string> = { "18": "18", "01": "01", "19": "19", G8: "G8" };
const LINES_PER_PAGE = 22;

const mdy = (iso: string | null | undefined) => {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${m}${d}${y.slice(2)}`;
};
const money = (value: string | number) => Number(value).toFixed(2);
const dotted = (code: string | null | undefined) => (code ?? "").replace(/\./g, "");
const cityLine = (city: string | null, region: string | null, zip: string | null) => [city, [region, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");

export default function Ub04Page() {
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
  if (!form.institutional || form.claimType !== "INSTITUTIONAL") {
    return (
      <Alert tone="info" title="Not an institutional claim">
        This claim is billed on a CMS-1500. Switch it to a UB-04 on the claim page first, or{" "}
        <Link href={`/dashboard/billing/claims/${form.id}/cms1500`} className="font-semibold underline">open the CMS-1500</Link>.
      </Alert>
    );
  }
  return <Ub04 form={form} />;
}

function Box({ n, label, children, className = "" }: { n: string; label: string; children?: ReactNode; className?: string }) {
  return (
    <div className={`border border-red-700/60 p-1.5 ${className}`}>
      <p className="text-[9px] font-semibold uppercase leading-tight text-red-800">{n} {label}</p>
      <div className="mt-0.5 min-h-[1.1rem] font-mono text-[11px] leading-snug text-black">{children}</div>
    </div>
  );
}

function Ub04({ form }: { form: ClaimForm }) {
  const details = form.institutional!;
  const [printedOn] = useState(() => new Date().toISOString());
  const lines = form.lines.slice(0, LINES_PER_PAGE);
  const blankRows = Math.max(0, 8 - lines.length);
  const insured = `${form.insured.lastName}, ${form.insured.firstName}`.replace(/^, |, $/g, "");
  const [principal, ...others] = form.diagnoses;
  const conditions = Array.from({ length: 11 }, (_, index) => details.conditionCodes[index] ?? "");
  const occurrences = Array.from({ length: 8 }, (_, index) => details.occurrenceCodes[index] ?? null);
  const spans = Array.from({ length: 4 }, (_, index) => details.occurrenceSpans?.[index] ?? null);
  const procedures = details.inpatient ? details.procedures ?? [] : [];
  /** The diagnosis, then its present-on-admission indicator on inpatient claims. */
  const withPoa = (code: string | undefined) => {
    const key = dotted(code);
    const poa = details.inpatient && key ? details.presentOnAdmission?.[key] : undefined;
    return poa ? `${key} ${poa}` : key;
  };
  const values = Array.from({ length: 12 }, (_, index) => details.valueCodes[index] ?? null);
  const payers = [
    { name: form.payer.name, id: form.payer.payerCode, prior: form.payerSequence === "PRIMARY" ? "" : money(form.amountPaid), due: money(Number(form.totalCharges) - Number(form.amountPaid)) },
    ...(form.otherInsurance ? [{ name: form.otherInsurance.payerName, id: form.otherInsurance.payerCode, prior: "", due: "" }] : []),
  ];

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/dashboard/billing/claims/${form.id}`} className="text-sm font-semibold text-brand-blue hover:text-teal">← Claim {form.claimNumber}</Link>
        <Button onClick={() => window.print()} icon={<Printer className="size-4" aria-hidden="true" />}>Print</Button>
      </div>
      <p className="mb-3 text-xs text-ink-muted print:hidden">
        Uniform Bill (UB-04 / CMS-1450) with this claim&apos;s data in each numbered form locator. Payers that take paper institutional claims usually require the official red form; print the data onto it or send the 837I file.
      </p>

      <article className="mx-auto max-w-5xl bg-white p-4 text-black shadow-sm ring-1 ring-line print:max-w-none print:p-0 print:shadow-none print:ring-0">
        <div className="grid grid-cols-12">
          <Box n="1" label="Billing provider" className="col-span-4">
            {form.billingProvider.name}<br />{form.billingProvider.address}<br />{cityLine(form.billingProvider.city, form.billingProvider.region, form.billingProvider.postalCode)}<br />{form.billingProvider.phone}
          </Box>
          <Box n="2" label="Pay-to provider" className="col-span-3" />
          <div className="col-span-5 grid grid-cols-2">
            <Box n="3a" label="Pat. cntl #" className="col-span-1">{form.claimNumber}</Box>
            <Box n="4" label="Type of bill" className="col-span-1">{details.typeOfBill}</Box>
            <Box n="3b" label="Med. rec. #" className="col-span-1">{form.medicalRecordNumber}</Box>
            <Box n="5" label="Fed. tax no." className="col-span-1">{form.billingProvider.taxId}</Box>
            <Box n="6" label="Statement covers period" className="col-span-2">{mdy(details.statementFrom)} – {mdy(details.statementTo)}</Box>
          </div>

          <Box n="8" label="Patient name" className="col-span-4">{form.patient.lastName}, {form.patient.firstName}</Box>
          <Box n="9" label="Patient address" className="col-span-8">{form.patient.address} {cityLine(form.patient.city, form.patient.region, form.patient.postalCode)}</Box>

          <Box n="10" label="Birthdate" className="col-span-2">{form.patient.dateOfBirth ? mdy(form.patient.dateOfBirth) : ""}</Box>
          <Box n="11" label="Sex" className="col-span-1">{form.patient.sex}</Box>
          <Box n="12" label="Admission date" className="col-span-2">{mdy(details.admissionDate)}</Box>
          <Box n="13" label="Hr" className="col-span-1">{details.admissionHour}</Box>
          <Box n="14" label="Type" className="col-span-1">{details.admissionType}</Box>
          <Box n="15" label="Src" className="col-span-1">{details.admissionSource}</Box>
          <Box n="16" label="Dhr" className="col-span-1">{details.dischargeHour}</Box>
          <Box n="17" label="Stat" className="col-span-1">{details.patientStatus}</Box>
          <Box n="18-28" label="Condition codes" className="col-span-2">{conditions.filter(Boolean).join(" ")}</Box>

          {[0, 1, 2, 3].map((column) => (
            <Box key={column} n={String(31 + column)} label="Occurrence code / date" className="col-span-3">
              {[occurrences[column * 2], occurrences[column * 2 + 1]].map((row, index) => <span key={index} className="block">{row ? `${row.code}  ${mdy(row.date)}` : " "}</span>)}
            </Box>
          ))}

          {[0, 1].map((column) => (
            <Box key={column} n={String(35 + column)} label="Occurrence span code / from / through" className="col-span-6">
              {[spans[column], spans[column + 2]].map((row, index) => <span key={index} className="block">{row ? `${row.code}  ${mdy(row.from)} - ${mdy(row.to)}` : " "}</span>)}
            </Box>
          ))}

          <Box n="38" label="Responsible party" className="col-span-6">
            {insured}<br />{form.insured.relationship === "18" ? `${form.patient.address ?? ""} ${cityLine(form.patient.city, form.patient.region, form.patient.postalCode)}` : ""}
          </Box>
          {[0, 1, 2].map((column) => (
            <Box key={column} n={String(39 + column)} label="Value codes / amount" className="col-span-2">
              {values.slice(column * 4, column * 4 + 4).map((row, index) => <span key={index} className="block">{row ? `${row.code} ${money(row.amount)}` : " "}</span>)}
            </Box>
          ))}
        </div>

        {/* 42-49: service lines */}
        <table className="w-full border-collapse font-mono text-[11px]">
          <thead>
            <tr className="text-left text-[9px] uppercase text-red-800">
              <th className="border border-red-700/60 p-1">42 Rev. cd.</th>
              <th className="border border-red-700/60 p-1">43 Description</th>
              <th className="border border-red-700/60 p-1">44 HCPCS / rate</th>
              <th className="border border-red-700/60 p-1">45 Serv. date</th>
              <th className="border border-red-700/60 p-1">46 Serv. units</th>
              <th className="border border-red-700/60 p-1 text-right">47 Total charges</th>
              <th className="border border-red-700/60 p-1 text-right">48 Non-covered</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.lineNumber} className="h-6">
                <td className="border border-red-700/60 p-1">{line.revenueCode}</td>
                <td className="max-w-[16rem] truncate border border-red-700/60 p-1">{line.description.toUpperCase()}{line.ndc ? ` N4${line.ndc.code} ${line.ndc.unit}${line.ndc.quantity ?? ""}` : ""}</td>
                <td className="border border-red-700/60 p-1">{`${line.code} ${line.modifiers.join(" ")}`.trim()}</td>
                <td className="border border-red-700/60 p-1">{details.inpatient ? "" : mdy(line.serviceDate)}</td>
                <td className="border border-red-700/60 p-1">{line.units}</td>
                <td className="border border-red-700/60 p-1 text-right">{money(line.charge)}</td>
                <td className="border border-red-700/60 p-1" />
              </tr>
            ))}
            {Array.from({ length: blankRows }, (_, index) => (
              <tr key={`blank-${index}`} className="h-6">
                {Array.from({ length: 7 }, (__, cell) => <td key={cell} className="border border-red-700/60 p-1" />)}
              </tr>
            ))}
            <tr className="h-6 font-semibold">
              <td className="border border-red-700/60 p-1">0001</td>
              <td className="border border-red-700/60 p-1">PAGE 1 OF 1</td>
              <td className="border border-red-700/60 p-1" colSpan={2}>CREATION DATE {mdy(printedOn)}</td>
              <td className="border border-red-700/60 p-1 text-right text-[9px] uppercase text-red-800">Totals</td>
              <td className="border border-red-700/60 p-1 text-right">{money(form.totalCharges)}</td>
              <td className="border border-red-700/60 p-1" />
            </tr>
          </tbody>
        </table>
        {form.lines.length > LINES_PER_PAGE && <p className="mt-1 text-[10px] text-red-800">This claim has {form.lines.length} lines; a UB-04 page holds {LINES_PER_PAGE}. Send it electronically or continue on a second page.</p>}

        <div className="grid grid-cols-12">
          <Box n="50" label="Payer name" className="col-span-4">{payers.map((payer, index) => <span key={index} className="block">{["A", "B", "C"][index]} {payer.name}</span>)}</Box>
          <Box n="51" label="Health plan ID" className="col-span-2">{payers.map((payer, index) => <span key={index} className="block">{payer.id ?? ""}</span>)}</Box>
          <Box n="52/53" label="Rel. info / asg. ben." className="col-span-2">{payers.map((_, index) => <span key={index} className="block">Y  Y</span>)}</Box>
          <Box n="54" label="Prior payments" className="col-span-2">{payers.map((payer, index) => <span key={index} className="block">{payer.prior || " "}</span>)}</Box>
          <Box n="55" label="Est. amount due" className="col-span-2">{payers.map((payer, index) => <span key={index} className="block">{payer.due || " "}</span>)}</Box>

          <Box n="56" label="NPI" className="col-span-3">{form.billingProvider.npi}</Box>
          <Box n="57" label="Other prv ID" className="col-span-3" />
          <Box n="63" label="Treatment authorization codes" className="col-span-3">{form.priorAuthNumber}</Box>
          <Box n="64" label="Document control number" className="col-span-3">{form.frequencyCode === "7" ? form.payerClaimNumber : ""}</Box>

          <Box n="58" label="Insured's name" className="col-span-4">{insured}</Box>
          <Box n="59" label="P. rel" className="col-span-1">{RELATIONSHIP[form.insured.relationship] ?? "G8"}</Box>
          <Box n="60" label="Insured's unique ID" className="col-span-3">{form.insured.memberId}</Box>
          <Box n="61" label="Group name" className="col-span-2">{form.insured.planName}</Box>
          <Box n="62" label="Insurance group no." className="col-span-2">{form.insured.groupNumber}</Box>

          <Box n="66/67" label="Dx version 0 · principal and other diagnosis codes" className="col-span-12">
            <div className="grid grid-cols-6 gap-x-3 sm:grid-cols-9">
              <span className="font-semibold">{withPoa(principal?.code)}</span>
              {Array.from({ length: 17 }, (_, index) => <span key={index}>{String.fromCharCode(65 + index)} {withPoa(others[index]?.code)}</span>)}
            </div>
          </Box>
          <Box n="69" label="Admit dx" className="col-span-2">{dotted(details.admittingDiagnosis)}</Box>
          <Box n="70" label="Patient reason dx" className="col-span-4">{details.reasonForVisit.map(dotted).join("  ")}</Box>
          <Box n="71" label="PPS code (DRG)" className="col-span-2">{details.inpatient ? details.drg : ""}</Box>
          <Box n="72" label="ECI" className="col-span-4" />
          <Box n="74" label="Principal procedure, then others (a-e)" className="col-span-12">
            {procedures.length ? procedures.map((row) => <span key={`${row.code}-${row.date}`} className="mr-4">{row.code} {mdy(row.date)}</span>) : ""}
          </Box>

          <Box n="76" label="Attending" className="col-span-6">NPI {form.renderingProvider.npi}  {form.renderingProvider.name}</Box>
          <Box n="77" label="Operating" className="col-span-6">{details.operatingProvider ? `NPI ${details.operatingProvider.npi}  ${details.operatingProvider.name}` : ""}</Box>
          <Box n="78" label="Other" className="col-span-6">{form.referringProvider?.qualifier === "DN" ? `DN NPI ${form.referringProvider.npi}  ${form.referringProvider.name}` : ""}</Box>
          <Box n="81" label="CC (taxonomy)" className="col-span-6">{form.billingProvider.taxonomy ? `B3 ${form.billingProvider.taxonomy}` : ""}</Box>
          <Box n="80" label="Remarks" className="col-span-12">
            {details.facilityLabel ?? ""}
            {form.attachments.length ? ` · Attachments: ${form.attachments.map((attachment) => `PWK ${attachment.reportType} EL`).join(", ")}` : ""}
          </Box>
        </div>
      </article>
    </>
  );
}
