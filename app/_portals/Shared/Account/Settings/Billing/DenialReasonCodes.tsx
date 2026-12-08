// Shared by several portals › Account › Settings › Billing
// Part of this tab: How denial reason codes map to categories.
"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass, inlineFieldClass } from "@/app/components/ui/TextField";
import {
  listDenialReasonCodes,
  resetDenialReasonCode,
  saveDenialReasonCode,
  type DenialCategory,
  type DenialReasonCode,
} from "@/app/lib/api-client";
import { DENIAL_CATEGORY } from "@/app/lib/labels";

/**
 * How denial reason codes map to categories. MedSync ships a starting list in its
 * own words; the practice can change any entry or add codes.
 */
export default function DenialReasonCodesCard({ editable }: { editable: boolean }) {
  const [codes, setCodes] = useState<DenialReasonCode[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<DenialReasonCode | "new" | null>(null);

  useEffect(() => {
    listDenialReasonCodes()
      .then(setCodes)
      .catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Reason codes could not be loaded."));
  }, []);

  const reset = async (code: string) => {
    if (!window.confirm(`Return code ${code} to MedSync's default?`)) return;
    try {
      setCodes(await resetDenialReasonCode(code));
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : "The code could not be reset.");
    }
  };

  const needle = filter.trim().toLowerCase();
  const visible = (codes ?? []).filter(
    (row) => !needle || row.code.toLowerCase().includes(needle) || row.label.toLowerCase().includes(needle) || DENIAL_CATEGORY[row.category].toLowerCase().includes(needle),
  );

  return (
    <Card
      title="Denial reason codes"
      description="How claim adjustment reason codes (CARC) map to denial categories for Denial insights and claim warnings. Descriptions are MedSync's short summaries, not the official code text; change any of them to match your payers."
      actions={
        <div className="flex flex-wrap gap-2">
          <input aria-label="Filter reason codes" placeholder="Filter codes" className={`${inlineFieldClass} w-40 py-2`} value={filter} onChange={(event) => setFilter(event.target.value)} />
          {editable && <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>Add code</Button>}
        </div>
      }
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      {!codes ? (
        error ? null : <div className="flex justify-center py-8 text-brand-blue"><Spinner label="Loading reason codes" /></div>
      ) : (
        <div className="-mx-5 max-h-[28rem] overflow-auto sm:-mx-6">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="sticky top-0 border-b border-line bg-surface text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                <th scope="col" className="px-5 py-2 font-semibold sm:px-6">Code</th>
                <th scope="col" className="px-3 py-2 font-semibold">Description</th>
                <th scope="col" className="px-3 py-2 font-semibold">Category</th>
                {editable && <th scope="col" className="px-5 py-2 text-right font-semibold sm:px-6"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visible.map((row) => (
                <tr key={row.code}>
                  <td className="px-5 py-2.5 font-mono font-semibold text-ink sm:px-6">{row.code}</td>
                  <td className="px-3 py-2.5 text-ink">
                    {row.label}
                    {row.customized && <span className="ml-2"><StatusBadge tone="info">Customized</StatusBadge></span>}
                  </td>
                  <td className="px-3 py-2.5 text-ink">{DENIAL_CATEGORY[row.category]}</td>
                  {editable && (
                    <td className="whitespace-nowrap px-5 py-2.5 text-right sm:px-6">
                      <button type="button" className="font-semibold text-brand-blue hover:text-teal" onClick={() => setEditing(row)}>Edit</button>
                      {row.customized && (
                        <button type="button" className="ml-3 text-ink-muted hover:text-ink" onClick={() => void reset(row.code)}>
                          {row.builtIn ? "Reset" : "Remove"}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {!visible.length && <p className="px-5 py-4 text-sm text-ink-muted sm:px-6">No codes match.</p>}
        </div>
      )}
      {editing && (
        <ReasonCodeDialog
          row={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            setCodes(next);
            setEditing(null);
          }}
        />
      )}
    </Card>
  );
}

function ReasonCodeDialog({ row, onClose, onSaved }: { row: DenialReasonCode | null; onClose: () => void; onSaved: (codes: DenialReasonCode[]) => void }) {
  const [code, setCode] = useState(row?.code ?? "");
  const [category, setCategory] = useState<DenialCategory>(row?.category ?? "OTHER");
  const [label, setLabel] = useState(row?.label ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    setPending(true);
    setError("");
    try {
      onSaved(await saveDenialReasonCode(code.trim(), { category, label }));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The code could not be saved.");
      setPending(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={row ? `Reason code ${row.code}` : "Add a reason code"}
      description={row?.builtIn ? `MedSync's default: ${DENIAL_CATEGORY[row.builtIn.category]} · ${row.builtIn.label}` : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={() => void save()} disabled={!code.trim() || label.trim().length < 3}>Save</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-ink">
          Code
          <input className={`${fieldControlClass} mt-1.5 font-mono`} value={code} disabled={Boolean(row)} placeholder="e.g. 197 or CO-197" maxLength={12} onChange={(event) => setCode(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink">
          Category
          <select className={`${fieldControlClass} mt-1.5`} value={category} onChange={(event) => setCategory(event.target.value as DenialCategory)}>
            {(Object.keys(DENIAL_CATEGORY) as DenialCategory[]).map((key) => <option key={key} value={key}>{DENIAL_CATEGORY[key]}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold text-ink sm:col-span-2">
          Description
          <input className={`${fieldControlClass} mt-1.5`} value={label} maxLength={160} onChange={(event) => setLabel(event.target.value)} />
        </label>
      </div>
      <p className="mt-3 text-xs text-ink-muted">Denials without a category set by hand use this right away, in reports and claim warnings.</p>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}
