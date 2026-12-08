// Admin portal › Panel
// Part of this tab: Tab 8: every account's package, price, expiry date and how much of each limit is left.
"use client";

import { useState, type SubmitEvent } from "react";
import { ArrowUpDown, Building2, Link2, Pencil, Plus, Power, RefreshCw, SlidersHorizontal, Trash2, X } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import EmptyState from "@/app/components/ui/EmptyState";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import {
  ACCOUNT_TYPE_LABELS,
  addDepartment,
  changePackage,
  connectAgency,
  createAccount,
  deleteDepartment,
  disconnectAgency,
  getAccounts,
  getPlans,
  deleteAccount,
  renewPackage,
  updateAccount,
  updatePlan,
  type AccountType,
  type Cycle,
  type Limit,
  type PackagePlan,
  type PanelAccount,
} from "@/app/lib/accounts-client";
import type { Feature } from "@/app/lib/api-client";
import { formatDate } from "@/app/lib/labels";
import { Localized, useT } from "@/app/lib/language";
import { bothCurrencies } from "@/app/lib/money";
import ExchangeRateCard from "@/app/_portals/Shared/components/ExchangeRateCard";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import PeopleTab from "@/app/_portals/Admin/Panel/PeopleTab";
import { LimitsDialog, NewHospitalDialog } from "@/app/_portals/Admin/Panel/SuperAdminTabs";
import { ROLE_LABELS, type ApiRole } from "@/app/lib/roles";
import { ConfirmDialog, errorText, Loading, PanelRow, usePanelData, type Confirm, type PanelContext } from "@/app/_portals/Admin/Panel/shared";

const TYPES: AccountType[] = ["SOLO_DOCTOR", "SMALL_PRACTICE", "HOSPITAL", "BILLING_AGENCY"];
/** Order for telling an upgrade from a downgrade. An agency is a different kind of account. */
const RANK: Record<AccountType, number> = { SOLO_DOCTOR: 1, SMALL_PRACTICE: 2, HOSPITAL: 3, BILLING_AGENCY: 0 };
const FEATURES: Record<AccountType, string> = {
  SOLO_DOCTOR: "One doctor who is also the administrator. Appointments, doctor-patient chat, payments, QR codes. The doctor does the billing.",
  SMALL_PRACTICE: "Everything in Single Doctor, plus a few doctors, a front desk, one administrator and the Admin Panel.",
  HOSPITAL: "Everything in Single Doctor, plus departments, many doctors, billers, reports and the Admin Panel.",
  BILLING_AGENCY: "Billing only: invoices, payments, billing chat and reports for connected hospitals and doctors.",
};
const PORTALS: ApiRole[] = ["ADMIN", "DOCTOR", "RECEPTIONIST", "BILLING_SPECIALIST", "PATIENT"];
const FEATURE_LIST: Array<[Feature, string]> = [
  ["EMAIL_SHARING", "Send IDs by email"],
  ["WHATSAPP_SHARING", "Send IDs by WhatsApp"],
  ["QR_CODES", "Patient QR codes"],
  ["LOGIN_ACTIVITY", "Login activity"],
];
const ID_HELP = "Next, open the Doctors, Receptionists or Billers tab to create staff IDs.";

/** Tab 8: every account's package, price, expiry date and how much of each limit is left. */
export default function PackagesTab({ context }: { context: PanelContext }) {
  const t = useT();
  const { query, isSuperAdmin } = context;
  const key = JSON.stringify(query);
  const accounts = usePanelData(key, () => getAccounts(query));
  const plans = usePanelData("plans", getPlans);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [creating, setCreating] = useState(false);
  const [changing, setChanging] = useState<PanelAccount | null>(null);
  const [editing, setEditing] = useState<PanelAccount | null>(null);
  const [connecting, setConnecting] = useState<PanelAccount | null>(null);
  const [plan, setPlan] = useState<PackagePlan | null>(null);
  const [limiting, setLimiting] = useState<PanelAccount | null>(null);
  const [making, setMaking] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  function saved(text = "Saved.") {
    setMessage({ tone: "success", text });
    accounts.reload();
    void context.reloadHospitals();
  }

  async function run(id: string, action: () => Promise<unknown>, done?: string) {
    setBusy(id);
    setMessage(null);
    try {
      await action();
      saved(done);
    } catch (error) {
      setMessage({ tone: "error", text: errorText(error) });
    } finally {
      setBusy("");
    }
  }

  if (!accounts.data || !plans.data) return <Loading error={accounts.error || plans.error} />;
  return (
    <div className="space-y-6">
      {message && <Alert tone={message.tone}>{t(message.text)}</Alert>}
      {accounts.error && <Alert tone="error">{t(accounts.error)}</Alert>}

      <section aria-label={t("Packages")}>
        <h2 className="mb-3 text-lg font-bold text-ink">{t("Packages")}</h2>
        <div className="grid gap-4 lg:grid-cols-3">
          {TYPES.map((type) => {
            const row = plans.data!.find((item) => item.type === type);
            if (!row) return null;
            return (
              <Card key={type} title={t(row.name)}>
                <p className="text-sm leading-6 text-ink-muted">{t(FEATURES[type])}</p>
                <p className="mt-3 font-bold text-ink" dir="ltr">{bothCurrencies(row.monthlyPrice, row.currency)} / {t("month")}</p>
                <p className="text-sm text-ink" dir="ltr">{bothCurrencies(row.yearlyPrice, row.currency)} / {t("year")}</p>
                <ul className="mt-3 space-y-1 text-sm text-ink">
                  <PlanLine label="Doctors" value={row.maxDoctors} />
                  <PlanLine label="Receptionists" value={row.maxReceptionists} />
                  <PlanLine label="Billers" value={row.maxBillers} />
                  {type === "BILLING_AGENCY"
                    ? <PlanLine label="Connected hospitals" value={row.maxConnections} />
                    : <PlanLine label="New patients each month" value={row.maxPatientsPerMonth} />}
                </ul>
                <Included portals={row.portals} features={row.features} />
                {isSuperAdmin && <Button className="mt-4" size="sm" variant="secondary" icon={<Pencil className="size-4" aria-hidden="true" />} onClick={() => setPlan(row)}>{t("Change price and limits")}</Button>}
              </Card>
            );
          })}
        </div>
      </section>

      {isSuperAdmin && <ExchangeRateCard />}

      <section aria-label={t("Hospitals, doctors and agencies")}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-ink">{t("Hospitals, doctors and agencies")}</h2>
          {isSuperAdmin && (
            <div className="flex flex-wrap gap-2">
              <Button size="lg" icon={<Building2 className="size-5" aria-hidden="true" />} onClick={() => setMaking(true)}>{t("New hospital + admin")}</Button>
              <Button size="lg" variant="secondary" icon={<Plus className="size-5" aria-hidden="true" />} onClick={() => setCreating(true)}>{t("Create account")}</Button>
            </div>
          )}
        </div>
        {!accounts.data.length ? <EmptyState title={t("No accounts found")} description={t("Try another search.")} /> : (
          <ul className="space-y-4">
            {accounts.data.map((account) => {
              const subscription = account.subscription;
              return (
                <PanelRow
                  key={account.id}
                  id={account.joinCode}
                  name={account.name}
                  hospital={t(account.packageName)}
                  status={
                    <span className="flex flex-wrap gap-1.5">
                      <StatusBadge tone={account.active ? "success" : "neutral"}>{t(account.active ? "On" : "Off")}</StatusBadge>
                      {subscription?.trial && <StatusBadge tone="info">{t("Free trial")}</StatusBadge>}
                      {subscription?.expired && <StatusBadge tone="danger">{t("Expired")}</StatusBadge>}
                    </span>
                  }
                  details={[
                    ["Price", subscription && <span dir="ltr">{bothCurrencies(subscription.price, subscription.currency)} / {t(subscription.cycle === "YEARLY" ? "year" : "month")}</span>],
                    ["Expiry date", subscription ? <span dir="ltr">{formatDate(subscription.expiresAt)}</span> : t("No package set")],
                    ["Hospital email", account.hospitalEmail],
                  ]}
                >
                  <div className="w-full space-y-4">
                    {account.limits && (
                      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        <Usage label="Doctors" limit={account.limits.doctors} />
                        <Usage label="Receptionists" limit={account.limits.receptionists} />
                        <Usage label="Billers" limit={account.limits.billers} />
                        {account.type === "BILLING_AGENCY"
                          ? <Usage label="Connected hospitals" limit={account.limits.connections} />
                          : <Usage label="New patients this month" limit={account.limits.patientsThisMonth} />}
                      </div>
                    )}
                    {account.custom && Object.values(account.custom).some(Boolean) && <p className="text-xs font-semibold text-brand-blue">{t("This account has its own limits, set by the Super Admin.")}</p>}
                    <Included portals={account.portals} features={account.features} />
                    {account.type === "BILLING_AGENCY" && (
                      <Chips title={t("Connected to")} items={account.connectedTo} removeLabel={t("Disconnect")}
                        onRemove={isSuperAdmin ? (item) => setConfirm({ title: "Disconnect this agency?", text: "Its billers are signed out of this hospital and can't open it.", action: "Disconnect", danger: true, run: () => disconnectAgency(account.id, item.id) }) : undefined} />
                    )}
                    {account.agencies.length > 0 && <Chips title={t("Billing agency")} items={account.agencies} removeLabel="" />}
                    {account.type === "HOSPITAL" && <Departments account={account} onChanged={() => saved()} />}
                    {isSuperAdmin && (
                      <div className="flex flex-wrap gap-2">
                        <Button icon={<ArrowUpDown className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setChanging(account)}>{t("Upgrade / Downgrade")}</Button>
                        {subscription && (
                          <Button variant="secondary" icon={<RefreshCw className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setConfirm({ title: "Renew this package?", text: subscription.trial ? "This ends the free trial and starts the paid package after it. Record the customer's payment separately." : subscription.cycle === "YEARLY" ? "This adds one year. Record the customer's payment separately." : "This adds one month. Record the customer's payment separately.", action: "Renew", run: () => renewPackage(account.id) })}>{t(subscription.trial ? "Start paid package" : "Renew")}</Button>
                        )}
                        {account.type === "BILLING_AGENCY" && <Button variant="secondary" icon={<Link2 className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setConnecting(account)}>{t("Connect a hospital")}</Button>}
                        {account.type !== "BILLING_AGENCY" && subscription && <Button variant="secondary" icon={<SlidersHorizontal className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setLimiting(account)}>{t("Limits")}</Button>}
                        <Button variant="secondary" icon={<Pencil className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setEditing(account)}>{t("Edit")}</Button>
                        {account.active
                          ? <Button variant="danger" icon={<Power className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setConfirm({ title: "Turn this account off?", text: "Everyone is signed out of it right away and can't open it. Its records are kept.", action: "Turn off", danger: true, run: () => updateAccount(account.id, { active: false }) })}>{t("Turn off")}</Button>
                          : <Button variant="secondary" icon={<Power className="size-4" aria-hidden="true" />} loading={busy === account.id} disabled={Boolean(busy)} onClick={() => void run(account.id, () => updateAccount(account.id, { active: true }))}>{t("Turn on")}</Button>}
                        <Button variant="danger" icon={<Trash2 className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setConfirm({ title: "Delete this account?", text: "It disappears from the lists, everyone in it is signed out and nobody can open it again. Its patients, bills and history are kept in the database, and the audit log shows who deleted it.", action: "Delete account", danger: true, run: () => deleteAccount(account.id) })}>{t("Delete account")}</Button>
                      </div>
                    )}
                  </div>
                </PanelRow>
              );
            })}
          </ul>
        )}
        <LoadOlder key={key} rows={accounts.data} load={(after) => getAccounts({ ...query, after })} onLoaded={accounts.setData} />
      </section>

      {isSuperAdmin && (
        <section aria-label={t("Hospital Admins")}>
          <h2 className="mb-3 text-lg font-bold text-ink">{t("Hospital Admins")}</h2>
          <PeopleTab role="ADMIN" context={context} />
        </section>
      )}

      {creating && <CreateDialog plans={plans.data} onClose={() => setCreating(false)} onCreated={(code) => { setCreating(false); saved(`${t("Account created.")} ${code}. ${t(ID_HELP)}`); }} />}
      {changing && <PackageDialog account={changing} plans={plans.data} onClose={() => setChanging(null)} onSaved={() => { setChanging(null); saved("Package changed. The new term starts today."); }} />}
      {editing && <EditAccountDialog account={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); saved(); }} />}
      {connecting && <ConnectDialog account={connecting} context={context} onClose={() => setConnecting(null)} onSaved={() => { setConnecting(null); saved(); }} />}
      {plan && <PlanDialog plan={plan} onClose={() => setPlan(null)} onSaved={() => { setPlan(null); plans.reload(); saved("Package saved. Existing accounts keep their agreed price, but the new limits apply now."); }} />}
      {confirm && <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} onDone={() => { setConfirm(null); saved(); }} />}
      {limiting && <LimitsDialog account={limiting} plan={plans.data.find((row) => row.type === limiting.type)} onClose={() => setLimiting(null)} onSaved={() => { setLimiting(null); saved("Limits saved. They apply now."); }} />}
      {making && <NewHospitalDialog plans={plans.data} onClose={() => setMaking(false)} onCreated={() => { accounts.reload(); void context.reloadHospitals(); }} />}
    </div>
  );
}

/** Which portals people can sign in to, and which extras the plan has. */
function Included({ portals, features }: { portals?: ApiRole[]; features?: Feature[] }) {
  const t = useT();
  if (!portals && !features) return null;
  return (
    <div className="mt-3 space-y-2 text-sm">
      {portals && (
        <p className="flex flex-wrap items-center gap-1.5"><span className="text-ink-muted">{t("Portals")}:</span>
          {portals.length ? portals.map((role) => <StatusBadge key={role} tone="info">{t(ROLE_LABELS[role])}</StatusBadge>) : <span className="text-ink">{t("None")}</span>}
        </p>
      )}
      {features && (
        <p className="flex flex-wrap items-center gap-1.5"><span className="text-ink-muted">{t("Extras")}:</span>
          {FEATURE_LIST.map(([key, label]) => <StatusBadge key={key} tone={features.includes(key) ? "success" : "neutral"}>{features.includes(key) ? "" : "🔒 "}{t(label)}</StatusBadge>)}
        </p>
      )}
    </div>
  );
}

function PlanLine({ label, value }: { label: string; value: number | null }) {
  const t = useT();
  return <li className="flex justify-between gap-3"><span>{t(label)}</span><strong>{value === null ? t("Unlimited") : value === 0 ? t("None") : value.toLocaleString("en-US")}</strong></li>;
}

function Usage({ label, limit }: { label: string; limit: Limit }) {
  const t = useT();
  const full = limit.allowed !== null && limit.used >= limit.allowed;
  return (
    <div className={`rounded-xl border p-3 ${full && limit.allowed! > 0 ? "border-amber-500/50 bg-amber-500/5" : "border-line"}`}>
      <p className="text-xs text-ink-muted">{t(label)}</p>
      <p className="font-bold text-ink" dir="ltr">{limit.used.toLocaleString("en-US")} / {limit.allowed === null ? "∞" : limit.allowed.toLocaleString("en-US")}</p>
      <p className="text-xs text-ink-muted">{t("Remaining")}: {limit.remaining === null ? t("Unlimited") : limit.remaining.toLocaleString("en-US")}</p>
      {full && limit.allowed! > 0 && <p className="mt-1 text-xs font-semibold text-amber-700 dark:text-amber-300">{t("Upgrade Package to add more")}</p>}
    </div>
  );
}

function Chips({ title, items, removeLabel, onRemove }: { title: string; items: Array<{ id: string; name: string }>; removeLabel: string; onRemove?: (item: { id: string; name: string }) => void }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-ink-muted">{title}:</span>
      {!items.length && <span className="text-ink">{t("None")}</span>}
      {items.map((item) => (
        <span key={item.id} className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1 text-ink">
          <span dir="auto">{item.name}</span>
          {onRemove && <button type="button" aria-label={`${removeLabel}: ${item.name}`} onClick={() => onRemove(item)} className="rounded-full p-0.5 text-ink-muted hover:text-red-600"><X className="size-3.5" aria-hidden="true" /></button>}
        </span>
      ))}
    </div>
  );
}

function Departments({ account, onChanged }: { account: PanelAccount; onChanged: () => void }) {
  const t = useT();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      setName("");
      onChanged();
    } catch (runError) {
      setError(errorText(runError));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <Chips title={t("Departments")} items={account.departments} removeLabel={t("Delete department")} onRemove={(item) => void run(() => deleteDepartment(item.id))} />
      <form className="flex max-w-md gap-2" onSubmit={(event) => { event.preventDefault(); if (name.trim().length >= 2) void run(() => addDepartment(account.id, name.trim())); }}>
        <input aria-label={t("New department")} placeholder={t("New department")} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} className={`${fieldControlClass} min-w-0 flex-1`} />
        <Button type="submit" variant="secondary" loading={busy} disabled={name.trim().length < 2} icon={<Plus className="size-4" aria-hidden="true" />}>{t("Add")}</Button>
      </form>
      {error && <Alert tone="error">{t(error)}</Alert>}
    </div>
  );
}

/** Saves a form in a window, and shows any error there. */
function useSave(onSaved: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return {
    busy,
    error,
    setError,
    save: async (action: () => Promise<unknown>) => {
      setBusy(true);
      setError("");
      try {
        await action();
        onSaved();
      } catch (saveError) {
        setError(errorText(saveError));
        setBusy(false);
      }
    },
  };
}

const validPrice = (value: string) => /^\d{1,9}(\.\d{1,2})?$/.test(value.trim());

function TypeChoice({ plans, value, onChange }: { plans: PackagePlan[]; value: AccountType | ""; onChange: (type: AccountType) => void }) {
  const t = useT();
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-ink">{t("Package type")} <span className="text-red-600" aria-hidden="true">*</span></legend>
      <div className="grid gap-3">
        {TYPES.map((type) => (
          <label key={type} className={`cursor-pointer rounded-2xl border p-4 has-focus-visible:ring-2 has-focus-visible:ring-brand-blue ${value === type ? "border-brand-blue bg-brand-blue/5" : "border-line"}`}>
            <input type="radio" name="package" className="sr-only" checked={value === type} onChange={() => onChange(type)} />
            <span className="block font-bold text-ink">{t(plans.find((row) => row.type === type)?.name ?? ACCOUNT_TYPE_LABELS[type])}</span>
            <span className="mt-1 block text-sm text-ink-muted">{t(FEATURES[type])}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Billing cycle and price. The price starts as the package's own price. */
function Pricing({ plan, cycle, price, onCycle, onPrice }: { plan: PackagePlan | undefined; cycle: Cycle; price: string; onCycle: (cycle: Cycle) => void; onPrice: (price: string) => void }) {
  const t = useT();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="block text-sm font-semibold text-ink">{t("Billing cycle")}
        <select className={`${fieldControlClass} mt-1.5`} value={cycle} onChange={(event) => onCycle(event.target.value as Cycle)}>
          <option value="MONTHLY">{t("Monthly")}</option>
          <option value="YEARLY">{t("Yearly")}</option>
        </select>
      </label>
      <TextField label={`${t("Price")} (${plan?.currency ?? ""})`} dir="ltr" inputMode="decimal" maxLength={13} value={price} onChange={(event) => onPrice(event.target.value)} />
    </div>
  );
}

const planPrice = (plans: PackagePlan[], type: AccountType | "", cycle: Cycle) => {
  const plan = plans.find((row) => row.type === type);
  return plan ? (cycle === "YEARLY" ? plan.yearlyPrice : plan.monthlyPrice) : "";
};

function CreateDialog({ plans, onClose, onCreated }: { plans: PackagePlan[]; onClose: () => void; onCreated: (code: string) => void }) {
  const t = useT();
  const [type, setType] = useState<AccountType | "">("");
  const [cycle, setCycle] = useState<Cycle>("MONTHLY");
  const [price, setPrice] = useState("");
  const [name, setName] = useState("");
  const [hospitalEmail, setHospitalEmail] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [timezone, setTimezone] = useState("Asia/Karachi");
  const [currency, setCurrency] = useState("PKR");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [timezone];

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!type) return setError("Choose the package type first.");
    if (name.trim().length < 2 || !hospitalEmail.trim()) return setError("Enter the name and the hospital email.");
    if (!validPrice(price)) return setError("Enter a valid price.");
    setBusy(true);
    setError("");
    try {
      const created = await createAccount({
        type, name: name.trim(), hospitalEmail: hospitalEmail.trim(), joinCode: joinCode.trim() || undefined,
        timezone, currency, cycle, price: Number(price),
      });
      onCreated(created.joinCode);
    } catch (createError) {
      setError(errorText(createError));
      setBusy(false);
    }
  }

  return (
    <Dialog open size="lg" title={t("Create account")} onClose={onClose}>
      <Localized>
        <form noValidate onSubmit={submit} className="space-y-5">
          <TypeChoice plans={plans} value={type} onChange={(next) => { setType(next); setPrice(planPrice(plans, next, cycle)); }} />
          {type && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField label={t("Name")} required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="Shifa Hospital" />
                <TextField label={t("Hospital email")} type="email" dir="ltr" required maxLength={254} value={hospitalEmail} onChange={(event) => setHospitalEmail(event.target.value)} hint={t("People enter this to join.")} />
                <TextField label={t("Hospital code (optional)")} dir="ltr" maxLength={20} value={joinCode} onChange={(event) => setJoinCode(event.target.value)} placeholder="SHIFA-123" hint={t("Made for you if you leave it blank.")} />
                <label className="block text-sm font-semibold text-ink">{t("Currency patients are charged in")}
                  <select className={`${fieldControlClass} mt-1.5`} value={currency} onChange={(event) => setCurrency(event.target.value)}>
                    <option value="PKR">PKR</option>
                    <option value="USD">USD</option>
                  </select>
                </label>
                <label className="block text-sm font-semibold text-ink">{t("Time zone")}
                  <select className={`${fieldControlClass} mt-1.5`} value={timezone} onChange={(event) => setTimezone(event.target.value)}>
                    {(zones.includes(timezone) ? zones : [timezone, ...zones]).map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
                  </select>
                </label>
              </div>
              <Pricing plan={plans.find((row) => row.type === type)} cycle={cycle} price={price} onPrice={setPrice} onCycle={(next) => { setCycle(next); setPrice(planPrice(plans, type, next)); }} />
              <p className="text-sm text-ink-muted">{t("Bills show both currencies once there's an exchange rate. US insurance claim files need USD.")}</p>
              <p className="text-sm font-semibold text-ink">{t("The first 7 days are free. Then start the paid package in this tab.")}</p>
            </>
          )}
          {error && <Alert tone="error">{t(error)}</Alert>}
          <Button type="submit" size="lg" fullWidth icon={<Building2 className="size-5" aria-hidden="true" />} loading={busy} disabled={!type}>{t("Create account")}</Button>
        </form>
      </Localized>
    </Dialog>
  );
}

function PackageDialog({ account, plans, onClose, onSaved }: { account: PanelAccount; plans: PackagePlan[]; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const [type, setType] = useState<AccountType>(account.type);
  const [cycle, setCycle] = useState<Cycle>(account.subscription?.cycle ?? "MONTHLY");
  const [price, setPrice] = useState(account.subscription?.price ?? planPrice(plans, account.type, "MONTHLY"));
  const { busy, error, setError, save } = useSave(onSaved);
  const label = type === account.type ? "Save package" : RANK[type] > RANK[account.type] ? "Upgrade package" : "Downgrade package";
  return (
    <Dialog open size="lg" title={`${t("Upgrade / Downgrade")}: ${account.name}`} onClose={onClose}>
      <Localized>
        <form noValidate className="space-y-5" onSubmit={(event) => {
          event.preventDefault();
          if (!validPrice(price)) return setError("Enter a valid price.");
          void save(() => changePackage(account.id, { type, cycle, price: Number(price) }));
        }}>
          <TypeChoice plans={plans} value={type} onChange={(next) => { setType(next); setPrice(planPrice(plans, next, cycle)); }} />
          <Pricing plan={plans.find((row) => row.type === type)} cycle={cycle} price={price} onPrice={setPrice} onCycle={(next) => { setCycle(next); setPrice(planPrice(plans, type, next)); }} />
          <p className="text-sm text-ink-muted">{t("A new term starts today. Days left on the old package aren't added.")}</p>
          {account.type === "SOLO_DOCTOR" && type === "HOSPITAL" && <Alert tone="info">{t("After this upgrade, the doctor can't do the billing. Add a biller or connect a billing agency.")}</Alert>}
          {error && <Alert tone="error">{t(error)}</Alert>}
          <Button type="submit" size="lg" fullWidth loading={busy}>{t(label)}</Button>
        </form>
      </Localized>
    </Dialog>
  );
}

function EditAccountDialog({ account, onClose, onSaved }: { account: PanelAccount; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const [name, setName] = useState(account.name);
  const [hospitalEmail, setHospitalEmail] = useState(account.hospitalEmail ?? "");
  const [joinCode, setJoinCode] = useState(account.joinCode ?? "");
  const { busy, error, save } = useSave(onSaved);
  return (
    <Dialog open title={`${t("Edit")}: ${account.name}`} onClose={onClose}>
      <Localized>
        <form noValidate className="space-y-4" onSubmit={(event) => {
          event.preventDefault();
          void save(() => updateAccount(account.id, {
            ...(name.trim() !== account.name ? { name: name.trim() } : {}),
            ...(hospitalEmail.trim() && hospitalEmail.trim() !== account.hospitalEmail ? { hospitalEmail: hospitalEmail.trim() } : {}),
            ...(joinCode.trim() && joinCode.trim() !== account.joinCode ? { joinCode: joinCode.trim() } : {}),
          }));
        }}>
          <TextField label={t("Name")} required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
          <TextField label={t("Hospital email")} type="email" dir="ltr" maxLength={254} value={hospitalEmail} onChange={(event) => setHospitalEmail(event.target.value)} />
          <TextField label={t("Hospital code")} dir="ltr" maxLength={20} value={joinCode} onChange={(event) => setJoinCode(event.target.value)} hint={t("If you change it, the old code stops working.")} />
          {error && <Alert tone="error">{t(error)}</Alert>}
          <Button type="submit" size="lg" fullWidth loading={busy}>{t("Save")}</Button>
        </form>
      </Localized>
    </Dialog>
  );
}

function ConnectDialog({ account, context, onClose, onSaved }: { account: PanelAccount; context: PanelContext; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const [choice, setChoice] = useState("");
  const { busy, error, save } = useSave(onSaved);
  const connected = new Set(account.connectedTo.map((row) => row.id));
  const options = context.hospitals.filter((row) => row.status === "ACTIVE" && row.accountType !== "BILLING_AGENCY" && !connected.has(row.id));
  return (
    <Dialog open title={`${t("Connect a hospital")}: ${account.name}`} description={t("Each of this agency's active billers can then work on this hospital's billing.")} onClose={onClose}>
      <Localized className="space-y-4">
        <label className="block text-sm font-semibold text-ink">{t("Hospital or solo doctor")}
          <select className={`${fieldControlClass} mt-1.5`} value={choice} onChange={(event) => setChoice(event.target.value)}>
            <option value="">{t("Choose")}</option>
            {options.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select>
        </label>
        <p className="text-sm text-ink-muted">{t("Connect them only if this hospital has agreed. Where HIPAA applies, they need a BAA.")}</p>
        {error && <Alert tone="error">{t(error)}</Alert>}
        <Button size="lg" fullWidth disabled={!choice} loading={busy} onClick={() => void save(() => connectAgency(account.id, choice))}>{t("Connect")}</Button>
      </Localized>
    </Dialog>
  );
}

function PlanDialog({ plan, onClose, onSaved }: { plan: PackagePlan; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const text = (value: number | null) => (value === null ? "" : String(value));
  const [form, setForm] = useState({
    name: plan.name, monthlyPrice: plan.monthlyPrice, yearlyPrice: plan.yearlyPrice, currency: plan.currency,
    maxDoctors: text(plan.maxDoctors), maxReceptionists: text(plan.maxReceptionists), maxBillers: text(plan.maxBillers),
    maxPatientsPerMonth: text(plan.maxPatientsPerMonth), maxConnections: text(plan.maxConnections),
  });
  const [portals, setPortals] = useState<ApiRole[]>(plan.portals ?? PORTALS);
  const [features, setFeatures] = useState<Feature[]>(plan.features ?? FEATURE_LIST.map(([key]) => key));
  const toggle = <T,>(list: T[], value: T, on: boolean) => (on ? [...list.filter((item) => item !== value), value] : list.filter((item) => item !== value));
  const { busy, error, setError, save } = useSave(onSaved);
  const limits = [
    ["maxDoctors", "Doctors"], ["maxReceptionists", "Receptionists"], ["maxBillers", "Billers"],
    ["maxPatientsPerMonth", "New patients each month"], ["maxConnections", "Connected hospitals"],
  ] as const;
  const field = (key: keyof typeof form, label: string, props: Partial<React.ComponentProps<typeof TextField>> = {}) => (
    <TextField key={key} label={t(label)} dir="ltr" maxLength={12} value={form[key]} onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))} {...props} />
  );
  const number = (value: string) => (value.trim() === "" ? null : Number(value));
  return (
    <Dialog open size="lg" title={`${t("Change price and limits")}: ${plan.name}`} description={t("Leave a limit blank for unlimited.")} onClose={onClose}>
      <Localized>
        <form noValidate className="space-y-5" onSubmit={(event) => {
          event.preventDefault();
          if (!validPrice(form.monthlyPrice) || !validPrice(form.yearlyPrice)) return setError("Enter valid prices.");
          if (limits.some(([key]) => form[key].trim() && !/^\d+$/.test(form[key].trim()))) return setError("Limits must be whole numbers, or blank.");
          void save(() => updatePlan(plan.type, {
            name: form.name.trim(), currency: form.currency.trim().toUpperCase(),
            monthlyPrice: Number(form.monthlyPrice), yearlyPrice: Number(form.yearlyPrice),
            maxDoctors: number(form.maxDoctors), maxReceptionists: number(form.maxReceptionists), maxBillers: number(form.maxBillers),
            maxPatientsPerMonth: number(form.maxPatientsPerMonth), maxConnections: number(form.maxConnections),
            portals: PORTALS.filter((role) => portals.includes(role)), features: FEATURE_LIST.map(([key]) => key).filter((key) => features.includes(key)),
          }));
        }}>
          <div className="grid gap-4 sm:grid-cols-2">
            {field("name", "Name", { maxLength: 60, dir: "auto" })}
            {field("currency", "Currency", { maxLength: 3 })}
            {field("monthlyPrice", "Monthly price", { inputMode: "decimal" })}
            {field("yearlyPrice", "Yearly price", { inputMode: "decimal" })}
            {limits.map(([key, label]) => field(key, label, { inputMode: "numeric" }))}
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-ink">{t("Portals people can sign in to")}</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {PORTALS.map((role) => (
                <label key={role} className="flex items-center gap-2 text-sm text-ink">
                  <input type="checkbox" className="size-4" checked={portals.includes(role)} onChange={(event) => setPortals((current) => toggle(current, role, event.target.checked))} />
                  {t(ROLE_LABELS[role])}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-ink">{t("Extras in this plan")}</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {FEATURE_LIST.map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-sm text-ink">
                  <input type="checkbox" className="size-4" checked={features.includes(key)} onChange={(event) => setFeatures((current) => toggle(current, key, event.target.checked))} />
                  {t(label)}
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-ink-muted">{t("Hospitals on this plan see the others locked, with \"Upgrade your plan\".")}</p>
          </fieldset>
          {error && <Alert tone="error">{t(error)}</Alert>}
          <Button type="submit" size="lg" fullWidth loading={busy}>{t("Save")}</Button>
        </form>
      </Localized>
    </Dialog>
  );
}
