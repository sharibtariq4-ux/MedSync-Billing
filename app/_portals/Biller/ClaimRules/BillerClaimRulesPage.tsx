// Biller portal › Claim Rules · route /dashboard/billing/claim-rules
// Page: Custom claim edits: the practice's own rules (by payer and service code), checked with the built-in scrubber every time a claim is validated.
"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import { listPayers, type Payer } from "@/app/lib/api-client";
import { createClaimRule, deleteClaimRule, listClaimRules, updateClaimRule, type ClaimRule } from "@/app/lib/billing-edi-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const message = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);
type RuleType = { type: string; description: string };

/**
 * Custom claim edits: the practice's own rules (by payer and service code), checked
 * with the built-in scrubber every time a claim is validated.
 */
export default function ClaimRulesPage() {
  const [rules, setRules] = useState<ClaimRule[] | null>(null);
  const [types, setTypes] = useState<RuleType[]>([]);
  const [payers, setPayers] = useState<Payer[]>([]);
  const [editing, setEditing] = useState<ClaimRule | "new" | null>(null);
  const [error, setError] = useState("");

  const apply = useCallback(([result, payerList]: [{ rules: ClaimRule[]; types: RuleType[] }, Payer[]]) => {
    setRules(result.rules);
    setTypes(result.types);
    setPayers(payerList);
  }, []);

  const load = useCallback(async () => {
    try {
      apply(await Promise.all([listClaimRules(), listPayers()]));
    } catch (loadError) {
      setError(message(loadError, "Claim rules could not be loaded."));
    }
  }, [apply]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listClaimRules(), listPayers()])
      .then((data) => !cancelled && apply(data))
      .catch((loadError: unknown) => !cancelled && setError(message(loadError, "Claim rules could not be loaded.")));
    return () => {
      cancelled = true;
    };
  }, [apply]);

  async function toggle(rule: ClaimRule) {
    try {
      await updateClaimRule(rule.id, { active: !rule.active });
      await load();
    } catch (toggleError) {
      setError(message(toggleError, "The rule could not be changed."));
    }
  }

  async function remove(rule: ClaimRule) {
    try {
      await deleteClaimRule(rule.id);
      await load();
    } catch (removeError) {
      setError(message(removeError, "The rule could not be deleted."));
    }
  }

  const describe = (type: string) => types.find((candidate) => candidate.type === type)?.description ?? type;

  return (
    <>
      <PageHeader
        eyebrow="Billing configuration"
        title="Claim rules"
        description="Your own claim edits, on top of the built-in checks. They run whenever a claim is validated, so payer-specific mistakes are caught before submission."
        actions={<Button onClick={() => setEditing("new")} icon={<Plus className="size-4" aria-hidden="true" />}>New rule</Button>}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      <Card>
        {!rules ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading" /></div>
        ) : !rules.length ? (
          <p className="text-sm text-ink-muted">
            No custom rules yet. Examples: &ldquo;99214 needs modifier 25 for Demo Health Plan&rdquo;, &ldquo;97110 at most 4 units&rdquo;, or &ldquo;MRI codes need a prior authorization&rdquo;.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {rules.map((rule) => (
              <li key={rule.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEditing(rule)}>
                  <p className="font-semibold text-ink hover:text-brand-blue">{rule.name}</p>
                  <p className="text-xs text-ink-muted">
                    {describe(rule.ruleType)}
                    {rule.serviceCode ? ` · code ${rule.serviceCode}` : ""}
                    {rule.value ? ` · value ${rule.value}` : ""}
                    {` · ${rule.payerName ?? "all payers"}`}
                  </p>
                </button>
                <div className="flex items-center gap-2">
                  <StatusBadge tone={rule.severity === "error" ? "danger" : "warning"}>{rule.severity === "error" ? "Blocks approval" : "Warning"}</StatusBadge>
                  <Toggle label={`${rule.name} active`} hideLabel checked={rule.active} onChange={() => toggle(rule)} />
                  <Button size="sm" variant="ghost" aria-label={`Delete ${rule.name}`} onClick={() => remove(rule)}><Trash2 className="size-4" aria-hidden="true" /></Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {editing && (
        <RuleDialog
          rule={editing === "new" ? null : editing}
          types={types}
          payers={payers}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
    </>
  );
}

function RuleDialog({ rule, types, payers, onClose, onSaved }: { rule: ClaimRule | null; types: RuleType[]; payers: Payer[]; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    name: rule?.name ?? "",
    ruleType: rule?.ruleType ?? types[0]?.type ?? "REQUIRE_MODIFIER",
    payerId: rule?.payerId ?? "",
    serviceCode: rule?.serviceCode ?? "",
    value: rule?.value ?? "",
    severity: rule?.severity ?? "error",
    message: rule?.message ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const needsValue = form.ruleType !== "REQUIRE_PRIOR_AUTH";

  async function save() {
    setSaving(true);
    setError("");
    const input = {
      name: form.name.trim(),
      ruleType: form.ruleType,
      payerId: form.payerId || null,
      serviceCode: form.serviceCode.trim() || null,
      value: needsValue ? form.value.trim() || null : null,
      severity: form.severity as "error" | "warning",
      message: form.message.trim() || null,
    };
    try {
      if (rule) await updateClaimRule(rule.id, input);
      else await createClaimRule(input);
      onSaved();
    } catch (saveError) {
      setError(message(saveError, "The rule could not be saved."));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title={rule ? "Edit claim rule" : "New claim rule"}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving} loadingLabel="Saving…">Save rule</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Name" placeholder="99214 needs modifier 25" value={form.name} maxLength={120} onChange={(event) => set("name", event.target.value)} />
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-ink">Rule</span>
          <select className={fieldControlClass} value={form.ruleType} onChange={(event) => set("ruleType", event.target.value)}>
            {types.map((type) => <option key={type.type} value={type.type}>{type.description}</option>)}
          </select>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Service code"
            hint={form.ruleType === "REQUIRE_PRIOR_AUTH" ? "Empty applies to every claim." : "CPT or HCPCS code."}
            value={form.serviceCode}
            maxLength={10}
            onChange={(event) => set("serviceCode", event.target.value.toUpperCase())}
          />
          {needsValue && <TextField label="Value" value={form.value} maxLength={20} onChange={(event) => set("value", event.target.value)} />}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-ink">Payer</span>
            <select className={fieldControlClass} value={form.payerId} onChange={(event) => set("payerId", event.target.value)}>
              <option value="">All payers</option>
              {payers.map((payer) => <option key={payer.id} value={payer.id}>{payer.name}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-ink">When it fails</span>
            <select className={fieldControlClass} value={form.severity} onChange={(event) => set("severity", event.target.value)}>
              <option value="error">Block approval</option>
              <option value="warning">Show a warning</option>
            </select>
          </label>
        </div>
        <TextField label="Message (optional)" hint="Shown on the claim instead of the default text." value={form.message} maxLength={300} onChange={(event) => set("message", event.target.value)} />
      </div>
    </Dialog>
  );
}
