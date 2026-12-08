// Biller portal › Blank Superbill · route /dashboard/billing/superbill
// Page: A blank superbill (encounter form) built from the fee schedule: printed and ticked during the visit, then entered as charges.
"use client";

import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Spinner from "@/app/components/ui/Spinner";
import { getSuperbillTemplate, type SuperbillTemplate } from "@/app/lib/billing-edi-client";
import { formatMoney } from "@/app/lib/labels";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/**
 * A blank superbill (encounter form) built from the fee schedule: printed and ticked
 * during the visit, then entered as charges. Edit the fee schedule to change it.
 */
export default function BlankSuperbillPage() {
  const [template, setTemplate] = useState<SuperbillTemplate | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getSuperbillTemplate()
      .then((result) => !cancelled && setTemplate(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The superbill could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!template) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading" /></div>;
  const practice = template.practice;

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          eyebrow="Coding & Charges"
          title="Blank superbill"
          description="A printable encounter form listing every active service in your fee schedule. Change the list by editing the fee schedule."
          actions={<Button onClick={() => window.print()} icon={<Printer className="size-4" aria-hidden="true" />}>Print</Button>}
        />
      </div>
      <article className="mx-auto max-w-4xl rounded-2xl bg-white p-8 text-slate-900 shadow-sm ring-1 ring-line print:max-w-none print:rounded-none print:p-0 print:shadow-none print:ring-0">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-300 pb-3">
          <div>
            <p className="text-xl font-bold">{practice.name}</p>
            <p className="text-sm">{[practice.streetAddress, practice.city, [practice.region, practice.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ")}</p>
            <p className="text-sm">{[practice.phone, practice.taxId && `Tax ID ${practice.taxId}`, practice.billingNpi && `NPI ${practice.billingNpi}`].filter(Boolean).join(" · ")}</p>
          </div>
          <p className="text-lg font-bold uppercase tracking-wide">Superbill</p>
        </header>

        <section className="grid gap-x-6 gap-y-3 border-b border-slate-300 py-3 text-sm sm:grid-cols-3">
          {["Patient name", "Date of birth", "Date of service", "Insurance", "Member ID", "Account #"].map((label) => (
            <div key={label}>
              <p className="text-xs text-slate-500">{label}</p>
              <div className="h-6 border-b border-slate-300" />
            </div>
          ))}
          <div className="sm:col-span-3">
            <p className="text-xs text-slate-500">Provider</p>
            <p className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
              {template.providers.map((provider, index) => (
                <span key={`${provider.fullName}-${index}`}>☐ {provider.fullName}{provider.npi ? ` (${provider.npi})` : ""}</span>
              ))}
            </p>
          </div>
        </section>

        <section className="py-3">
          <p className="mb-2 text-xs font-bold uppercase text-slate-500">Services</p>
          {!template.fees.length ? (
            <p className="text-sm">The fee schedule is empty. Add services under Billing configuration.</p>
          ) : (
            <div className="columns-1 gap-6 text-xs sm:columns-2">
              {template.fees.map((fee, index) => (
                <div key={`${fee.codeSystem}-${fee.code}-${index}`} className="flex break-inside-avoid items-baseline gap-2 border-b border-slate-200 py-1">
                  <span>☐</span>
                  <span className="w-14 shrink-0 font-mono font-semibold">{fee.code}</span>
                  <span className="min-w-0 flex-1">{fee.description}</span>
                  <span className="shrink-0">{formatMoney(fee.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="grid gap-4 border-t border-slate-300 pt-3 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs font-bold uppercase text-slate-500">Diagnoses (ICD-10-CM)</p>
            {["1", "2", "3", "4"].map((n) => <div key={n} className="mt-2 flex gap-2"><span>{n}.</span><div className="h-5 flex-1 border-b border-slate-300" /></div>)}
          </div>
          <div>
            <p className="text-xs font-bold uppercase text-slate-500">Payment today</p>
            {["Copay", "Other", "Method"].map((label) => <div key={label} className="mt-2 flex gap-2"><span className="w-16">{label}</span><div className="h-5 flex-1 border-b border-slate-300" /></div>)}
          </div>
        </section>
        <section className="mt-6 grid gap-8 text-sm sm:grid-cols-2">
          <div><div className="h-8 border-b border-slate-400" /><p className="mt-1 text-xs text-slate-500">Provider signature</p></div>
          <div><div className="h-8 border-b border-slate-400" /><p className="mt-1 text-xs text-slate-500">Follow-up</p></div>
        </section>
      </article>
    </>
  );
}
