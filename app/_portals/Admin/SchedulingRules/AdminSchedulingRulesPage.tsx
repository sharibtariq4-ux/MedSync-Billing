// Admin portal › Scheduling Rules · route /dashboard/admin/scheduling
// Page: Booking rules per visit type, add-on treatments, online booking window and idle sign-out.
"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import TextField from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import type { VisitType } from "@/app/lib/api-client";
import { VISIT_TYPE_LABEL } from "@/app/lib/labels";
import { moneyLimit, moneyUnit } from "@/app/lib/money";
import { getSchedulingSettings, updateSchedulingSettings, type AddOn, type StaffSchedulingSettings, type VisitTypeRule } from "@/app/lib/scheduling-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const TYPES = Object.keys(VISIT_TYPE_LABEL) as VisitType[];
const numberOrNull = (value: string) => (value.trim() === "" ? null : Number(value));

/** Booking rules per visit type, add-on treatments, online booking window and idle sign-out. */
export default function SchedulingRulesPage() {
  const [settings, setSettings] = useState<StaffSchedulingSettings | null>(null);
  const [rules, setRules] = useState<Record<VisitType, VisitTypeRule> | null>(null);
  const [addOns, setAddOns] = useState<Array<Partial<AddOn> & { key: string }>>([]);
  const [days, setDays] = useState("60");
  const [idle, setIdle] = useState("15");
  const [noShowFee, setNoShowFee] = useState("");
  const [lateCancelFee, setLateCancelFee] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getSchedulingSettings()
      .then((result) => {
        if (cancelled) return;
        setSettings(result);
        setRules(result.rules);
        setAddOns(result.addOns.map((addOn) => ({ ...addOn, key: addOn.id })));
        setDays(String(result.onlineBookingDays));
        setIdle(String(result.idleTimeoutMinutes));
        setNoShowFee(result.missedVisitFees.noShow ?? "");
        setLateCancelFee(result.missedVisitFees.lateCancel ?? "");
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Settings could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  const setRule = (type: VisitType, patch: Partial<VisitTypeRule>) => {
    setSaved(false);
    setRules((current) => (current ? { ...current, [type]: { ...current[type], ...patch } } : current));
  };

  async function save() {
    if (!rules) return;
    setBusy(true);
    setError("");
    try {
      const result = await updateSchedulingSettings({
        rules,
        addOns: addOns.filter((addOn) => addOn.name?.trim()).map((addOn) => ({ id: addOn.id, name: addOn.name?.trim(), minutes: Number(addOn.minutes) || 0, price: addOn.price ? String(addOn.price) : null })),
        onlineBookingDays: Number(days),
        idleTimeoutMinutes: Number(idle),
        noShowFee: noShowFee.trim() ? Number(noShowFee) : null,
        lateCancelFee: lateCancelFee.trim() ? Number(lateCancelFee) : null,
      });
      setSettings(result);
      setRules(result.rules);
      setAddOns(result.addOns.map((addOn) => ({ ...addOn, key: addOn.id })));
      setSaved(true);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Settings could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Scheduling rules"
        description="How each kind of visit is booked: online or by phone only, length, buffer time, notice and daily limits, plus add-on treatments and calendar colours."
        actions={<Button loading={busy} disabled={!rules} onClick={() => void save()}>Save changes</Button>}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {saved && <div className="mb-6"><Alert tone="success">Saved. New bookings follow these rules; existing visits aren&apos;t changed.</Alert></div>}
      {!settings || !rules ? <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div> : (
        <div className="space-y-6">
          <Card title="Visit types" description="Length blank = the provider's default visit length. Notice applies to online bookings only; staff can always book sooner.">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-ink-muted">
                    <th scope="col" className="py-2 pr-3 font-semibold">Visit type</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Book online</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Length (min)</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Buffer after (min)</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Online notice (hours)</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Max per day</th>
                    <th scope="col" className="py-2 pl-2 font-semibold">Colour</th>
                  </tr>
                </thead>
                <tbody>
                  {TYPES.map((type) => {
                    const rule = rules[type];
                    const cell = "w-24 rounded-lg border border-line bg-surface px-2 py-1.5 text-ink";
                    return (
                      <tr key={type} className="border-b border-line">
                        <th scope="row" className="py-2 pr-3 text-left font-semibold text-ink">
                          <span className="mr-2 inline-block size-3 rounded-full align-middle" style={{ backgroundColor: rule.color }} aria-hidden="true" />
                          {VISIT_TYPE_LABEL[type]}
                        </th>
                        <td className="px-2 py-2"><Toggle checked={rule.onlineBookable} onChange={(onlineBookable) => setRule(type, { onlineBookable })} label={`${VISIT_TYPE_LABEL[type]} bookable online`} hideLabel /></td>
                        <td className="px-2 py-2"><input aria-label={`${VISIT_TYPE_LABEL[type]} length`} type="number" min={5} max={240} className={cell} value={rule.minutes ?? ""} placeholder="Default" onChange={(event) => setRule(type, { minutes: numberOrNull(event.target.value) })} /></td>
                        <td className="px-2 py-2"><input aria-label={`${VISIT_TYPE_LABEL[type]} buffer`} type="number" min={0} max={120} className={cell} value={rule.bufferMinutes} onChange={(event) => setRule(type, { bufferMinutes: Number(event.target.value) || 0 })} /></td>
                        <td className="px-2 py-2"><input aria-label={`${VISIT_TYPE_LABEL[type]} notice`} type="number" min={0} max={720} className={cell} value={rule.minNoticeHours} onChange={(event) => setRule(type, { minNoticeHours: Number(event.target.value) || 0 })} /></td>
                        <td className="px-2 py-2"><input aria-label={`${VISIT_TYPE_LABEL[type]} daily limit`} type="number" min={1} max={100} className={cell} value={rule.maxPerDay ?? ""} placeholder="No limit" onChange={(event) => setRule(type, { maxPerDay: numberOrNull(event.target.value) })} /></td>
                        <td className="py-2 pl-2"><input aria-label={`${VISIT_TYPE_LABEL[type]} colour`} type="color" className="h-9 w-14 cursor-pointer rounded border border-line bg-surface" value={rule.color} onChange={(event) => setRule(type, { color: event.target.value })} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <Card
            title="Missed-visit fees"
            description={`Charged when staff mark a no-show, or cancel a visit less than ${settings.missedVisitFees.lateCancelHours} hours before it starts. The fee is added to the patient's account as an unpaid sale; staff can untick it when recording the visit, or void the sale later to waive it. Leave blank for no fee.`}
          >
            <div className="grid max-w-lg gap-4 sm:grid-cols-2">
              <TextField label={`No-show fee (${moneyUnit()})`} type="number" min={0} max={moneyLimit(1000)} step={0.01} value={noShowFee} placeholder="No fee" onChange={(event) => { setSaved(false); setNoShowFee(event.target.value); }} />
              <TextField label={`Late cancellation fee (${moneyUnit()})`} type="number" min={0} max={moneyLimit(1000)} step={0.01} value={lateCancelFee} placeholder="No fee" onChange={(event) => { setSaved(false); setLateCancelFee(event.target.value); }} />
            </div>
            <p className="mt-2 text-xs text-ink-muted">Tell patients about this policy, for example on your intake or consent forms.</p>
          </Card>

          <Card
            title="Add-on treatments"
            description="Extras booked with a visit, such as a hot-stone add-on or extra testing. Their minutes are added to the visit length."
            actions={<Button size="sm" variant="secondary" onClick={() => setAddOns((current) => [...current, { key: `new-${current.length}-${Date.now()}`, name: "", minutes: 15, price: null }])}><Plus className="size-4" aria-hidden="true" /> Add</Button>}
          >
            {!addOns.length ? <p className="text-sm text-ink-muted">No add-ons yet.</p> : (
              <ul className="space-y-2">
                {addOns.map((addOn) => (
                  <li key={addOn.key} className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_120px_120px_auto]">
                    <TextField label="Name" value={addOn.name ?? ""} maxLength={80} onChange={(event) => setAddOns((current) => current.map((row) => (row.key === addOn.key ? { ...row, name: event.target.value } : row)))} />
                    <TextField label="Extra minutes" type="number" min={0} max={120} value={addOn.minutes ?? 0} onChange={(event) => setAddOns((current) => current.map((row) => (row.key === addOn.key ? { ...row, minutes: Number(event.target.value) } : row)))} />
                    <TextField label="Price (optional)" type="number" min={0} step={0.01} value={addOn.price ?? ""} onChange={(event) => setAddOns((current) => current.map((row) => (row.key === addOn.key ? { ...row, price: event.target.value || null } : row)))} />
                    <Button size="sm" variant="ghost" aria-label={`Remove ${addOn.name || "add-on"}`} onClick={() => setAddOns((current) => current.filter((row) => row.key !== addOn.key))}><Trash2 className="size-4" aria-hidden="true" /></Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Online booking and sessions">
            <div className="grid max-w-xl gap-4 sm:grid-cols-2">
              <TextField label="Patients can book up to (days ahead)" type="number" min={1} max={365} value={days} onChange={(event) => setDays(event.target.value)} />
              <TextField label="Sign out after inactivity (minutes)" type="number" min={5} max={240} value={idle} onChange={(event) => setIdle(event.target.value)} hint="Applies to everyone, including the patient portal. 15 minutes is common for health data." />
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
