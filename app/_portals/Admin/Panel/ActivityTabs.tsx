// Admin portal › Panel
// Part of this tab: Admin Panel tabs for appointments, chat access control (who can talk to whom) and chats.
"use client";

import { useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import EmptyState from "@/app/components/ui/EmptyState";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import {
  findChatPeople,
  getChatPermissions,
  getPanelAppointments,
  getPanelChats,
  setChatPermission,
  setPanelChat,
  type ChatPerson,
} from "@/app/lib/accounts-client";
import type { AppointmentStatus } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { APPOINTMENT_STATUS } from "@/app/lib/labels";
import { useT } from "@/app/lib/language";
import { formatDateTimeIn } from "@/app/lib/zoned-time";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import { errorText, Loading, PanelRow, usePanelData, type PanelContext } from "@/app/_portals/Admin/Panel/shared";

const ROLE_NAMES = { ADMIN: "Admin", DOCTOR: "Doctor", RECEPTIONIST: "Receptionist", BILLING_SPECIALIST: "Biller", PATIENT: "Patient" } as const;
const FEE = { PAID: "Paid", OPEN: "Not paid", VOID: "Cancelled" } as Record<string, string>;

/** Tab 5: every appointment, with its unique ID. */
export function AppointmentsTab({ context }: { context: PanelContext }) {
  const t = useT();
  const { query } = context;
  const key = JSON.stringify(query);
  const { data, error, setData } = usePanelData(key, () => getPanelAppointments(query));
  if (!data) return <Loading error={error} />;
  if (!data.length) return <EmptyState title={t("No appointments found")} description={t("Try another search.")} />;
  return (
    <>
      {error && <Alert tone="error">{t(error)}</Alert>}
      <ul className="space-y-3">
        {data.map((row) => {
          const status = APPOINTMENT_STATUS[row.status as AppointmentStatus];
          return (
            <PanelRow
              key={row.id}
              id={row.code}
              name={`${row.patient.name} (${row.patient.memberCode ?? "—"})`}
              hospital={row.hospital.name}
              status={<StatusBadge tone={status.tone}>{t(status.label)}</StatusBadge>}
              details={[
                ["Doctor", `${row.doctor.name}${row.doctor.memberCode ? ` (${row.doctor.memberCode})` : ""}`],
                ["Date and time", <span key="time" dir="ltr">{formatDateTimeIn(row.startsAt, row.timeZone)}</span>],
                ["Fee", row.fee ? `${row.fee.total} · ${t(FEE[row.fee.status] ?? row.fee.status)}` : t("No fee")],
                ["Chat", row.chatLockedReason ? `${t("Locked")}: ${t(row.chatLockedReason)}` : t("The appointment allows chat")],
              ]}
            />
          );
        })}
      </ul>
      <LoadOlder key={key} rows={data} load={(after) => getPanelAppointments({ ...query, after })} onLoaded={setData} />
    </>
  );
}

/** Tab 6: who can chat with whom, and turning chat on or off between any two people. */
export function AccessControlTab({ context }: { context: PanelContext }) {
  const t = useT();
  const { user } = useAuth();
  const preferred = context.query.organizationId || user.organizationId;
  const organizationId = (context.hospitals.find((row) => row.id === preferred) ?? context.hospitals[0])?.id ?? "";
  if (!organizationId) return <EmptyState title={t("No hospitals yet")} description={t("Create an account in Packages / Subscriptions first.")} />;
  return <AccessControl key={organizationId} organizationId={organizationId} context={context} />;
}

function AccessControl({ organizationId, context }: { organizationId: string; context: PanelContext }) {
  const t = useT();
  const { data, error, setData } = usePanelData(organizationId, () => getChatPermissions(organizationId));
  const [a, setA] = useState<ChatPerson | null>(null);
  const [b, setB] = useState<ChatPerson | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const hospital = context.hospitals.find((row) => row.id === organizationId);

  async function change(first: ChatPerson, second: ChatPerson, enabled: boolean) {
    setBusy(true);
    setMessage(null);
    try {
      setData(await setChatPermission({ organizationId, userAId: first.id, userBId: second.id, enabled }));
      setMessage({ tone: "success", text: enabled ? "Chat is on for these two people. The usual rules still apply." : "Chat is off for these two people." });
    } catch (changeError) {
      setMessage({ tone: "error", text: errorText(changeError) });
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <Loading error={error} />;
  const term = context.query.q?.toLowerCase() ?? "";
  const off = data.off.filter((row) => !term || `${row.a.label} ${row.b.label}`.toLowerCase().includes(term));
  const pairIsOff = Boolean(a && b && data.off.some((row) => [row.a.id, row.b.id].includes(a.id) && [row.a.id, row.b.id].includes(b.id)));
  return (
    <div className="space-y-5">
      <p className="text-lg font-bold text-ink" dir="auto">{hospital?.name}</p>
      {context.isSuperAdmin && context.hospitals.length > 1 && <p className="text-sm text-ink-muted">{t("Choose another hospital above to change its chats.")}</p>}
      {message && <Alert tone={message.tone}>{t(message.text)}</Alert>}
      <Card title={t("Turn chat ON or OFF between two people")}>
        <div className="grid gap-5 md:grid-cols-2">
          <PersonPicker label={t("First person")} organizationId={organizationId} value={a} onChange={setA} />
          <PersonPicker label={t("Second person")} organizationId={organizationId} value={b} onChange={setB} />
        </div>
        <div className="mt-5 flex flex-wrap gap-3">
          <Button size="lg" variant="danger" disabled={!a || !b || busy || pairIsOff} onClick={() => a && b && void change(a, b, false)}>{t("Turn chat OFF")}</Button>
          <Button size="lg" disabled={!a || !b || busy || !pairIsOff} onClick={() => a && b && void change(a, b, true)}>{t("Turn chat ON")}</Button>
        </div>
      </Card>
      <Card title={t("Chats that are OFF")}>
        {!off.length ? <p className="text-sm text-ink-muted">{t("No chats are off.")}</p> : (
          <ul className="divide-y divide-line">
            {off.map((row) => (
              <li key={`${row.a.id}:${row.b.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 text-sm text-ink">
                  <p dir="auto">{row.a.label}</p>
                  <p dir="auto">{row.b.label}</p>
                </div>
                <Button disabled={busy} onClick={() => void change(row.a, row.b, true)}>{t("Turn chat ON")}</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title={t("Who can talk to whom")}>
        <ul className="grid gap-2 text-sm text-ink sm:grid-cols-2">
          {data.rules.map(([first, second]) => <li key={`${first}${second}`}>{t(ROLE_NAMES[first])} ↔ {t(ROLE_NAMES[second])}</li>)}
          <li>{t("Doctor")} ↔ {t("Patient")}: {t("only for a confirmed, paid appointment, until 24 hours after it ends")}</li>
        </ul>
      </Card>
    </div>
  );
}

function PersonPicker({ label, organizationId, value, onChange }: { label: string; organizationId: string; value: ChatPerson | null; onChange: (person: ChatPerson | null) => void }) {
  const t = useT();
  const [q, setQ] = useState("");
  const [people, setPeople] = useState<ChatPerson[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      findChatPeople(organizationId, q.trim())
        .then((rows) => {
          if (cancelled) return;
          setPeople(rows);
          setError("");
        })
        .catch((loadError: unknown) => !cancelled && setError(errorText(loadError)));
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [organizationId, q]);

  // Keep the chosen person in the list even when the search no longer finds them.
  const options = value && !people.some((person) => person.id === value.id) ? [value, ...people] : people;
  return (
    <div className="space-y-3">
      <TextField label={`${label}: ${t("Search by name or ID")}`} value={q} maxLength={80} autoComplete="off" onChange={(event) => setQ(event.target.value)} />
      <select aria-label={label} className={fieldControlClass} value={value?.id ?? ""} onChange={(event) => onChange(options.find((person) => person.id === event.target.value) ?? null)}>
        <option value="">{t("Choose")}</option>
        {options.map((person) => <option key={person.id} value={person.id}>{person.label}</option>)}
      </select>
      {error && <Alert tone="error">{t(error)}</Alert>}
    </div>
  );
}

/** Tab 7: every chat, but never its messages. */
export function ChatsTab({ context }: { context: PanelContext }) {
  const t = useT();
  const { user } = useAuth();
  const { query } = context;
  const key = JSON.stringify(query);
  const { data, error, reload, setData } = usePanelData(key, () => getPanelChats(query));
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");

  async function change(id: string, enabled: boolean) {
    setBusy(id);
    setProblem("");
    try {
      await setPanelChat(id, enabled);
      reload();
    } catch (changeError) {
      setProblem(errorText(changeError));
    } finally {
      setBusy("");
    }
  }

  if (!data) return <Loading error={error} />;
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-muted">{t("Messages are private, so they aren't shown here.")}</p>
      {(error || problem) && <Alert tone="error">{t(error || problem)}</Alert>}
      {!data.length ? <EmptyState title={t("No chats found")} description={t("Try another search.")} /> : (
        <ul className="space-y-3">
          {data.map((room) => (
            <PanelRow
              key={room.id}
              id={room.linkId}
              name={room.people.map((label) => label.split(" - ").slice(0, 3).join(" - ")).join(" ↔ ")}
              hospital={room.hospital.name}
              status={<StatusBadge tone={room.lockedReason ? "neutral" : "success"}>{t(room.lockedReason ? "Locked" : "Open")}</StatusBadge>}
              details={[
                ["Kind", t(room.kind === "APPOINTMENT" ? "Appointment" : "Conversation")],
                ["Messages", room.messageCount],
                ["Last message", room.lastMessageAt ? <span dir="ltr">{formatDateTimeIn(room.lastMessageAt, user.organization.timezone)}</span> : t("None")],
                ["Why it's locked", room.lockedReason && t(room.lockedReason)],
              ]}
            >
              <Toggle label={t("Chat ON / OFF")} checked={room.enabled} disabled={busy === room.id} onChange={(checked) => void change(room.id, checked)} />
            </PanelRow>
          ))}
        </ul>
      )}
      <LoadOlder key={key} rows={data} load={(after) => getPanelChats({ ...query, after })} onLoaded={setData} />
    </div>
  );
}
