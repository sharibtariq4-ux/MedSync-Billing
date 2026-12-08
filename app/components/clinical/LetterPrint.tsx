// Website › shared component (components › clinical)
// What it does: A printable patient letter.
"use client";

import { Printer } from "lucide-react";
import Button from "../ui/Button";
import type { PrintableLetter } from "../../lib/letters-vitals-client";

const longDate = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${iso}T00:00:00Z`));

/** A letter on the practice's letterhead, ready to print or save as PDF. */
export default function LetterPrint({ letter, backLink }: { letter: PrintableLetter; backLink: React.ReactNode }) {
  const practice = letter.practice;
  const address = [practice?.streetAddress, [practice?.city, practice?.region].filter(Boolean).join(", "), practice?.postalCode].filter(Boolean).join(" · ");
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        {backLink}
        <Button icon={<Printer className="size-4" aria-hidden="true" />} onClick={() => window.print()}>Print or save as PDF</Button>
      </div>
      <article className="mx-auto max-w-[8.5in] bg-white p-10 text-[15px] leading-relaxed text-black shadow-sm ring-1 ring-black/10 print:p-0 print:shadow-none print:ring-0">
        <header className="border-b-2 border-black/80 pb-3">
          <p className="text-xl font-bold">{practice?.name}</p>
          <p className="text-sm text-black/70">{address}</p>
          <p className="text-sm text-black/70">{[practice?.phone, practice?.contactEmail].filter(Boolean).join(" · ")}</p>
        </header>
        <p className="mt-6">{longDate(letter.date)}</p>
        <h1 className="mt-4 text-lg font-bold">{letter.title}</h1>
        <div className="mt-4 whitespace-pre-wrap">{letter.body}</div>
        <div className="mt-10">
          <p>Sincerely,</p>
          <div className="mt-10 w-64 border-t border-black/60 pt-1">
            <p className="font-semibold">{letter.signer.fullName}</p>
            {letter.signer.qualifications && <p className="text-sm">{letter.signer.qualifications}</p>}
            {letter.signer.specialty && <p className="text-sm">{letter.signer.specialty}</p>}
            {letter.signer.npi && <p className="text-sm">NPI {letter.signer.npi}</p>}
          </div>
        </div>
        <footer className="mt-12 text-xs text-black/60">
          Re: {letter.patient.firstName} {letter.patient.lastName}. This letter contains confidential health information.
        </footer>
      </article>
    </>
  );
}
