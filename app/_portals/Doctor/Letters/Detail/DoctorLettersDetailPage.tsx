// Doctor portal › Letters › Detail · route /dashboard/letters/[id]
// Page: Staff print view of a patient letter.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import LetterPrint from "@/app/components/clinical/LetterPrint";
import Alert from "@/app/components/ui/Alert";
import Spinner from "@/app/components/ui/Spinner";
import { getPrintableLetter, type PrintableLetter } from "@/app/lib/letters-vitals-client";

/** Staff print view of a patient letter. */
export default function LetterPrintPage() {
  const { id } = useParams<{ id: string }>();
  const [letter, setLetter] = useState<PrintableLetter | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getPrintableLetter(id)
      .then((result) => !cancelled && setLetter(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The letter could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!letter) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading letter" /></div>;
  return (
    <LetterPrint
      letter={letter}
      backLink={<Link href={`/dashboard/patients/${letter.patient.id}/letters`} className="text-sm font-semibold text-brand-blue hover:text-teal">← Letters for {letter.patient.firstName} {letter.patient.lastName}</Link>}
    />
  );
}
