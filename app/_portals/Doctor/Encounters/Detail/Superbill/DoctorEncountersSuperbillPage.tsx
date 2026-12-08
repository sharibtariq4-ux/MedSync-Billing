// Doctor portal › Encounters › Detail › Superbill · route /dashboard/encounters/[id]/superbill
// Page: The printable superbill for one encounter.
"use client";

import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Spinner from "@/app/components/ui/Spinner";
import { getSuperbill, type Superbill } from "@/app/lib/billing-edi-client";
import SuperbillDocument from "@/app/components/billing/SuperbillDocument";

export default function SuperbillPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading superbill" /></div>}>
      <Loader />
    </Suspense>
  );
}

function Loader() {
  const { id } = useParams<{ id: string }>();
  const [bill, setBill] = useState<Superbill | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    getSuperbill(id)
      .then((result) => !cancelled && setBill(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The superbill could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);
  if (error) return <Alert tone="error" title="Superbill unavailable">{error}</Alert>;
  if (!bill) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading superbill" /></div>;
  return <SuperbillDocument bill={bill} backHref={`/dashboard/encounters/${bill.encounterId}`} backLabel="Encounter" />;
}
