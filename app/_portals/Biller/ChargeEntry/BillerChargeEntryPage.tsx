// Biller portal › Charge Entry · route /dashboard/billing/charges
// Page: Coded encounters waiting for a claim.
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { createClaim, getChargeQueue, listPayers, type ChargeQueueItem, type Payer } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatMoney } from "@/app/lib/labels";
import { formatDateTimeIn } from "@/app/lib/zoned-time";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/** Coded encounters waiting for a claim. Creating one prices the lines from the fee schedule and scrubs it. */
export default function ChargesPage() {
  const { user } = useAuth();
  const timeZone = user.organization.timezone;
  const [rows, setRows] = useState<ChargeQueueItem[] | null>(null);
  const [error, setError] = useState("");
  const [billing, setBilling] = useState<ChargeQueueItem | null>(null);

  useEffect(() => {
    let cancelled = false;
    getChargeQueue()
      .then((result) => !cancelled && setRows(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The charge queue could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <PageHeader
        eyebrow="Coding & Charges"
        title="Charge Entry"
        description="Encounters whose coding is approved and that don't have a claim yet. Creating the claim prices each service from your fee schedule and checks it for problems."
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}

      <Card>
        {!rows ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading charges" /></div>
        ) : !rows.length ? (
          <EmptyState
            title="No charges waiting"
            description="Encounters appear here once their coding is approved in Medical Coding."
            action={<Link href="/dashboard/coding" className="text-sm font-semibold text-brand-blue hover:text-teal">Open the coding queue →</Link>}
          />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((row) => {
              const policy = row.policies[0];
              return (
                <li key={row.encounterId} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 text-sm">
                    <Link href={`/dashboard/encounters/${row.encounterId}`} className="font-semibold text-ink hover:text-brand-blue">
                      {row.patient.firstName} {row.patient.lastName}
                    </Link>
                    <p className="text-xs text-ink-muted">
                      {formatDateTimeIn(row.serviceAt, timeZone)} · {row.provider.fullName} · {row.procedureCount} service{row.procedureCount === 1 ? "" : "s"}
                    </p>
                    <p className="text-xs text-ink-muted">{policy ? `${policy.payerName}${policy.memberId ? ` · ${policy.memberId}` : ""}` : "No insurance on file"}</p>
                    {row.missingFees.length > 0 && (
                      <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">No fee for {row.missingFees.join(", ")}. Add it in Billing configuration.</p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-sm font-semibold text-ink">{formatMoney(row.estimatedCharges)}</span>
                    {!policy && <StatusBadge tone="warning">Self-pay</StatusBadge>}
                    <Button size="sm" disabled={!policy} onClick={() => setBilling(row)}>Create claim</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <p className="mt-4 text-xs text-ink-muted">
        Visits without insurance are billed to the patient through patient statements (coming next), not as insurance claims.
      </p>

      {billing && <CreateClaimDialog item={billing} onClose={() => setBilling(null)} />}
    </>
  );
}

function CreateClaimDialog({ item, onClose }: { item: ChargeQueueItem; onClose: () => void }) {
  const router = useRouter();
  const [policyId, setPolicyId] = useState(item.policies[0]?.id ?? "");
  const [payers, setPayers] = useState<Payer[] | null>(null);
  const [payerId, setPayerId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const policy = item.policies.find((candidate) => candidate.id === policyId);
  const needsPayer = Boolean(policy && !policy.payerId);

  useEffect(() => {
    let cancelled = false;
    listPayers()
      .then((list) => {
        if (cancelled) return;
        const active = list.filter((payer) => payer.active);
        setPayers(active);
        // Pre-select a payer whose name matches the policy.
        const match = active.find((payer) => payer.name.toLowerCase() === policy?.payerName.toLowerCase());
        if (match) setPayerId(match.id);
      })
      .catch(() => !cancelled && setPayers([]));
    return () => {
      cancelled = true;
    };
  }, [policy?.payerName]);

  async function submit() {
    if (needsPayer && !payerId) return setError("Choose the payer this policy bills.");
    setPending(true);
    setError("");
    try {
      const claim = await createClaim({ encounterId: item.encounterId, insurancePolicyId: policyId, payerId: needsPayer ? payerId : undefined });
      router.push(`/dashboard/billing/claims/${claim.id}`);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "The claim could not be created.");
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={`Create claim for ${item.patient.firstName} ${item.patient.lastName}`}
      description="Lines come from the coded encounter and are priced from your fee schedule. The claim is checked as soon as it's created."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={() => void submit()}>Create claim</Button>
        </>
      }
    >
      <label htmlFor="claim-policy" className="mb-1.5 block text-sm font-semibold text-ink">Insurance policy</label>
      <select id="claim-policy" className={fieldControlClass} value={policyId} onChange={(event) => setPolicyId(event.target.value)}>
        {item.policies.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>
            {candidate.payerName}{candidate.memberId ? ` · ${candidate.memberId}` : ""}{candidate.isPrimary ? " (primary)" : ""}
          </option>
        ))}
      </select>

      {needsPayer && (
        <div className="mt-4">
          <label htmlFor="claim-payer" className="mb-1.5 block text-sm font-semibold text-ink">Payer</label>
          {!payers ? (
            <Spinner size="sm" />
          ) : payers.length ? (
            <select id="claim-payer" className={fieldControlClass} value={payerId} onChange={(event) => setPayerId(event.target.value)}>
              <option value="">Choose…</option>
              {payers.map((payer) => <option key={payer.id} value={payer.id}>{payer.name}</option>)}
            </select>
          ) : (
            <Alert tone="warning">
              No payers are set up. <Link href="/dashboard/settings/billing" className="font-semibold text-brand-blue">Add one in Billing configuration</Link>.
            </Alert>
          )}
          <p className="mt-1.5 text-xs text-ink-muted">&quot;{policy?.payerName}&quot; isn&apos;t linked to a payer yet. Your choice is saved on the policy.</p>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}
