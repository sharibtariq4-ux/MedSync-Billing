// Biller portal › Payer Contracts · route /dashboard/billing/contracts
// Page: Payer contracts: what each payer agreed to allow per service.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { listPayers, type Payer } from "@/app/lib/api-client";
import {
  deleteContractRate,
  getUnderpayments,
  listContractRates,
  saveContractRates,
  seedContractRates,
  type ContractRate,
  type Underpayments,
} from "@/app/lib/billing-edi-client";
import { formatDate, formatMoney } from "@/app/lib/labels";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const message = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

/**
 * Payer contracts: what each payer agreed to allow per service. Payments below the
 * contracted amount show up as underpayments, ready to appeal.
 */
export default function ContractsPage() {
  const [payers, setPayers] = useState<Payer[]>([]);
  const [payerId, setPayerId] = useState("");
  const [rates, setRates] = useState<ContractRate[] | null>(null);
  const [under, setUnder] = useState<Underpayments | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [percent, setPercent] = useState("80");
  const [draft, setDraft] = useState({ codeSystem: "CPT", code: "", allowedAmount: "" });
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listPayers(), getUnderpayments()])
      .then(([payerList, report]) => {
        if (cancelled) return;
        setPayers(payerList);
        setUnder(report);
        setPayerId((current) => current || payerList[0]?.id || "");
      })
      .catch((loadError: unknown) => !cancelled && setError(message(loadError, "Contracts could not be loaded.")));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  useEffect(() => {
    if (!payerId) return;
    let cancelled = false;
    listContractRates(payerId)
      .then((result) => !cancelled && setRates(result))
      .catch((loadError: unknown) => !cancelled && setError(message(loadError, "Rates could not be loaded.")));
    return () => {
      cancelled = true;
    };
  }, [payerId, reload]);

  async function run(work: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
      setNotice(success);
      setReload((value) => value + 1);
    } catch (runError) {
      setError(message(runError, "That didn't work."));
    } finally {
      setBusy(false);
    }
  }

  const payerName = payers.find((payer) => payer.id === payerId)?.name ?? "";

  return (
    <>
      <PageHeader
        eyebrow="Billing configuration"
        title="Payer contracts & underpayments"
        description="Enter what each payer agreed to allow per service. Claims the payer allowed less for show up below, ready to appeal, and new remittances are flagged as they're imported."
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {notice && <div className="mb-6"><Alert tone="success">{notice}</Alert></div>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <Card
          title="Underpaid claims"
          description={under ? `${under.claims.length} claim${under.claims.length === 1 ? "" : "s"} · ${formatMoney(under.totalVariance)} below contract` : undefined}
        >
          {!under ? (
            <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div>
          ) : !under.ratesConfigured ? (
            <p className="text-sm text-ink-muted">Add contracted rates for a payer to start checking payments against them.</p>
          ) : !under.claims.length ? (
            <p className="text-sm text-ink-muted">No underpayments: every paid claim was allowed at least its contracted amount.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-160 text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                    <th className="py-2 pr-3">Claim</th>
                    <th className="py-2 pr-3">Payer</th>
                    <th className="py-2 pr-3 text-right">Contract</th>
                    <th className="py-2 pr-3 text-right">Allowed</th>
                    <th className="py-2 text-right">Short by</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {under.claims.map((claim) => (
                    <tr key={claim.id}>
                      <td className="py-2 pr-3">
                        <Link href={`/dashboard/billing/claims/${claim.id}`} className="font-mono font-semibold text-ink hover:text-brand-blue">{claim.claimNumber}</Link>
                        <div className="text-xs text-ink-muted">{claim.patient} · {formatDate(claim.serviceDate)} · {claim.codes.join(", ")}</div>
                      </td>
                      <td className="py-2 pr-3 text-ink">{claim.payerName}</td>
                      <td className="py-2 pr-3 text-right text-ink">{formatMoney(claim.expected)}</td>
                      <td className="py-2 pr-3 text-right text-ink">{formatMoney(claim.allowed)}</td>
                      <td className="py-2 text-right font-semibold text-red-700 dark:text-red-300">{formatMoney(claim.variance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Contracted rates">
          <div className="space-y-4 text-sm">
            <label className="block">
              <span className="mb-1.5 block font-semibold text-ink">Payer</span>
              <select className={fieldControlClass} value={payerId} onChange={(event) => setPayerId(event.target.value)}>
                {payers.map((payer) => <option key={payer.id} value={payer.id}>{payer.name}</option>)}
              </select>
            </label>

            <div className="flex items-end gap-2 rounded-xl bg-surface-muted p-3">
              <label className="block flex-1">
                <span className="mb-1 block text-xs font-semibold text-ink">Start from the fee schedule at</span>
                <div className="flex items-center gap-2">
                  <input className={fieldControlClass} type="number" min={1} max={200} value={percent} onChange={(event) => setPercent(event.target.value)} />
                  <span className="text-ink-muted">%</span>
                </div>
              </label>
              <Button size="sm" variant="secondary" disabled={!payerId || busy} onClick={() => run(() => seedContractRates(payerId, Number(percent)), `${payerName} rates set to ${percent}% of your fees. Adjust any code below.`)}>
                Apply
              </Button>
            </div>

            {!rates ? (
              <div className="flex justify-center py-6 text-brand-blue"><Spinner label="Loading" /></div>
            ) : !rates.length ? (
              <p className="text-ink-muted">No rates for {payerName} yet.</p>
            ) : (
              <ul className="max-h-96 divide-y divide-line overflow-y-auto">
                {rates.map((rate) => (
                  <li key={rate.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="font-mono text-ink">{rate.code}</span>
                    <span className="flex items-center gap-2">
                      <span className="font-semibold text-ink">{formatMoney(rate.allowedAmount)}</span>
                      <Button size="sm" variant="ghost" aria-label={`Remove ${rate.code}`} onClick={() => run(() => deleteContractRate(rate.id), `${rate.code} removed.`)}>
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <div className="grid grid-cols-[90px_1fr_1fr_auto] items-end gap-2">
              <select className={fieldControlClass} aria-label="Code system" value={draft.codeSystem} onChange={(event) => setDraft({ ...draft, codeSystem: event.target.value })}>
                <option>CPT</option>
                <option>HCPCS</option>
              </select>
              <input className={fieldControlClass} aria-label="Code" placeholder="99213" maxLength={5} value={draft.code} onChange={(event) => setDraft({ ...draft, code: event.target.value.toUpperCase() })} />
              <input className={fieldControlClass} aria-label="Allowed amount" placeholder="Allowed $" type="number" min={0} step="0.01" value={draft.allowedAmount} onChange={(event) => setDraft({ ...draft, allowedAmount: event.target.value })} />
              <Button
                size="sm"
                aria-label="Add rate"
                disabled={!payerId || !draft.code || !draft.allowedAmount || busy}
                onClick={() =>
                  run(async () => {
                    await saveContractRates(payerId, [{ codeSystem: draft.codeSystem, code: draft.code, allowedAmount: Number(draft.allowedAmount) }]);
                    setDraft({ ...draft, code: "", allowedAmount: "" });
                  }, `${draft.code} saved.`)
                }
              >
                <Plus className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
