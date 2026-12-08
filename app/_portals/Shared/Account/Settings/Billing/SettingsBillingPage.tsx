// Shared by several portals › Account › Settings › Billing · route /dashboard/settings/billing
// Page: Payers the practice bills and its standard charges (fee schedule).
"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass } from "@/app/components/ui/TextField";
import {
  createFee,
  createPayer,
  listFeeSchedule,
  listPayers,
  updateFee,
  updatePayer,
  type FeeScheduleItem,
  type Payer,
  type PayerType,
  type ProcedureSystem,
} from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { PAYER_TYPE_LABEL, formatMoney } from "@/app/lib/labels";
import { moneyUnit } from "@/app/lib/money";
import DenialReasonCodesCard from "@/app/_portals/Shared/Account/Settings/Billing/DenialReasonCodes";

/** Payers the practice bills and its standard charges (fee schedule). */
export default function BillingConfigurationPage() {
  const { can } = useAuth();
  const editable = can("charges.write") || can("organization.manage");
  return (
    <div className="space-y-6">
      <PayersCard editable={editable} />
      <FeeScheduleCard editable={editable} />
      <DenialReasonCodesCard editable={can("denials.manage") || can("organization.manage")} />
    </div>
  );
}

function PayersCard({ editable }: { editable: boolean }) {
  const [payers, setPayers] = useState<Payer[] | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Payer | "new" | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listPayers()
      .then((list) => !cancelled && setPayers(list))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Payers could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  return (
    <Card
      title="Payers"
      description="Insurance companies and plans you bill. Patient policies are linked to a payer by name, or when the first claim is created."
      actions={editable ? <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>Add payer</Button> : undefined}
    >
      {error && <Alert tone="error">{error}</Alert>}
      {!payers ? (
        <div className="flex justify-center py-6 text-brand-blue"><Spinner label="Loading payers" /></div>
      ) : !payers.length ? (
        <EmptyState title="No payers yet" description="Add the insurers on your patients' policies before creating claims." />
      ) : (
        <ul className="divide-y divide-line">
          {payers.map((payer) => (
            <li key={payer.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <div>
                <p className="font-semibold text-ink">{payer.name}</p>
                <p className="text-xs text-ink-muted">
                  {PAYER_TYPE_LABEL[payer.type]} · payer ID {payer.payerCode ?? "not set"} · file within {payer.timelyFilingDays} days · {payer.policyCount} polic{payer.policyCount === 1 ? "y" : "ies"} · {payer.claimCount} claim{payer.claimCount === 1 ? "" : "s"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {!payer.active && <StatusBadge tone="neutral">Inactive</StatusBadge>}
                {editable && <Button size="sm" variant="ghost" onClick={() => setEditing(payer)}>Edit</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <PayerDialog
          payer={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setReload((value) => value + 1);
          }}
        />
      )}
    </Card>
  );
}

function PayerDialog({ payer, onClose, onSaved }: { payer: Payer | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(payer?.name ?? "");
  const [type, setType] = useState<PayerType>(payer?.type ?? "COMMERCIAL");
  const [payerCode, setPayerCode] = useState(payer?.payerCode ?? "");
  const [phone, setPhone] = useState(payer?.phone ?? "");
  const [claimsAddress, setClaimsAddress] = useState(payer?.claimsAddress ?? "");
  const [timelyFilingDays, setTimelyFilingDays] = useState(String(payer?.timelyFilingDays ?? 365));
  const [active, setActive] = useState(payer?.active ?? true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (name.trim().length < 2) return setError("Enter the payer's name.");
    const days = Number(timelyFilingDays);
    if (!Number.isInteger(days) || days < 30 || days > 1095) return setError("Timely filing is between 30 and 1095 days.");
    setPending(true);
    setError("");
    const input = { name: name.trim(), type, payerCode, phone, claimsAddress, timelyFilingDays: days, active };
    try {
      if (payer) await updatePayer(payer.id, input);
      else await createPayer(input);
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The payer could not be saved.");
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={payer ? `Edit ${payer.name}` : "Add payer"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={() => void save()}>Save payer</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-ink sm:col-span-2">
          Name
          <input data-autofocus className={`${fieldControlClass} mt-1.5`} maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="As it appears on patients' cards" />
        </label>
        <label className="block text-sm font-semibold text-ink">
          Type
          <select className={`${fieldControlClass} mt-1.5`} value={type} onChange={(event) => setType(event.target.value as PayerType)}>
            {(Object.keys(PAYER_TYPE_LABEL) as PayerType[]).map((key) => <option key={key} value={key}>{PAYER_TYPE_LABEL[key]}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold text-ink">
          Electronic payer ID <span className="font-normal text-ink-muted">(optional)</span>
          <input className={`${fieldControlClass} mt-1.5 font-mono uppercase`} maxLength={20} value={payerCode} onChange={(event) => setPayerCode(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink">
          Timely filing limit (days)
          <input type="number" min={30} max={1095} className={`${fieldControlClass} mt-1.5`} value={timelyFilingDays} onChange={(event) => setTimelyFilingDays(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink">
          Provider services phone
          <input className={`${fieldControlClass} mt-1.5`} maxLength={40} value={phone} onChange={(event) => setPhone(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink sm:col-span-2">
          Paper claims address
          <textarea rows={2} maxLength={300} className={`${fieldControlClass} mt-1.5`} value={claimsAddress} onChange={(event) => setClaimsAddress(event.target.value)} />
        </label>
        {payer && (
          <label className="flex items-center gap-2 text-sm text-ink sm:col-span-2">
            <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />
            Active (inactive payers can&apos;t be billed)
          </label>
        )}
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}

function FeeScheduleCard({ editable }: { editable: boolean }) {
  const [fees, setFees] = useState<FeeScheduleItem[] | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<FeeScheduleItem | "new" | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listFeeSchedule()
      .then((list) => !cancelled && setFees(list))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The fee schedule could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  return (
    <Card
      title="Fee schedule"
      description="Your standard charge per service. New claim lines are priced from it; charges can still be changed on a claim before it's submitted."
      actions={editable ? <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>Add fee</Button> : undefined}
    >
      {error && <Alert tone="error">{error}</Alert>}
      {!fees ? (
        <div className="flex justify-center py-6 text-brand-blue"><Spinner label="Loading fee schedule" /></div>
      ) : !fees.length ? (
        <EmptyState title="No fees yet" description="Add the services you bill most, such as your office visit codes." />
      ) : (
        <ul className="divide-y divide-line">
          {fees.map((fee) => (
            <li key={fee.id} className="flex items-center justify-between gap-3 py-3 text-sm">
              <div className="min-w-0">
                <p className="font-mono font-semibold text-ink">{fee.codeSystem} {fee.code}</p>
                <p className="truncate text-xs text-ink-muted">{fee.description}</p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                {!fee.active && <StatusBadge tone="neutral">Inactive</StatusBadge>}
                <span className="font-semibold text-ink">{formatMoney(fee.amount)}</span>
                {editable && <Button size="sm" variant="ghost" onClick={() => setEditing(fee)}>Edit</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-ink-muted">CPT descriptions are AMA-licensed and aren&apos;t included in MedSync. Use your practice&apos;s own wording.</p>
      {editing && (
        <FeeDialog
          fee={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setReload((value) => value + 1);
          }}
        />
      )}
    </Card>
  );
}

function FeeDialog({ fee, onClose, onSaved }: { fee: FeeScheduleItem | null; onClose: () => void; onSaved: () => void }) {
  const [codeSystem, setCodeSystem] = useState<ProcedureSystem>(fee?.codeSystem ?? "CPT");
  const [code, setCode] = useState(fee?.code ?? "");
  const [description, setDescription] = useState(fee?.description ?? "");
  const [amount, setAmount] = useState(fee?.amount ?? "");
  const [active, setActive] = useState(fee?.active ?? true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (!fee && !code.trim()) return setError("Enter the code.");
    if (description.trim().length < 3) return setError("Enter a description.");
    if (!(Number(amount) > 0)) return setError("Enter the charge.");
    setPending(true);
    setError("");
    try {
      if (fee) await updateFee(fee.id, { description: description.trim(), amount: Number(amount), active });
      else await createFee({ codeSystem, code: code.trim(), description: description.trim(), amount: Number(amount) });
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The fee could not be saved.");
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={fee ? `Edit ${fee.codeSystem} ${fee.code}` : "Add fee"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={() => void save()}>Save fee</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!fee && (
          <>
            <label className="block text-sm font-semibold text-ink">
              Code set
              <select className={`${fieldControlClass} mt-1.5`} value={codeSystem} onChange={(event) => setCodeSystem(event.target.value as ProcedureSystem)}>
                <option value="CPT">CPT</option>
                <option value="HCPCS">HCPCS Level II</option>
              </select>
            </label>
            <label className="block text-sm font-semibold text-ink">
              Code
              <input data-autofocus className={`${fieldControlClass} mt-1.5 font-mono uppercase`} maxLength={5} value={code} onChange={(event) => setCode(event.target.value)} placeholder={codeSystem === "CPT" ? "99213" : "G0439"} />
            </label>
          </>
        )}
        <label className="block text-sm font-semibold text-ink sm:col-span-2">
          Description
          <input className={`${fieldControlClass} mt-1.5`} maxLength={200} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink">
          Charge ({moneyUnit()})
          <input type="number" min={0.01} step={0.01} className={`${fieldControlClass} mt-1.5`} value={amount} onChange={(event) => setAmount(event.target.value)} />
        </label>
        {fee && (
          <label className="flex items-center gap-2 self-end text-sm text-ink">
            <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />
            Active
          </label>
        )}
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}
