// Patient portal › Sales › Detail · route /dashboard/patient/sales/[id]
// Page: Patient portal: the receipt for one of my desk purchases.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Printer } from "lucide-react";
import SaleReceipt from "@/app/components/billing/SaleReceipt";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Spinner from "@/app/components/ui/Spinner";
import { getMySale, type Sale } from "@/app/lib/sales-client";

/** Patient portal: the receipt for one of my desk purchases. */
export default function MySalePage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading receipt" /></div>}>
      <MySale />
    </Suspense>
  );
}

function MySale() {
  const { id } = useParams<{ id: string }>();
  const [sale, setSale] = useState<Sale | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    getMySale(id)
      .then((result) => !cancelled && setSale(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The receipt could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);
  if (error) return <Alert tone="error" title="Receipt unavailable">{error}</Alert>;
  if (!sale) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading receipt" /></div>;
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3 print:hidden">
        <Link href="/dashboard/patient/wallet" className="text-sm font-semibold text-brand-blue hover:text-teal">← My account</Link>
        <Button variant="secondary" onClick={() => window.print()} icon={<Printer className="size-4" aria-hidden="true" />}>Print</Button>
      </div>
      <SaleReceipt sale={sale} />
    </>
  );
}
