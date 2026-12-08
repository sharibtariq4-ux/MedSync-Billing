// Shared by several portals › Messages · route /dashboard/messages
// Page: Secure conversations between patients and the practice.
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import EmptyState from "@/app/components/ui/EmptyState";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { listPatientsFromApi, listThreads, startThread, type ApiPatientRecord, type MessageCategory, type ThreadSummary } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDateTimeIn } from "@/app/lib/zoned-time";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import { CATEGORY_LABEL, STAFF_CATEGORIES, TEAM_LABEL } from "@/app/_portals/Shared/Messages/categories";

/** Secure conversations between patients and the practice. */
export default function MessagesPage() {
  const { user } = useAuth();
  const isPatient = user.role === "PATIENT";
  const [status, setStatus] = useState<"OPEN" | "CLOSED">("OPEN");
  const [threads, setThreads] = useState<ThreadSummary[] | null>(null);
  const [error, setError] = useState("");
  const [composing, setComposing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listThreads(status)
      .then((result) => !cancelled && setThreads(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Messages could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [status]);

  const teams = isPatient ? null : (STAFF_CATEGORIES[user.role] ?? []).map((category) => TEAM_LABEL[category]);

  return (
    <>
      <PageHeader
        title="Messages"
        description={isPatient ? "Secure messages with your care team. Replies usually come within two business days." : `Patient conversations for your team (${teams?.join(", ")}).`}
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setComposing(true)}>New message</Button>}
      />
      {isPatient && (
        <div className="mb-6">
          <Alert tone="warning" title="Not for emergencies">If you think you have a medical emergency, call 911 or go to the nearest emergency room. Messages aren&apos;t monitored around the clock.</Alert>
        </div>
      )}
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}

      <Card
        actions={
          <SegmentedTabs
            label="Conversation status"
            value={status}
            options={[{ key: "OPEN", label: "Open" }, { key: "CLOSED", label: "Closed" }]}
            onChange={(next) => { setThreads(null); setStatus(next); }}
          />
        }
      >
        {!threads ? (
          <div className="flex justify-center py-10 text-brand-blue"><Spinner label="Loading messages" /></div>
        ) : !threads.length ? (
          <EmptyState title={status === "OPEN" ? "No open conversations" : "No closed conversations"} description={isPatient ? "Start one to ask your care team a question." : undefined} />
        ) : (
          <ul className="divide-y divide-line">
            {threads.map((thread) => (
              <li key={thread.id}>
                <Link href={`/dashboard/messages/${thread.id}`} className="flex items-start justify-between gap-4 px-1 py-4 transition hover:bg-surface-muted/60">
                  <span className="min-w-0">
                    <span className={`block truncate text-sm ${thread.unread ? "font-bold text-ink" : "font-semibold text-ink"}`}>{thread.subject}</span>
                    <span className="block text-xs text-ink-muted">
                      {isPatient ? CATEGORY_LABEL[thread.category] : `${thread.patient.firstName} ${thread.patient.lastName} · ${TEAM_LABEL[thread.category]}`}
                    </span>
                    <span className="mt-1 block truncate text-sm text-ink-muted">{thread.lastFromPatient === isPatient ? "You: " : ""}{thread.preview}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1.5">
                    <span className="text-xs text-ink-muted">{formatDateTimeIn(thread.lastMessageAt, user.organization.timezone)}</span>
                    {thread.unread && <StatusBadge tone="info">New</StatusBadge>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {threads && <LoadOlder key={status} rows={threads} load={(after) => listThreads(status, after)} onLoaded={setThreads} />}
      </Card>

      {composing && <ComposeDialog onClose={() => setComposing(false)} />}
    </>
  );
}

function ComposeDialog({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  const router = useRouter();
  const isPatient = user.role === "PATIENT";
  const staffCategories = STAFF_CATEGORIES[user.role] ?? [];
  const [category, setCategory] = useState<MessageCategory>(isPatient ? "GENERAL" : staffCategories[0] ?? "GENERAL");
  const [patients, setPatients] = useState<ApiPatientRecord[] | null>(isPatient ? [] : null);
  const [query, setQuery] = useState("");
  const [patientId, setPatientId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isPatient) return;
    let cancelled = false;
    listPatientsFromApi()
      .then((list) => !cancelled && setPatients(list.filter((patient) => patient.status === "ACTIVE")))
      .catch(() => !cancelled && setPatients([]));
    return () => {
      cancelled = true;
    };
  }, [isPatient]);

  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (patients ?? []).filter((patient) => !term || `${patient.firstName} ${patient.lastName}`.toLowerCase().includes(term)).slice(0, 100);
  }, [patients, query]);

  async function send() {
    if (!isPatient && !patientId) return setError("Choose the patient.");
    if (subject.trim().length < 3) return setError("Add a short subject.");
    if (!body.trim()) return setError("Write your message.");
    setPending(true);
    setError("");
    try {
      const thread = await startThread({ patientId: isPatient ? undefined : patientId, category, subject: subject.trim(), body: body.trim() });
      router.push(`/dashboard/messages/${thread.id}`);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "The message could not be sent.");
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="New message"
      description={isPatient ? "Choose what it's about so it reaches the right people." : "Patients see your name with every message."}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={() => void send()}>Send</Button>
        </>
      }
    >
      <div className="space-y-4">
        {isPatient ? (
          <label className="block text-sm font-semibold text-ink">
            About
            <select className={`${fieldControlClass} mt-1.5`} value={category} onChange={(event) => setCategory(event.target.value as MessageCategory)}>
              {(Object.keys(CATEGORY_LABEL) as MessageCategory[]).map((key) => <option key={key} value={key}>{CATEGORY_LABEL[key]}</option>)}
            </select>
          </label>
        ) : (
          <div>
            <label htmlFor="message-patient" className="mb-1.5 block text-sm font-semibold text-ink">Patient</label>
            <input id="message-patient" className={fieldControlClass} placeholder="Search by name" value={query} onChange={(event) => setQuery(event.target.value)} />
            <select aria-label="Choose patient" size={4} className={`${fieldControlClass} mt-2`} value={patientId} onChange={(event) => setPatientId(event.target.value)}>
              {!patients && <option disabled>Loading…</option>}
              {matches.map((patient) => <option key={patient.id} value={patient.id}>{patient.firstName} {patient.lastName}</option>)}
            </select>
            <p className="mt-1 text-xs text-ink-muted">Only patients who use the portal can receive secure messages.</p>
            {staffCategories.length > 1 && (
              <label className="mt-3 block text-sm font-semibold text-ink">
                Topic
                <select className={`${fieldControlClass} mt-1.5`} value={category} onChange={(event) => setCategory(event.target.value as MessageCategory)}>
                  {staffCategories.map((key) => <option key={key} value={key}>{TEAM_LABEL[key]}</option>)}
                </select>
              </label>
            )}
          </div>
        )}
        <label className="block text-sm font-semibold text-ink">
          Subject
          <input className={`${fieldControlClass} mt-1.5`} maxLength={120} value={subject} onChange={(event) => setSubject(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink">
          Message
          <textarea rows={6} maxLength={5000} className={`${fieldControlClass} mt-1.5`} value={body} onChange={(event) => setBody(event.target.value)} />
        </label>
        {isPatient && category === "CLINICAL" && (
          <p className="text-xs text-ink-muted">For urgent symptoms, call the practice. For emergencies, call 911.</p>
        )}
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}
