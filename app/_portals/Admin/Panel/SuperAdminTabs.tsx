// Admin portal › Panel
// Part of this tab: Admin Panel tabs for hospital administrators and plan purchases, plus the plan limits and new hospital dialogs.
"use client";

import { useState, type SubmitEvent } from "react";
import { Building2, KeyRound, Power, Trash2 } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import EmptyState from "@/app/components/ui/EmptyState";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import CredentialsCard, { type ShownCredentials } from "@/app/components/CredentialsCard";
import {
  createHospitalWithAdmin,
  deletePerson,
  getHospitalAdmins,
  getPlans,
  getPurchases,
  newTemporaryPassword,
  setAccountLimits,
  setPersonAccess,
  type AccountType,
  type Cycle,
  type PackagePlan,
  type PanelAccount,
  type SeatLimits,
} from "@/app/lib/accounts-client";
import { formatDate, formatDateTime } from "@/app/lib/labels";
import { Localized, useT } from "@/app/lib/language";
import { bothCurrencies } from "@/app/lib/money";
import { ROLE_LABELS } from "@/app/lib/roles";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import { ConfirmDialog, errorText, Loading, PanelRow, usePanelData, type Confirm, type PanelContext } from "@/app/_portals/Admin/Panel/shared";

/** Plans a new hospital can be made on (an agency is made in Packages). */
const NEW_TYPES: AccountType[] = ["SOLO_DOCTOR", "SMALL_PRACTICE", "HOSPITAL"];

/* ---------- Admins ---------- */

/** Every hospital's administrator, and every single doctor (their own administrator). Super Admin only. */
export function AdminsTab({ context }: { context: PanelContext }) {
  const t = useT();
  const admins = usePanelData("admins", getHospitalAdmins);
  const [creating, setCreating] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [shown, setShown] = useState<ShownCredentials | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const plans = usePanelData("plans", getPlans);

  const q = context.query.q?.toLowerCase() ?? "";
  const rows = (admins.data ?? []).filter((row) =>
    (!context.query.organizationId || row.organization.id === context.query.organizationId) &&
    (!q || [row.name, row.email, row.memberCode, row.organization.name, row.organization.joinCode].some((value) => value?.toLowerCase().includes(q))),
  );

  async function reset(id: string) {
    setBusy(id);
    setMessage(null);
    try {
      const result = await newTemporaryPassword(id);
      const row = admins.data?.find((item) => item.id === id);
      setShown({ hospitalName: result.hospitalName, hospitalCode: result.hospitalCode, adminEmail: result.email, adminId: result.adminId, temporaryPassword: result.temporaryPassword, expiresAt: result.expiresAt, adminRole: row?.role });
      admins.reload();
    } catch (error) {
      setMessage({ tone: "error", text: errorText(error) });
    } finally {
      setBusy("");
    }
  }

  if (!admins.data) return <Loading error={admins.error} />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-ink-muted">{t("Each hospital has one administrator. A single doctor is their own administrator. You can make a new hospital with its administrator here.")}</p>
        <Button size="lg" icon={<Building2 className="size-5" aria-hidden="true" />} onClick={() => setCreating(true)}>{t("New hospital + admin")}</Button>
      </div>
      {message && <Alert tone={message.tone}>{t(message.text)}</Alert>}
      {!rows.length ? <EmptyState title={t("No administrators found")} description={t("Make a hospital with its administrator, or try another search.")} /> : (
        <ul className="space-y-4">
          {rows.map((row) => {
            const off = row.status !== "ACTIVE" || Boolean(row.blockedAt);
            return (
              <PanelRow
                key={row.id}
                id={row.memberCode}
                name={row.name}
                hospital={`${row.organization.name}${row.organization.joinCode ? ` · ${row.organization.joinCode}` : ""}`}
                status={
                  <span className="flex flex-wrap gap-1.5">
                    <StatusBadge tone={off ? "neutral" : "success"}>{t(off ? "Suspended" : "Active")}</StatusBadge>
                    {row.waitingForFirstSignIn && <StatusBadge tone={row.temporaryPasswordExpired ? "danger" : "warning"}>{t(row.temporaryPasswordExpired ? "Temporary password expired" : "Hasn't signed in yet")}</StatusBadge>}
                  </span>
                }
                details={[
                  ["Role", t(row.role === "DOCTOR" ? "Single doctor (administrator)" : ROLE_LABELS[row.role])],
                  ["Email", <span key="email" dir="ltr">{row.email}</span>],
                  ["Hospital email", row.organization.hospitalEmail && <span dir="ltr">{row.organization.hospitalEmail}</span>],
                  ["Last sign-in", row.lastLoginAt ? <span dir="ltr">{formatDateTime(row.lastLoginAt)}</span> : t("Never")],
                  ["Created", <span key="created" dir="ltr">{formatDate(row.createdAt)}</span>],
                ]}
              >
                <Button variant="secondary" icon={<KeyRound className="size-4" aria-hidden="true" />} loading={busy === row.id} disabled={Boolean(busy)}
                  onClick={() => setConfirm({ title: "Make a new temporary password?", text: "The old password stops working and they are signed out. The new one is shown once, and lasts 72 hours.", action: "Make password", run: () => reset(row.id) })}>
                  {t("New temporary password")}
                </Button>
                {off
                  ? <Button variant="secondary" icon={<Power className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setConfirm({ title: "Turn this administrator on?", text: "They can sign in again.", action: "Turn on", run: () => setPersonAccess(row.id, "ON") })}>{t("Turn on")}</Button>
                  : <Button variant="danger" icon={<Power className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setConfirm({ title: "Suspend this administrator?", text: "They are signed out right away and can't sign in until you turn them on again.", action: "Suspend", danger: true, run: () => setPersonAccess(row.id, "OFF") })}>{t("Suspend")}</Button>}
                <Button variant="danger" icon={<Trash2 className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setConfirm({ title: "Delete this administrator?", text: "They are signed out and can't sign in again. The hospital and its records are kept. You can then make a new administrator ID for the hospital.", action: "Delete", danger: true, run: () => deletePerson(row.id) })}>{t("Delete")}</Button>
              </PanelRow>
            );
          })}
        </ul>
      )}
      {creating && plans.data && <NewHospitalDialog plans={plans.data} onClose={() => setCreating(false)} onCreated={() => { admins.reload(); void context.reloadHospitals(); }} />}
      {confirm && <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} onDone={() => { setConfirm(null); admins.reload(); }} />}
      {shown && (
        <Dialog open title={t("New temporary password")} onClose={() => setShown(null)} footer={<Button onClick={() => setShown(null)}>{t("Done")}</Button>}>
          <Localized><CredentialsCard credentials={shown} emailed={false} /></Localized>
        </Dialog>
      )}
    </div>
  );
}

/* ---------- Purchases ---------- */

export function PurchasesTab({ context }: { context: PanelContext }) {
  const t = useT();
  const [status, setStatus] = useState<"" | "TEST" | "PAID">("");
  const purchases = usePanelData(`purchases:${status}`, () => getPurchases(status ? { status } : {}));
  const q = context.query.q?.toLowerCase() ?? "";

  if (!purchases.data) return <Loading error={purchases.error} />;
  const rows = purchases.data.filter((row) => !q || [row.hospitalName, row.buyerEmail, row.buyerPhone, row.hospital?.code, row.admin?.memberCode].some((value) => value?.toLowerCase().includes(q)));
  return (
    <div className="space-y-5">
      <label className="block text-sm font-semibold text-ink">{t("Show")}
        <select className={`${fieldControlClass} mt-1.5 sm:w-60`} value={status} onChange={(event) => setStatus(event.target.value as "" | "TEST" | "PAID")}>
          <option value="">{t("All purchases")}</option>
          <option value="TEST">{t("Test purchases")}</option>
          <option value="PAID">{t("Paid purchases")}</option>
        </select>
      </label>
      {!rows.length ? <EmptyState title={t("No purchases yet")} description={t("Each plan bought on the pricing page shows here.")} /> : (
        <ul className="space-y-4">
          {rows.map((row) => (
            <PanelRow
              key={row.id}
              id={row.hospital?.code ?? null}
              name={row.hospitalName}
              hospital={`${t(row.plan)} · ${t(row.cycle === "YEARLY" ? "Yearly" : "Monthly")}`}
              status={
                <span className="flex flex-wrap gap-1.5">
                  <StatusBadge tone={row.status === "TEST" ? "warning" : "success"}>{t(row.status === "TEST" ? "Test" : "Paid")}</StatusBadge>
                  {row.hospital?.deleted && <StatusBadge tone="neutral">{t("Deleted")}</StatusBadge>}
                </span>
              }
              details={[
                ["Amount", <span key="amount" dir="ltr">{bothCurrencies(row.amount, row.currency)}</span>],
                ["Hospital email", <span key="email" dir="ltr">{row.buyerEmail}</span>],
                ["Phone", <span key="phone" dir="ltr">{row.buyerPhone}</span>],
                ["Admin ID", row.admin?.memberCode && <span dir="ltr">{row.admin.memberCode}</span>],
                ["Admin signed in", row.admin ? t(row.admin.signedIn ? "Yes" : "Not yet") : null],
                ["Bought", <span key="date" dir="ltr">{formatDateTime(row.createdAt)}</span>],
              ]}
            />
          ))}
        </ul>
      )}
      <LoadOlder key={status} rows={purchases.data} load={(after) => getPurchases({ ...(status ? { status } : {}), after })} onLoaded={purchases.setData} />
    </div>
  );
}

/* ---------- Seat limits (who the hospital can add) ---------- */

type SeatKey = keyof SeatLimits;
const SEATS: Array<{ key: SeatKey; label: string; plan: keyof PackagePlan; canTurnOff: boolean }> = [
  { key: "doctors", label: "Doctors (providers)", plan: "maxDoctors", canTurnOff: false },
  { key: "receptionists", label: "Receptionists", plan: "maxReceptionists", canTurnOff: true },
  { key: "billers", label: "Billers", plan: "maxBillers", canTurnOff: true },
  { key: "patientsPerMonth", label: "New patients each month", plan: "maxPatientsPerMonth", canTurnOff: false },
];
type SeatForm = Record<SeatKey, string>;
const planText = (value: unknown) => (value === null || value === undefined ? "Unlimited" : Number(value) === 0 ? "None" : String(value));

/** Blank: the plan's number. 0 or "No …": that role, and its portal, is off for this hospital. */
function SeatFields({ form, onChange, plan, solo }: { form: SeatForm; onChange: (form: SeatForm) => void; plan: PackagePlan | undefined; solo: boolean }) {
  const t = useT();
  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-sm font-semibold text-ink">{t("Who this hospital can add")}</legend>
      <p className="text-sm text-ink-muted">{t("Leave a box empty to use the plan's number. Enter 0, or tick \"None\", to turn that role off.")}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {SEATS.filter((seat) => !solo || seat.key === "patientsPerMonth").map((seat) => {
          const none = form[seat.key] === "0";
          return (
            <div key={seat.key}>
              <TextField
                label={t(seat.label)}
                dir="ltr"
                inputMode="numeric"
                maxLength={8}
                disabled={seat.canTurnOff && none}
                value={form[seat.key]}
                placeholder={`${t("Plan")}: ${t(planText(plan?.[seat.plan]))}`}
                onChange={(event) => onChange({ ...form, [seat.key]: event.target.value })}
                data-seat={seat.key}
              />
              {seat.canTurnOff && (
                <label className="mt-1.5 flex items-center gap-2 text-sm text-ink">
                  <input type="checkbox" className="size-4" checked={none} onChange={(event) => onChange({ ...form, [seat.key]: event.target.checked ? "0" : "" })} />
                  {t(seat.key === "billers" ? "No billers" : "No receptionists")}
                </label>
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

function seatsFrom(form: SeatForm): SeatLimits | string {
  const result = {} as SeatLimits;
  for (const seat of SEATS) {
    const value = form[seat.key].trim();
    if (value && !/^\d+$/.test(value)) return "Limits must be whole numbers, or empty.";
    result[seat.key] = value === "" ? null : Number(value);
  }
  return result;
}

const EMPTY_SEATS: SeatForm = { doctors: "", receptionists: "", billers: "", patientsPerMonth: "" };

/** Changes one account's own limits. */
export function LimitsDialog({ account, plan, onClose, onSaved }: { account: PanelAccount; plan: PackagePlan | undefined; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const own = (key: SeatKey, allowed: number | null | undefined) => (account.custom?.[key] && allowed !== null && allowed !== undefined ? String(allowed) : "");
  const [form, setForm] = useState<SeatForm>({
    doctors: own("doctors", account.limits?.doctors.allowed),
    receptionists: own("receptionists", account.limits?.receptionists.allowed),
    billers: own("billers", account.limits?.billers.allowed),
    patientsPerMonth: own("patientsPerMonth", account.limits?.patientsThisMonth.allowed),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const seats = seatsFrom(form);
    if (typeof seats === "string") return setError(seats);
    setBusy(true);
    setError("");
    try {
      await setAccountLimits(account.id, seats);
      onSaved();
    } catch (saveError) {
      setError(errorText(saveError));
      setBusy(false);
    }
  }

  return (
    <Dialog open size="lg" title={`${t("Limits")}: ${account.name}`} description={t("People already added keep their accounts. Lower limits only stop new ones.")} onClose={onClose}>
      <Localized>
        <form noValidate className="space-y-5" onSubmit={(event) => void submit(event)}>
          <SeatFields form={form} onChange={setForm} plan={plan} solo={account.type === "SOLO_DOCTOR"} />
          {error && <Alert tone="error">{t(error)}</Alert>}
          <Button type="submit" size="lg" fullWidth loading={busy}>{t("Save limits")}</Button>
        </form>
      </Localized>
    </Dialog>
  );
}

/* ---------- New hospital with its administrator ---------- */

export function NewHospitalDialog({ plans, onClose, onCreated }: { plans: PackagePlan[]; onClose: () => void; onCreated: () => void }) {
  const t = useT();
  const [type, setType] = useState<AccountType>("SMALL_PRACTICE");
  const [cycle, setCycle] = useState<Cycle>("MONTHLY");
  const [form, setForm] = useState({ hospitalName: "", hospitalEmail: "", phone: "", firstName: "", lastName: "", price: "" });
  const [country, setCountry] = useState<"PK" | "OTHER">("PK");
  const [seats, setSeats] = useState<SeatForm>(EMPTY_SEATS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [made, setMade] = useState<ShownCredentials | null>(null);
  const plan = plans.find((row) => row.type === type);
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm((current) => ({ ...current, [key]: event.target.value }));

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (form.hospitalName.trim().length < 2) return setError("Enter the hospital's name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.hospitalEmail.trim())) return setError("Enter a valid hospital email.");
    if (form.phone.trim() && !/^\+?[0-9][0-9 -]{6,19}$/.test(form.phone.trim())) return setError("Enter a phone number, such as +92 300 1234567.");
    if (form.price.trim() && !/^\d{1,9}(\.\d{1,2})?$/.test(form.price.trim())) return setError("Enter a valid price, or leave it empty for the plan's price.");
    const limits = seatsFrom(type === "SOLO_DOCTOR" ? { ...EMPTY_SEATS, patientsPerMonth: seats.patientsPerMonth } : seats);
    if (typeof limits === "string") return setError(limits);
    setBusy(true);
    try {
      const result = await createHospitalWithAdmin({
        type, cycle, country, ...limits,
        hospitalName: form.hospitalName.trim(),
        hospitalEmail: form.hospitalEmail.trim(),
        phone: form.phone.trim() || undefined,
        timezone: country === "PK" ? "Asia/Karachi" : Intl.DateTimeFormat().resolvedOptions().timeZone,
        price: form.price.trim() ? Number(form.price) : undefined,
        adminFirstName: form.firstName.trim() || undefined,
        adminLastName: form.lastName.trim() || undefined,
      });
      setMade({ ...result, adminEmail: result.adminEmail ?? result.email });
      onCreated();
    } catch (createError) {
      setError(errorText(createError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open size="lg" title={t(made ? "Hospital and administrator made" : "New hospital + admin")} onClose={onClose}
      footer={made ? <Button onClick={onClose}>{t("Done")}</Button> : undefined}>
      <Localized>
        {made ? <CredentialsCard credentials={made} /> : (
          <form noValidate className="space-y-5" onSubmit={(event) => void submit(event)}>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-ink">{t("Plan")}</legend>
              <div className="grid gap-3 sm:grid-cols-3">
                {NEW_TYPES.map((row) => (
                  <label key={row} className={`cursor-pointer rounded-2xl border p-3 has-focus-visible:ring-2 has-focus-visible:ring-brand-blue ${type === row ? "border-brand-blue bg-brand-blue/5" : "border-line"}`}>
                    <input type="radio" name="new-plan" className="sr-only" checked={type === row} onChange={() => { setType(row); setSeats(EMPTY_SEATS); }} />
                    <span className="block font-bold text-ink">{t(plans.find((item) => item.type === row)?.name ?? row)}</span>
                  </label>
                ))}
              </div>
              {type === "SOLO_DOCTOR" && <p className="mt-2 text-sm text-ink-muted">{t("The doctor is the administrator: one sign-in on the Doctor portal.")}</p>}
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label={t(type === "SOLO_DOCTOR" ? "Clinic or doctor's name" : "Hospital name")} required maxLength={120} value={form.hospitalName} onChange={set("hospitalName")} />
              <TextField label={t("Hospital email")} type="email" dir="ltr" required maxLength={254} value={form.hospitalEmail} onChange={set("hospitalEmail")} hint={t("The administrator signs in with it. Sign-in notices go here.")} />
              <TextField label={t("Phone (optional)")} type="tel" dir="ltr" maxLength={20} value={form.phone} onChange={set("phone")} placeholder="+92 300 1234567" />
              <label className="block text-sm font-semibold text-ink">{t("Country")}
                <select className={`${fieldControlClass} mt-1.5`} value={country} onChange={(event) => setCountry(event.target.value as "PK" | "OTHER")}>
                  <option value="PK">{t("Pakistan (PKR)")}</option>
                  <option value="OTHER">{t("Another country (USD)")}</option>
                </select>
              </label>
              <TextField label={t("Administrator's first name (optional)")} maxLength={80} value={form.firstName} onChange={set("firstName")} />
              <TextField label={t("Administrator's last name (optional)")} maxLength={80} value={form.lastName} onChange={set("lastName")} />
              <label className="block text-sm font-semibold text-ink">{t("Billing cycle")}
                <select className={`${fieldControlClass} mt-1.5`} value={cycle} onChange={(event) => setCycle(event.target.value as Cycle)}>
                  <option value="MONTHLY">{t("Monthly")}</option>
                  <option value="YEARLY">{t("Yearly")}</option>
                </select>
              </label>
              <TextField label={t("Price (optional)")} dir="ltr" inputMode="decimal" maxLength={13} value={form.price} onChange={set("price")}
                placeholder={plan ? `${t("Plan")}: ${cycle === "YEARLY" ? plan.yearlyPrice : plan.monthlyPrice} ${plan.currency}` : ""} />
            </div>
            <SeatFields form={seats} onChange={setSeats} plan={plan} solo={type === "SOLO_DOCTOR"} />
            {error && <Alert tone="error">{t(error)}</Alert>}
            <Button type="submit" size="lg" fullWidth loading={busy} icon={<Building2 className="size-5" aria-hidden="true" />}>{t("Make hospital and administrator")}</Button>
          </form>
        )}
      </Localized>
    </Dialog>
  );
}
