"use client";

import Link from "next/link";
import { useState, type SubmitEvent } from "react";
import { Ban, Building2, CalendarPlus, Check, IdCard, Pencil, Power, Trash2, UserPlus, X } from "lucide-react";
import Alert from "../../../components/ui/Alert";
import Button from "../../../components/ui/Button";
import Dialog from "../../../components/ui/Dialog";
import EmptyState from "../../../components/ui/EmptyState";
import PhoneField, { phoneError } from "../../../components/ui/PhoneField";
import StatusBadge from "../../../components/ui/StatusBadge";
import TextField, { fieldControlClass } from "../../../components/ui/TextField";
import Toggle from "../../../components/ui/Toggle";
import {
  addDoctorHospital,
  approvePerson,
  createMemberId,
  deleteMemberId,
  editPerson,
  extendPatientPlan,
  getPanelPeople,
  rejectPerson,
  removeDoctorHospital,
  setPersonAccess,
  setPersonChat,
  SHIFTS,
  type PanelPerson,
} from "../../../lib/accounts-client";
import { useAuth } from "../../../lib/auth/AuthProvider";
import { formatDate } from "../../../lib/labels";
import { Localized, useT } from "../../../lib/language";
import type { ApiRole } from "../../../lib/roles";
import LoadOlder from "../../components/LoadOlder";
import { AccessBadge, ConfirmDialog, errorText, Loading, PanelRow, usePanelData, type Confirm, type PanelContext } from "./shared";

const NEW_ID: Partial<Record<ApiRole, string>> = {
  DOCTOR: "Create Doctor ID",
  RECEPTIONIST: "Create Receptionist ID",
  BILLING_SPECIALIST: "Create Biller ID",
  ADMIN: "Create Admin ID",
};

/** Patients, doctors, receptionists, billers and hospital administrators. */
export default function PeopleTab({ role, context }: { role: ApiRole; context: PanelContext }) {
  const t = useT();
  const { user } = useAuth();
  const { query, isSuperAdmin, hospitals } = context;
  const key = JSON.stringify([role, query]);
  const { data, error, reload, setData } = usePanelData(key, () => getPanelPeople(role, query));
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [editing, setEditing] = useState<PanelPerson | null>(null);
  const [assigning, setAssigning] = useState<PanelPerson | null>(null);
  const [creating, setCreating] = useState(false);
  const isPatient = role === "PATIENT";
  const isDoctor = role === "DOCTOR";
  const canCreate = !isPatient && (role !== "ADMIN" || isSuperAdmin);

  async function run(id: string, action: () => Promise<unknown>, done: string) {
    setBusy(id);
    setMessage(null);
    try {
      await action();
      setMessage({ tone: "success", text: done });
      reload();
      void context.reloadHospitals();
    } catch (runError) {
      setMessage({ tone: "error", text: errorText(runError) });
    } finally {
      setBusy("");
    }
  }

  function askAccess(person: PanelPerson, access: "OFF" | "BLOCKED") {
    const block = access === "BLOCKED";
    setConfirm({
      title: block ? "Block this person?" : "Turn this access off?",
      text: "They're signed out of this hospital right away and can't open it until you turn access on again. Their records are kept.",
      action: block ? "Block" : "Turn off",
      danger: true,
      run: () => setPersonAccess(person.userId!, access),
    });
  }

  if (!data) return <Loading error={error} />;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-3">
        {isPatient && (
          // New patients go to the hospital that's open now.
          <>
            <Link href="/dashboard/patients?add=1" className="medsync-primary-action inline-flex h-12 items-center gap-2 rounded-xl px-5 text-sm font-semibold text-white"><UserPlus className="size-5" aria-hidden="true" /> {t("Add New Patient")}</Link>
            <p className="self-center text-sm text-ink-muted">{t("New patients are added to")} <strong dir="auto">{user.organization.name}</strong>.</p>
          </>
        )}
        {canCreate && <Button size="lg" icon={<IdCard className="size-5" aria-hidden="true" />} onClick={() => setCreating(true)}>{t(NEW_ID[role] ?? "Create ID")}</Button>}
      </div>
      {(error || message) && <Alert tone={error ? "error" : message!.tone}>{t(error || message!.text)}</Alert>}

      {data.requests.length > 0 && (
        <section aria-label={t("Requests")}>
          <h2 className="mb-3 text-lg font-bold text-ink">{t(isDoctor ? "Doctor enrollment" : "Requests")}</h2>
          <ul className="space-y-3">
            {data.requests.map((request) => (
              <PanelRow
                key={request.id}
                id={request.memberCode}
                name={request.name}
                hospital={request.hospital.name}
                status={<StatusBadge tone={request.enrollment === "PENDING" ? "warning" : "danger"}>{t(request.enrollment === "PENDING" ? "Pending" : "Rejected")}</StatusBadge>}
                details={[
                  ["Father's name", request.fatherName],
                  ["Phone", request.phone && <span dir="ltr">{request.phone}</span>],
                  ["Email", request.email],
                  ["Speciality", request.specialty],
                  ["Experience", request.experienceYears === null ? null : `${request.experienceYears} ${t("years")}`],
                  ["Qualification", request.qualification],
                  ["License", request.licenseNumber],
                  ["Request", request.joiningAnotherHospital ? t("Wants to join one more hospital") : null],
                ]}
              >
                {request.enrollment === "PENDING" && (
                  <>
                    <Button icon={<Check className="size-4" aria-hidden="true" />} loading={busy === request.id} disabled={Boolean(busy)} onClick={() => void run(request.id, () => approvePerson(request.id), "Approved.")}>{t("Approve")}</Button>
                    <Button variant="danger" icon={<X className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setConfirm({ title: "Reject this request?", text: "They can't use this hospital. They can send a new request later.", action: "Reject", danger: true, run: () => rejectPerson(request.id) })}>{t("Reject")}</Button>
                    {isPatient && <p className="self-center text-sm text-ink-muted">{t("Check who they are before you approve. Approving gives them this patient's record.")}</p>}
                  </>
                )}
              </PanelRow>
            ))}
          </ul>
        </section>
      )}

      {data.openIds.length > 0 && (
        <section aria-label={t("IDs not used yet")}>
          <h2 className="mb-3 text-lg font-bold text-ink">{t("IDs not used yet")}</h2>
          <ul className="space-y-3">
            {data.openIds.map((row) => (
              <PanelRow key={row.code} id={row.code} name={row.name} hospital={row.hospital.name} status={<StatusBadge tone="info">{t("Ready for sign-up")}</StatusBadge>} details={[["Email", row.email], ["Phone", row.phone && <span dir="ltr">{row.phone}</span>]]}>
                <Button variant="danger" icon={<Trash2 className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setConfirm({ title: "Delete this ID?", text: "Nobody can sign up with it, and it's never given to anyone else.", action: "Delete ID", danger: true, run: () => deleteMemberId(row.code) })}>{t("Delete ID")}</Button>
              </PanelRow>
            ))}
          </ul>
        </section>
      )}

      <section aria-label={t("People")}>
        {(data.requests.length > 0 || data.openIds.length > 0) && <h2 className="mb-3 text-lg font-bold text-ink">{t("People")}</h2>}
        {!data.rows.length ? <EmptyState title={t("Nobody was found.")} description={t("Try another search.")} /> : (
          <ul className="space-y-3">
            {data.rows.map((person) => {
              const on = person.access === "ON";
              const isMe = person.userId === user.id;
              const locked = person.offByPlatform && !isSuperAdmin;
              return (
                <PanelRow
                  key={person.id}
                  id={person.memberCode}
                  name={person.name}
                  hospital={isDoctor && person.hospitals.length > 1 ? person.hospitals.map((row) => row.name).join(" + ") : person.hospital.name}
                  status={
                    <span className="flex flex-wrap gap-1.5">
                      {isDoctor && <StatusBadge tone="success">{t("Approved")}</StatusBadge>}
                      <AccessBadge access={person.access} />
                    </span>
                  }
                  details={[
                    ["Father's name", person.fatherName],
                    ["Phone", person.phone && <span dir="ltr">{person.phone}</span>],
                    ["This row's hospital", isDoctor && person.hospitals.length > 1 ? person.hospital.name : null],
                    ["Doctor", person.doctor],
                    ["Speciality", person.specialty],
                    ["Experience", person.experienceYears == null ? null : `${person.experienceYears} ${t("years")}`],
                    ["Department", person.department?.name],
                    ["Shift", person.shift ? t(person.shift) : null],
                    [person.plan?.trial ? "Free trial ends" : "Plan ends", person.plan && <span dir="ltr">{formatDate(person.plan.endsAt)}{person.plan.ended ? ` · ${t("Ended")}` : ""}</span>],
                    ["Works through", person.viaAgency ? t("Billing agency") : null],
                  ]}
                >
                  {person.userId && person.access !== "PENDING" && !isMe && (
                    <>
                      {on ? (
                        <Button variant="secondary" icon={<Power className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => askAccess(person, "OFF")}>{t("Turn off")}</Button>
                      ) : (
                        <Button icon={<Power className="size-4" aria-hidden="true" />} loading={busy === person.id} disabled={Boolean(busy) || locked} title={locked ? t("The Super Admin turned this off.") : undefined} onClick={() => void run(person.id, () => setPersonAccess(person.userId!, "ON"), "Access is on.")}>{t(person.access === "BLOCKED" ? "Unblock" : "Turn on")}</Button>
                      )}
                      {person.access !== "BLOCKED" && !locked && <Button variant="danger" icon={<Ban className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => askAccess(person, "BLOCKED")}>{t("Block")}</Button>}
                    </>
                  )}
                  {isPatient && isSuperAdmin && person.userId && person.plan && (
                    <Button variant="secondary" icon={<CalendarPlus className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setConfirm({ title: "Add one month to this patient's plan?", text: "The patient keeps the AI assistant for one more month. Record any payment separately.", action: "Add one month", run: () => extendPatientPlan(person.userId!, 1) })}>{t("Add one month")}</Button>
                  )}
                  {isPatient ? (
                    person.hospital.id === user.organizationId && <Link href={`/dashboard/patients/${person.id}`} className="inline-flex h-11 items-center gap-2 rounded-xl border border-line px-4 text-sm font-semibold text-ink hover:bg-surface-muted"><Pencil className="size-4" aria-hidden="true" /> {t("Open and edit")}</Link>
                  ) : (
                    !isMe && <Button variant="secondary" icon={<Pencil className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setEditing(person)}>{t("Edit")}</Button>
                  )}
                  {isDoctor && isSuperAdmin && <Button variant="secondary" icon={<Building2 className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setAssigning(person)}>{t("Hospitals")}</Button>}
                  {isSuperAdmin && person.userId && on && !isPatient && person.hospitals.length > 1 && (
                    <Button variant="ghost" className="text-red-600" disabled={Boolean(busy)} onClick={() => setConfirm({ title: "Block in every hospital?", text: "They're signed out everywhere and can't open any hospital until you turn access on again.", action: "Block everywhere", danger: true, run: () => setPersonAccess(person.userId!, "BLOCKED", true) })}>{t("Block everywhere")}</Button>
                  )}
                  {person.userId && (
                    <span className="flex items-center ms-auto">
                      <Toggle label={t("Chat")} checked={person.chatEnabled} disabled={Boolean(busy) || isMe} onChange={(checked) => void run(person.id, () => setPersonChat(person.userId!, checked), checked ? "Chat is on." : "Chat is off.")} />
                    </span>
                  )}
                </PanelRow>
              );
            })}
          </ul>
        )}
        <LoadOlder key={key} rows={data.rows} load={async (after) => (await getPanelPeople(role, { ...query, after })).rows} onLoaded={(rows) => setData({ ...data, rows })} />
      </section>

      {confirm && <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} onDone={() => { setConfirm(null); setMessage({ tone: "success", text: "Saved." }); reload(); void context.reloadHospitals(); }} />}
      {creating && <NewIdDialog role={role} context={context} onClose={() => setCreating(false)} onCreated={reload} />}
      {editing && <EditDialog person={editing} role={role} departments={hospitals.find((row) => row.id === editing.hospital.id)?.departments ?? []} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setMessage({ tone: "success", text: "Saved." }); reload(); }} />}
      {assigning && <HospitalsDialog person={assigning} context={context} onClose={() => setAssigning(null)} onChanged={() => { setAssigning(null); setMessage({ tone: "success", text: "Saved." }); reload(); }} />}
    </div>
  );
}

function NewIdDialog({ role, context, onClose, onCreated }: { role: ApiRole; context: PanelContext; onClose: () => void; onCreated: () => void }) {
  const t = useT();
  const { user } = useAuth();
  const allowed = context.hospitals.filter((row) =>
    role === "ADMIN" ? row.accountType === "HOSPITAL"
      : row.accountType === "BILLING_AGENCY" ? role === "BILLING_SPECIALIST"
        : row.accountType === "SOLO_DOCTOR" ? role !== "BILLING_SPECIALIST" : true);
  const [organizationId, setOrganizationId] = useState(
    allowed.find((row) => row.id === (context.query.organizationId || user.organizationId))?.id ?? (allowed.length === 1 ? allowed[0].id : ""),
  );
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState("");
  const hospital = context.hospitals.find((row) => row.id === organizationId);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const phoneProblem = phoneError(phone);
    if (!organizationId || !firstName.trim() || !lastName.trim()) return setError("Choose a hospital and enter the name.");
    if (phoneProblem) return setError(phoneProblem);
    setBusy(true);
    setError("");
    try {
      const { code } = await createMemberId({ role, organizationId, firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim() || undefined, phone: phone || undefined });
      setCreated(code);
      onCreated();
    } catch (createError) {
      setError(errorText(createError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open title={t(NEW_ID[role] ?? "Create ID")} onClose={onClose}>
      <Localized>
        {created ? (
          <div className="text-center" role="status">
            <p className="text-sm text-ink-muted">{t("Give this ID and hospital code to the person. They use both to sign up.")}</p>
            <p className="mt-4 font-mono text-3xl font-bold text-brand-blue" dir="ltr">{created}</p>
            <p className="mt-2 text-sm text-ink" dir="auto">{hospital?.name}</p>
            <p className="font-mono text-sm text-ink" dir="ltr">{hospital?.joinCode}</p>
            <p className="mt-4 text-xs leading-5 text-ink-muted">
              {t("Or they can sign in right away with this ID and the hospital's starter key (User Management → Starter keys), then choose their own password.")}
            </p>
            <Button className="mt-6" onClick={onClose}>{t("Done")}</Button>
          </div>
        ) : (
          <form noValidate onSubmit={submit} className="space-y-4">
            <label className="block text-sm font-semibold text-ink">
              {t("Hospital")} <span className="text-red-600" aria-hidden="true">*</span>
              <select className={`${fieldControlClass} mt-1.5`} value={organizationId} onChange={(event) => setOrganizationId(event.target.value)}>
                <option value="">{t("Choose")}</option>
                {allowed.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
              </select>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label={t("First name")} maxLength={80} required value={firstName} onChange={(event) => setFirstName(event.target.value)} />
              <TextField label={t("Surname / Last name")} maxLength={80} required value={lastName} onChange={(event) => setLastName(event.target.value)} />
            </div>
            <TextField label={t("Email (optional)")} type="email" dir="ltr" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
            <PhoneField label={t("Phone (optional)")} value={phone} onChange={setPhone} autoComplete="off" />
            {error && <Alert tone="error">{t(error)}</Alert>}
            <Button type="submit" size="lg" fullWidth loading={busy}>{t(NEW_ID[role] ?? "Create ID")}</Button>
          </form>
        )}
      </Localized>
    </Dialog>
  );
}

function EditDialog({ person, role, departments, onClose, onSaved }: { person: PanelPerson; role: ApiRole; departments: Array<{ id: string; name: string }>; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const [form, setForm] = useState({
    firstName: person.firstName ?? "", lastName: person.lastName ?? "", fatherName: person.fatherName ?? "", phone: person.phone ?? "",
    shift: person.shift ?? "", departmentId: person.department?.id ?? "", specialty: person.specialty ?? "",
    experienceYears: person.experienceYears?.toString() ?? "", consultationFee: person.consultationFee ?? "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const isDoctor = role === "DOCTOR";
  const phoneChanged = form.phone !== (person.phone ?? "");

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.firstName.trim() || !form.lastName.trim()) return setError("Enter the first name and surname.");
    const phoneProblem = phoneChanged ? phoneError(form.phone) : undefined;
    if (phoneProblem) return setError(phoneProblem);
    if (isDoctor && form.experienceYears && !/^\d{1,2}$/.test(form.experienceYears)) return setError("Enter the experience in years.");
    if (isDoctor && form.consultationFee && !/^\d{1,7}(\.\d{1,2})?$/.test(form.consultationFee)) return setError("Enter a valid fee.");
    setBusy(true);
    setError("");
    try {
      await editPerson(person.userId!, {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        fatherName: form.fatherName.trim(),
        ...(phoneChanged ? { phone: form.phone } : {}),
        departmentId: form.departmentId,
        ...(role === "RECEPTIONIST" ? { shift: form.shift } : {}),
        ...(isDoctor
          ? {
              ...(form.specialty.trim() ? { specialty: form.specialty.trim() } : {}),
              ...(form.experienceYears ? { experienceYears: Number(form.experienceYears) } : {}),
              ...(form.consultationFee ? { consultationFee: Number(form.consultationFee) } : {}),
            }
          : {}),
      });
      onSaved();
    } catch (saveError) {
      setError(errorText(saveError));
      setBusy(false);
    }
  }

  return (
    <Dialog open title={`${t("Edit")} ${person.memberCode ?? ""}`} description={person.hospital.name} onClose={onClose}>
      <Localized>
        <form noValidate onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label={t("First name")} required maxLength={80} value={form.firstName} onChange={(event) => set("firstName")(event.target.value)} />
            <TextField label={t("Surname / Last name")} required maxLength={80} value={form.lastName} onChange={(event) => set("lastName")(event.target.value)} />
            <TextField label={t("Father's name")} maxLength={120} value={form.fatherName} onChange={(event) => set("fatherName")(event.target.value)} />
            <PhoneField className="sm:col-span-2" label={t("Phone number")} value={form.phone} onChange={set("phone")} autoComplete="off" />
            {isDoctor && (
              <>
                <TextField label={t("Speciality")} maxLength={120} value={form.specialty} onChange={(event) => set("specialty")(event.target.value)} />
                <TextField label={t("Experience (years)")} inputMode="numeric" maxLength={2} value={form.experienceYears} onChange={(event) => set("experienceYears")(event.target.value)} />
                <TextField label={t("Consultation fee")} inputMode="decimal" maxLength={10} value={form.consultationFee} onChange={(event) => set("consultationFee")(event.target.value)} hint={t("For new bookings at this hospital.")} />
              </>
            )}
            {departments.length > 0 && (
              <label className="block text-sm font-semibold text-ink">{t("Department")}
                <select className={`${fieldControlClass} mt-1.5`} value={form.departmentId} onChange={(event) => set("departmentId")(event.target.value)}>
                  <option value="">{t("None")}</option>
                  {departments.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                </select>
              </label>
            )}
            {role === "RECEPTIONIST" && (
              <label className="block text-sm font-semibold text-ink">{t("Shift timing")}
                <select className={`${fieldControlClass} mt-1.5`} value={form.shift} onChange={(event) => set("shift")(event.target.value)}>
                  <option value="">{t("None")}</option>
                  {SHIFTS.map((row) => <option key={row} value={row}>{t(row)}</option>)}
                </select>
              </label>
            )}
          </div>
          {error && <Alert tone="error">{t(error)}</Alert>}
          <Button type="submit" size="lg" fullWidth loading={busy}>{t("Save")}</Button>
        </form>
      </Localized>
    </Dialog>
  );
}

/** Super Admin: which hospitals a doctor works in. */
function HospitalsDialog({ person, context, onClose, onChanged }: { person: PanelPerson; context: PanelContext; onClose: () => void; onChanged: () => void }) {
  const t = useT();
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const current = new Set(person.hospitals.map((row) => row.id));
  // With a hospital filter on, the list doesn't know the doctor's other hospitals.
  const filtered = Boolean(context.query.organizationId);
  const options = context.hospitals.filter((row) => row.status === "ACTIVE" && row.accountType !== "BILLING_AGENCY" && !current.has(row.id));

  async function run(id: string, action: () => Promise<unknown>) {
    setBusy(id);
    setError("");
    try {
      await action();
      onChanged();
    } catch (runError) {
      setError(errorText(runError));
      setBusy("");
    }
  }

  return (
    <Dialog open title={`${person.name}: ${t("Hospitals")}`} description={person.memberCode} onClose={onClose}>
      <Localized className="space-y-5">
        <ul className="divide-y divide-line rounded-xl border border-line">
          {person.hospitals.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 p-3">
              <span className="font-semibold text-ink" dir="auto">{row.name}</span>
              <Button size="sm" variant="danger" loading={busy === row.id} disabled={Boolean(busy)} onClick={() => void run(row.id, () => removeDoctorHospital(person.userId!, row.id))}>{t("Turn off here")}</Button>
            </li>
          ))}
          {!person.hospitals.length && <li className="p-3 text-sm text-ink-muted">{t("This doctor's access is off everywhere.")}</li>}
        </ul>
        {filtered && <p className="text-sm text-ink-muted">{t("Choose All hospitals above to see every hospital this doctor works in.")}</p>}
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-56 flex-1 text-sm font-semibold text-ink">{t("Add a hospital")}
            <select className={`${fieldControlClass} mt-1.5`} value={choice} onChange={(event) => setChoice(event.target.value)}>
              <option value="">{t("Choose")}</option>
              {options.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </label>
          <Button disabled={!choice || Boolean(busy)} loading={busy === "add"} onClick={() => void run("add", () => addDoctorHospital(person.userId!, choice))}>{t("Add")}</Button>
        </div>
        {error && <Alert tone="error">{t(error)}</Alert>}
      </Localized>
    </Dialog>
  );
}
