// Biller portal › Statements › Detail · route /dashboard/billing/statements/[id]
// Page: One patient statement as staff see it, with print and void.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { getStatement, voidStatement, type StatementDocument as StatementData } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDate } from "@/app/lib/labels";
import StatementDocument from "@/app/_portals/Shared/components/StatementDocument";

export default function StaffStatementPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading statement" /></div>}>
      <StatementLoader />
    </Suspense>
  );
}

function StatementLoader() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const [statement, setStatement] = useState<StatementData | null>(null);
  const [error, setError] = useState("");
  const [voiding, setVoiding] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getStatement(id)
      .then((result) => !cancelled && setStatement(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The statement could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error) return <Alert tone="error" title="Statement unavailable">{error}</Alert>;
  if (!statement) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading statement" /></div>;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/dashboard/billing/invoices" className="text-sm font-semibold text-brand-blue hover:text-teal">← Patient Invoices</Link>
        <div className="flex items-center gap-3 text-xs text-ink-muted">
          {statement.viewedAt ? `Viewed in the portal ${formatDate(statement.viewedAt)}` : "Not viewed in the portal yet"}
          {statement.status === "ISSUED" && can("charges.write") && (
            <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setVoiding(true)}>Void statement</Button>
          )}
        </div>
      </div>
      <div className="mx-auto max-w-4xl">
        <StatementDocument statement={statement} audience="staff" />
      </div>
      {voiding && <VoidDialog id={statement.id} onClose={() => setVoiding(false)} onSaved={(next) => { setStatement(next); setVoiding(false); }} />}
    </>
  );
}

function VoidDialog({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: (statement: StatementData) => void }) {
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (reason.trim().length < 5) return setError("Give a reason.");
    setPending(true);
    try {
      onSaved(await voidStatement(id, reason.trim()));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The statement could not be voided.");
      setPending(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Void this statement?"
      description="The patient no longer sees it in the portal. Balances aren't affected; they always come from claims and payments."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Keep</Button>
          <Button variant="danger" loading={pending} onClick={() => void save()}>Void</Button>
        </>
      }
    >
      <label htmlFor="void-statement-reason" className="mb-1.5 block text-sm font-semibold text-ink">Reason</label>
      <input id="void-statement-reason" data-autofocus className={fieldControlClass} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} />
      {error && <p role="alert" className="mt-2 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}
