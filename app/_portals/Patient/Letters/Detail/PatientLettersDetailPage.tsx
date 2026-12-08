// Patient portal › Letters › Detail · route /dashboard/patient/letters/[id]
// Page: A letter the care team shared with the patient.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import LetterPrint from "@/app/components/clinical/LetterPrint";
import Alert from "@/app/components/ui/Alert";
import Spinner from "@/app/components/ui/Spinner";
import { getMyLetter, type PrintableLetter } from "@/app/lib/letters-vitals-client";

/** A letter the care team shared with the patient. */
export default function MyLetterPage() {
  const { id } = useParams<{ id: string }>();
  const [letter, setLetter] = useState<PrintableLetter | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getMyLetter(id)
      .then((result) => !cancelled && setLetter(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The letter could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!letter) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading letter" /></div>;
  return <LetterPrint letter={letter} backLink={<Link href="/dashboard/patient/documents" className="text-sm font-semibold text-brand-blue hover:text-teal">← Documents</Link>} />;
}
