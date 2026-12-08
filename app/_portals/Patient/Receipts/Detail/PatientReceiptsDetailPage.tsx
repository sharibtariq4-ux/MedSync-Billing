// Patient portal › Receipts › Detail · route /dashboard/patient/receipts/[encounterId]
// Page: Patient portal: a receipt for one visit, to send to insurance or an HSA/FSA.
"use client";

import { useParams } from "next/navigation";
import { Suspense, useCallback } from "react";
import ReceiptLoader from "@/app/components/billing/ReceiptLoader";
import Spinner from "@/app/components/ui/Spinner";
import { getMyReceipt } from "@/app/lib/sales-client";

/** Patient portal: a receipt for one visit, to send to insurance or an HSA/FSA. */
export default function MyReceiptPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading receipt" /></div>}>
      <Receipt />
    </Suspense>
  );
}

function Receipt() {
  const { encounterId } = useParams<{ encounterId: string }>();
  const load = useCallback(() => getMyReceipt(encounterId), [encounterId]);
  return <ReceiptLoader load={load} backHref="/dashboard/patient/wallet" backLabel="My account" />;
}
