// Admin portal › Panel
// Part of this tab: Patients, doctors, receptionists, billers and hospital administrators.
"use client";

import Link from "next/link";
import { useMemo, useState, type SubmitEvent } from "react";
import { Ban, Building2, CalendarPlus, Check, Copy, Eye, IdCard, Pencil, Power, QrCode, Trash2, UserPlus, UserX } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import EmptyState from "@/app/components/ui/EmptyState";
import PhoneField, { phoneError } from "@/app/components/ui/PhoneField";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import {
  addDoctorHospital,
  approvePerson,
  createMemberId,
  deleteMemberId,
  deletePerson,
  editPerson,
  extendPatientPlan,
  getPanelPeople,
  getUsage,
  removeDoctorHospital,
  setPersonAccess,
  setPersonChat,
  SHIFTS,
  type AccountUsage,
  type CreatedId,
  type PanelPerson,
  type PersonStatusFilter,
} from "@/app/lib/accounts-client";
import type { Weekday } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { copyText } from "@/app/lib/clipboard";
import { formatDate } from "@/app/lib/labels";
import { Localized, useT } from "@/app/lib/language";
import { portalForRole, portalRegisterPath } from "@/app/lib/portals";
import { ROLE_LABELS, type ApiRole } from "@/app/lib/roles";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import PersonDetailsDialog from "@/app/_portals/Shared/components/PersonDetailsDialog";
import SignInQrPanel from "@/app/components/auth/SignInQrPanel";
import ShareIdButtons from "@/app/_portals/Shared/components/ShareIdButtons";
import { AccessBadge, ConfirmDialog, errorText, Loading, PanelRow, usePanelData, type Confirm, type PanelContext } from "@/app/_portals/Admin/Panel/shared";

const NEW_ID: Partial<Record<ApiRole, string>> = {
  DOCTOR: "Create Doctor ID",
  RECEPTIONIST: "Create Receptionist ID",
  BILLING_SPECIALIST: "Create Biller ID",
  ADMIN: "Create Admin ID",
};

/** Which line of the package each tab counts against. */
const USAGE_KEY: Partial<Record<ApiRole, keyof Pick<AccountUsage, "admins" | "doctors" | "receptionists" | "billers" | "patientsThisMonth">>> = {
  ADMIN: "admins",
  DOCTOR: "doctors",
  RECEPTIONIST: "receptionists",
  BILLING_SPECIALIST: "billers",
  PATIENT: "patientsThisMonth",
};
const USAGE_LINES: Array<[keyof typeof USAGE_LABELS, ApiRole]> = [["doctors", "DOCTOR"], ["receptionists", "RECEPTIONIST"], ["billers", "BILLING_SPECIALIST"], ["patientsThisMonth", "PATIENT"]];
const USAGE_LABELS = { doctors: "Doctors", receptionists: "Receptionists", billers: "Billers", patientsThisMonth: "New patients this month" } as const;
const isFull = (line: { used: number; allowed: number | null } | undefined) => !!line && line.allowed !== null && line.used >= line.allowed;

const DAYS: Weekday[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const firstSlot = (schedule: PanelPerson["weeklySchedule"]) => Object.values(schedule ?? {}).find((slots) => slots?.length)?.[0];

/** Patients, doctors, receptionists, billers and hospital administrators. */
export default function PeopleTab({ role, context }: { role: ApiRole; context: PanelContext }) {
  const t = useT();
  const { user } = useAuth();
  const { isSuperAdmin, hospitals } = context;
  const [status, setStatus] = useState<"" | PersonStatusFilter>("");
  const [shift, setShift] = useState("");
  const [specialty, setSpecialty] = useState("");
  const query = useMemo(() => ({
    ...context.query,
    ...(status ? { status } : {}),
    ...(shift ? { shift } : {}),
    ...(specialty.trim().length > 1 ? { specialty: specialty.trim() } : {}),
  }), [context.query, status, shift, specialty]);
  const key = JSON.stringify([role, query]);
  const { data, error, reload, setData } = usePanelData(key, () => getPanelPeople(role, query));
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [editing, setEditing] = useState<PanelPerson | null>(null);
  const [assigning, setAssigning] = useState<PanelPerson | null>(null);
  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [qrFor, setQrFor] = useState<PanelPerson | null>(null);
  // Sign-in QR codes: for people of the hospital that's open, when its plan includes them.
  // Another administrator's only for the Super Admin.
  const qrAllowed = user.organization.accountType !== "PLATFORM" && (isSuperAdmin || !user.entitlements || user.entitlements.features.includes("QR_CODES")) && (role !== "ADMIN" || isSuperAdmin);
  const isPatient = role === "PATIENT";
  const isDoctor = role === "DOCTOR";
  // The package's limits for the open account. The Super Admin's own workspace has none.
  const usageFor = context.query.organizationId || (user.organization.accountType !== "PLATFORM" ? user.organizationId : "");
  const usage = useUsage(usageFor, key);
  const line = usage.data && USAGE_KEY[role] ? usage.data[USAGE_KEY[role]] : undefined;
  const full = isFull(line);
  const canCreate = !isPatient && (role !== "ADMIN" || isSuperAdmin) && !full;

  async function run(id: string, action: () => Promise<unknown>, done: string) {
    setBusy(id);
    setMessage(null);
    try {
      await action();
      setMessage({ tone: "success", text: done });
      reload();
      usage.reload();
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
      title: block ? "Block this person?" : "Suspend this person?",
      text: "They're signed out of this hospital right away and can't open it until you turn access on again. Their records are kept.",
      action: block ? "Block" : "Suspend",
      danger: true,
      run: () => setPersonAccess(person.userId!, access),
    });
  }

  function askDelete(person: PanelPerson) {
    setConfirm({
      title: "Delete this account?",
      text: "They're signed out and can't sign in again. Their records and history are kept, and the audit log shows who deleted the account.",
      action: "Delete account",
      danger: true,
      run: () => deletePerson(person.userId!),
    });
  }

  const filters = (
    <div className="flex flex-wrap gap-3">
      <label className="text-sm font-semibold text-ink">{t("Status")}
        <select className={`${fieldControlClass} mt-1.5 sm:w-48`} value={status} onChange={(event) => setStatus(event.target.value as "" | PersonStatusFilter)}>
          <option value="">{t("All")}</option>
          <option value="PENDING">{t("Pending")}</option>
          <option value="ACTIVE">{t("Active")}</option>
          <option value="SUSPENDED">{t("Suspended")}</option>
          <option value="REJECTED">{t("Rejected")}</option>
        </select>
      </label>
      {isDoctor && (
        <label className="text-sm font-semibold text-ink">{t("Speciality")}
          <input className={`${fieldControlClass} mt-1.5 sm:w-56`} maxLength={120} value={specialty} placeholder={t("e.g. Cardiology")} onChange={(event) => setSpecialty(event.target.value)} />
        </label>
      )}
      {role === "RECEPTIONIST" && (
        <label className="text-sm font-semibold text-ink">{t("Shift timing")}
          <select className={`${fieldControlClass} mt-1.5 sm:w-48`} value={shift} onChange={(event) => setShift(event.target.value)}>
            <option value="">{t("All")}</option>
            {SHIFTS.map((row) => <option key={row} value={row}>{t(row)}</option>)}
          </select>
        </label>
      )}
    </div>
  );

  if (!data) return <div className="space-y-6">{filters}<Loading error={error} /></div>;
  return (
    <div className="space-y-6">
      {filters}
      {usage.data && <UsageBar usage={usage.data} current={role} />}
      <div className="flex flex-wrap gap-3">
        {full && <UpgradeNote role={role} usage={line!} isSuperAdmin={isSuperAdmin} />}
        {isPatient && !full && (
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
                status={
                  <StatusBadge tone={request.enrollment === "PENDING" ? "warning" : request.enrollment === "CHANGES_REQUESTED" ? "info" : "danger"}>
                    {t(request.enrollment === "PENDING" ? "Pending" : request.enrollment === "CHANGES_REQUESTED" ? "Changes asked" : "Rejected")}
                  </StatusBadge>
                }
                details={[
                  ["Reason", request.enrollment === "REJECTED" ? request.rejectionReason : null],
                  ["Changes asked", request.enrollment === "CHANGES_REQUESTED" ? request.changesNote : null],
                  ["Signed up", formatDate(request.createdAt)],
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
                <Button variant="secondary" icon={<Eye className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => { setMessage(null); setViewing(request.id); }}>{t(request.enrollment === "PENDING" ? "View details, reject or ask for changes" : "View details")}</Button>
                {request.enrollment === "PENDING" && (
                  <>
                    <Button icon={<Check className="size-4" aria-hidden="true" />} loading={busy === request.id} disabled={Boolean(busy)} onClick={() => void run(request.id, () => approvePerson(request.id), "Approved.")}>{t("Approve")}</Button>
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
              <PanelRow key={row.code} id={row.code} name={row.name || t("Name not set")} hospital={row.hospital.name}
                status={row.expired ? <StatusBadge tone="neutral">{t("Expired")}</StatusBadge> : <StatusBadge tone="info">{t("Ready for sign-up")}</StatusBadge>}
                details={[
                  ["Email", row.email],
                  ["Phone", row.phone && <span dir="ltr">{row.phone}</span>],
                  ["Note", row.note],
                  [row.expired ? "Expired on" : "Works until", row.expiresAt && <span dir="ltr">{formatDate(row.expiresAt)}</span>],
                ]}>
                {!row.expired && <Button variant="danger" icon={<Trash2 className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setConfirm({ title: "Revoke this ID?", text: "Nobody can sign up with it, and it's never given to anyone else.", action: "Revoke ID", danger: true, run: () => deleteMemberId(row.code) })}>{t("Revoke ID")}</Button>}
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
                      {person.locked && <StatusBadge tone="warning">{t("Locked: too many wrong passwords")}</StatusBadge>}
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
                        <Button variant="secondary" icon={<Power className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => askAccess(person, "OFF")}>{t("Suspend")}</Button>
                      ) : (
                        <Button icon={<Power className="size-4" aria-hidden="true" />} loading={busy === person.id} disabled={Boolean(busy) || locked} title={locked ? t("The Super Admin turned this off.") : undefined} onClick={() => void run(person.id, () => setPersonAccess(person.userId!, "ON"), "Access is on.")}>{t(person.access === "BLOCKED" ? "Unblock" : "Reactivate")}</Button>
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
                  {person.userId && !isMe && (
                    <Button variant="secondary" icon={<Eye className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => { setMessage(null); setViewing(person.userId); }}>{t("Details and sign-in help")}</Button>
                  )}
                  {qrAllowed && person.userId && on && !isMe && person.hospital.id === user.organizationId && (
                    <Button variant="secondary" icon={<QrCode className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => { setMessage(null); setQrFor(person); }}>{t("Sign-in QR")}</Button>
                  )}
                  {person.userId && !isMe && !locked && (
                    <Button variant="ghost" className="text-red-600" icon={<UserX className="size-4" aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => askDelete(person)}>{t("Delete")}</Button>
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
      {viewing && (
        <PersonDetailsDialog reach="panel" personId={viewing} onClose={() => setViewing(null)}
          onChanged={(text) => { setViewing(null); setMessage({ tone: "success", text }); reload(); }} />
      )}
      {qrFor && (
        <Dialog open title={`${t("Sign-in QR")}: ${qrFor.name}`} description={qrFor.memberCode} onClose={() => setQrFor(null)}>
          <SignInQrPanel userId={qrFor.userId!} />
        </Dialog>
      )}
      {creating && <NewIdDialog role={role} context={context} onClose={() => setCreating(false)} onCreated={reload} />}
      {editing && <EditDialog person={editing} role={role} departments={hospitals.find((row) => row.id === editing.hospital.id)?.departments ?? []} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setMessage({ tone: "success", text: "Saved." }); reload(); }} />}
      {assigning && <HospitalsDialog person={assigning} context={context} onClose={() => setAssigning(null)} onChanged={() => { setAssigning(null); setMessage({ tone: "success", text: "Saved." }); reload(); }} />}
    </div>
  );
}

/** The message the Admin sends with a new ID: the ID, the hospital code and where to sign up. */
export function shareText(role: ApiRole, made: CreatedId, origin: string) {
  const link = `${origin}${portalRegisterPath(portalForRole(role).slug)}`;
  return [
    `Your MedSync ${ROLE_LABELS[role]} ID: ${made.code}`,
    `Hospital: ${made.hospital.name}`,
    made.hospital.joinCode ? `Hospital code: ${made.hospital.joinCode}` : null,
    `Sign up here: ${link}`,
    `This ID works until ${formatDate(made.expiresAt)} and can be used once.`,
  ].filter(Boolean).join("\n");
}

/** Copy, WhatsApp and email buttons for a new ID. */
export function ShareId({ role, made }: { role: ApiRole; made: CreatedId }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const text = shareText(role, made, typeof window === "undefined" ? "" : window.location.origin);
  return (
    <div className="mt-5 flex flex-wrap justify-center gap-2">
      <Button variant="secondary" icon={<Copy className="size-4" aria-hidden="true" />} onClick={() => void copyText(text).then(setCopied)}>{t(copied ? "Copied" : "Copy")}</Button>
      <ShareIdButtons code={made.code} size="md" />
    </div>
  );
}

function NewIdDialog({ role, context, onClose, onCreated }: { role: ApiRole; context: PanelContext; onClose: () => void; onCreated: () => void }) {
  const t = useT();
  const { user } = useAuth();
  const allowed = context.hospitals.filter((row) =>
    // One administrator per hospital or small practice. A solo doctor's account is just them.
    role === "ADMIN" ? row.accountType === "HOSPITAL" || row.accountType === "SMALL_PRACTICE"
      : row.accountType === "BILLING_AGENCY" ? role === "BILLING_SPECIALIST"
        : row.accountType === "SOLO_DOCTOR" ? role === "DOCTOR" : true);
  const [organizationId, setOrganizationId] = useState(
    allowed.find((row) => row.id === (context.query.organizationId || user.organizationId))?.id ?? (allowed.length === 1 ? allowed[0].id : ""),
  );
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [days, setDays] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CreatedId | null>(null);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const phoneProblem = phone ? phoneError(phone) : undefined;
    if (!organizationId) return setError("Choose a hospital.");
    if (phoneProblem) return setError(phoneProblem);
    if (days && (!/^\d{1,3}$/.test(days) || Number(days) < 1 || Number(days) > 365)) return setError("The ID can work for 1 to 365 days.");
    setBusy(true);
    setError("");
    try {
      setCreated(await createMemberId({
        role, organizationId,
        firstName: firstName.trim() || undefined, lastName: lastName.trim() || undefined,
        email: email.trim() || undefined, phone: phone || undefined,
        note: note.trim() || undefined, expiresInDays: days ? Number(days) : undefined,
      }));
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
            <p className="mt-4 font-mono text-3xl font-bold text-brand-blue" dir="ltr">{created.code}</p>
            <p className="mt-2 text-sm text-ink" dir="auto">{created.hospital.name}</p>
            <p className="font-mono text-sm text-ink" dir="ltr">{created.hospital.joinCode}</p>
            <p className="mt-2 text-sm text-ink-muted">{t("Works until")} <span dir="ltr">{formatDate(created.expiresAt)}</span> · {t("can be used once")}</p>
            <ShareId role={role} made={created} />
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
            <p className="text-sm text-ink-muted">{t("Everything below is optional. If you enter a name or phone, the sign-up is flagged when it doesn't match.")}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label={t("Expected first name")} maxLength={80} value={firstName} onChange={(event) => setFirstName(event.target.value)} />
              <TextField label={t("Expected last name")} maxLength={80} value={lastName} onChange={(event) => setLastName(event.target.value)} />
            </div>
            <TextField label={t("Email (optional)")} type="email" dir="ltr" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
            <PhoneField label={t("Phone (optional)")} value={phone} onChange={setPhone} autoComplete="off" />
            <TextField label={t("Note (optional)")} maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} hint={t("Only admins see this.")} />
            <TextField label={t("Works for (days)")} inputMode="numeric" maxLength={3} value={days} placeholder={String(14)} onChange={(event) => setDays(event.target.value)} hint={t("Leave empty to use the hospital's setting (14 days unless changed).")} />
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
    start: firstSlot(person.weeklySchedule)?.start ?? "09:00", end: firstSlot(person.weeklySchedule)?.end ?? "17:00",
  });
  const [days, setDays] = useState<Weekday[]>(DAYS.filter((day) => (person.weeklySchedule?.[day]?.length ?? 0) > 0));
  const hadTimings = days.length > 0;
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
    if (isDoctor && hadTimings && !days.length) return setError("Choose at least one day for the timetable.");
    if (isDoctor && days.length && !(form.start < form.end)) return setError("The From time must be before the To time.");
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
              ...(days.length ? { timings: { days, start: form.start, end: form.end } } : {}),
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
          {isDoctor && (
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-ink">{t("Timetable")}</legend>
              <div className="flex flex-wrap gap-2">
                {DAYS.map((day) => (
                  <button key={day} type="button" aria-pressed={days.includes(day)} onClick={() => setDays((current) => (current.includes(day) ? current.filter((item) => item !== day) : [...current, day]))}
                    className={`rounded-xl border px-3 py-2 text-sm font-semibold capitalize ${days.includes(day) ? "border-brand-blue bg-brand-blue/10 text-brand-blue" : "border-line text-ink-muted"}`}>
                    {t(day)}
                  </button>
                ))}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-4">
                <TextField label={t("From")} type="time" value={form.start} onChange={(event) => set("start")(event.target.value)} />
                <TextField label={t("To")} type="time" value={form.end} onChange={(event) => set("end")(event.target.value)} />
              </div>
              <p className="mt-1.5 text-xs text-ink-muted">{t("Patients can book on these days and times.")}</p>
            </fieldset>
          )}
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

/** The open account's package use. Loads nothing (and shows nothing) without an account. */
function useUsage(organizationId: string, key: string) {
  return usePanelData(`usage:${organizationId}:${key}`, () => (organizationId ? getUsage(organizationId).catch(() => null) : Promise.resolve(null)));
}

/** Doctors: 2/5, Receptionists: 1/2... so the Admin sees how much of the package is used. */
function UsageBar({ usage, current }: { usage: AccountUsage; current: ApiRole }) {
  const t = useT();
  return (
    <section aria-label={t("Package use")} className="rounded-2xl border border-line bg-surface px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">{t("Package")}: <span className="text-ink" dir="auto">{t(usage.packageName)}</span></p>
      <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {USAGE_LINES.map(([name, role]) => {
          const row = usage[name];
          const full = isFull(row);
          return (
            <li key={name} className={role === current ? "font-semibold text-ink" : "text-ink-muted"} data-usage={name}>
              {t(USAGE_LABELS[name])}:{" "}
              <span dir="ltr" className={full ? "font-semibold text-red-700 dark:text-red-400" : undefined}>
                {row.allowed === null ? `${row.used} (${t("no limit")})` : `${row.used}/${row.allowed}`}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Shown instead of the Create button when the package has no room left. */
function UpgradeNote({ role, usage, isSuperAdmin }: { role: ApiRole; usage: { used: number; allowed: number | null }; isSuperAdmin: boolean }) {
  const t = useT();
  const what = role === "PATIENT" ? t("new patients this month") : t(`${ROLE_LABELS[role]}s`).toLowerCase();
  const text = usage.allowed === 0
    ? `${t("This package doesn't include")} ${what}.`
    : `${t("This package is full")}: ${usage.used}/${usage.allowed} ${what}.`;
  return (
    <div className="w-full" data-upgrade>
      <Alert tone="warning">
        {text}{" "}
        {isSuperAdmin
          ? t("Change the account's package on the Packages tab to add more.")
          : t("Upgrade your plan to add more: ask the MedSync Super Admin to move this account to a bigger package.")}
      </Alert>
    </div>
  );
}
