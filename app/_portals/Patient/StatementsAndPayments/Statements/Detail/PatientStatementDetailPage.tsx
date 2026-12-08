// Patient portal › Statements And Payments › Statements › Detail · route /dashboard/patient/billing/statements/[id]
// Page: One statement as the patient sees it, ready to print.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Spinner from "@/app/components/ui/Spinner";
import { getMyStatement, type StatementDocument as StatementData } from "@/app/lib/api-client";
import StatementDocument from "@/app/_portals/Shared/components/StatementDocument";

export default function MyStatementPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading statement" /></div>}>
      <MyStatement />
    </Suspense>
  );
}

function MyStatement() {
  const { id } = useParams<{ id: string }>();
  const [statement, setStatement] = useState<StatementData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getMyStatement(id)
      .then((result) => !cancelled && setStatement(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The statement could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <>
      <Link href="/dashboard/patient/billing" className="mb-4 inline-block text-sm font-semibold text-brand-blue hover:text-teal print:hidden">← Statements & Payments</Link>
      {error ? (
        <Alert tone="error" title="Statement unavailable">{error}</Alert>
      ) : !statement ? (
        <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading statement" /></div>
      ) : (
        <div className="mx-auto max-w-4xl">
          <StatementDocument statement={statement} audience="patient" />
        </div>
      )}
    </>
  );
}
