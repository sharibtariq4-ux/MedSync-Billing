// Website › shared component (components › billing)
// What it does: Loads a visit receipt and shows it ready to print.
"use client";

import { useEffect, useState } from "react";
import Alert from "../ui/Alert";
import Spinner from "../ui/Spinner";
import type { InsuranceReceipt } from "../../lib/sales-client";
import SuperbillDocument from "./SuperbillDocument";

/** Loads and shows an insurance-friendly receipt (superbill plus payments). */
export default function ReceiptLoader({ load, backHref, backLabel }: { load: () => Promise<InsuranceReceipt>; backHref: string; backLabel: string }) {
  const [receipt, setReceipt] = useState<InsuranceReceipt | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    load()
      .then((result) => !cancelled && setReceipt(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The receipt could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [load]);
  if (error) return <Alert tone="error" title="Receipt unavailable">{error}</Alert>;
  if (!receipt) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading receipt" /></div>;
  return <SuperbillDocument bill={receipt} receipt={receipt} backHref={backHref} backLabel={backLabel} />;
}
