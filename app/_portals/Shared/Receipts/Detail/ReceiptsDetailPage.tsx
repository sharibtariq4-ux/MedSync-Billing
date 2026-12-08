// Shared by several portals › Receipts › Detail · route /dashboard/receipts/[encounterId]
// Page: Staff: print a visit receipt the patient can send to their insurer.
"use client";

import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback } from "react";
import ReceiptLoader from "@/app/components/billing/ReceiptLoader";
import Spinner from "@/app/components/ui/Spinner";
import { getReceipt } from "@/app/lib/sales-client";

/** Staff: print a visit receipt the patient can send to their insurer. */
export default function StaffReceiptPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading receipt" /></div>}>
      <Receipt />
    </Suspense>
  );
}

function Receipt() {
  const { encounterId } = useParams<{ encounterId: string }>();
  const patientId = useSearchParams().get("patient");
  const load = useCallback(() => getReceipt(encounterId), [encounterId]);
  return <ReceiptLoader load={load} backHref={patientId ? `/dashboard/patients/${patientId}/wallet` : "/dashboard/sales"} backLabel={patientId ? "Patient account" : "Point of sale"} />;
}
