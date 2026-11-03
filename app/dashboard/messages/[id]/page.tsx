"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import Alert from "../../../components/ui/Alert";
import Button from "../../../components/ui/Button";
import Card from "../../../components/ui/Card";
import Spinner from "../../../components/ui/Spinner";
import StatusBadge from "../../../components/ui/StatusBadge";
import { fieldControlClass, inlineFieldClass } from "../../../components/ui/TextField";
import { getThread, replyToThread, updateThread, type MessageCategory, type MessageThread } from "../../../lib/api-client";
import { useAuth } from "../../../lib/auth/AuthProvider";
import { formatDateTimeIn } from "../../../lib/zoned-time";
import { PageHeader } from "../../components/WorkspacePage";
import { CATEGORY_LABEL, TEAM_LABEL } from "../categories";

export default function ThreadPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading conversation" /></div>}>
      <ThreadLoader />
    </Suspense>
  );
}

function ThreadLoader() {
  const { id } = useParams<{ id: string }>();
  const [thread, setThread] = useState<MessageThread | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getThread(id)
      .then((result) => !cancelled && setThread(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The conversation could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error) return <Alert tone="error" title="Conversation unavailable">{error}</Alert>;
  if (!thread) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading conversation" /></div>;
  return <ThreadView thread={thread} onChange={setThread} />;
}

function ThreadView({ thread, onChange }: { thread: MessageThread; onChange: (thread: MessageThread) => void }) {
  const { user } = useAuth();
  const router = useRouter();
  const isPatient = user.role === "PATIENT";
  const [body, setBody] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const closed = thread.status === "CLOSED";

  async function send() {
    if (!body.trim()) return;
    setPending("reply");
    setError("");
    try {
      onChange(await replyToThread(thread.id, body.trim()));
      setBody("");
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "The message could not be sent.");
    } finally {
      setPending(null);
    }
  }

  async function change(label: string, input: { status?: "OPEN" | "CLOSED"; category?: MessageCategory }) {
    setPending(label);
    setError("");
    try {
      const result = await updateThread(thread.id, input);
      if ("movedTo" in result) {
        // Routed to another team; it's no longer in this inbox.
        router.push("/dashboard/messages");
        return;
      }
      onChange(result);
    } catch (changeError) {
      setError(changeError instanceof Error ? changeError.message : "The conversation could not be updated.");
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <Link href="/dashboard/messages" className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">← Messages</Link>
      <PageHeader
        title={thread.subject}
        description={isPatient ? CATEGORY_LABEL[thread.category] : `${thread.patient.firstName} ${thread.patient.lastName} · ${TEAM_LABEL[thread.category]}`}
        actions={closed ? <StatusBadge tone="neutral">Closed</StatusBadge> : undefined}
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Card>
          <ol className="space-y-4">
            {thread.messages.map((message) => {
              const mine = message.fromPatient === isPatient;
              return (
                <li key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm ${mine ? "bg-brand-blue text-white" : "bg-surface-muted text-ink"}`}>
                    <p className="whitespace-pre-wrap">{message.body}</p>
                    <p className={`mt-1.5 text-[11px] ${mine ? "text-white/75" : "text-ink-muted"}`}>
                      {mine ? "You" : message.sender} · {formatDateTimeIn(message.createdAt, user.organization.timezone)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="mt-6 border-t border-line pt-4">
            {closed ? (
              <p className="text-sm text-ink-muted">{isPatient ? "This conversation is closed. Start a new message if you need anything else." : "Closed. Reopen it to reply."}</p>
            ) : (
              <>
                <label htmlFor="reply" className="mb-1.5 block text-sm font-semibold text-ink">Reply</label>
                <textarea id="reply" rows={4} maxLength={5000} className={fieldControlClass} value={body} onChange={(event) => setBody(event.target.value)} />
                <div className="mt-2 flex items-center justify-between gap-3">
                  <p className="text-xs text-ink-muted">{isPatient ? "Not for emergencies: call 911." : "The patient is notified. The notification doesn't include your message."}</p>
                  <Button loading={pending === "reply"} disabled={!body.trim() || pending !== null} onClick={() => void send()}>Send</Button>
                </div>
              </>
            )}
            {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
          </div>
        </Card>

        {!isPatient && (
          <aside className="space-y-6">
            <Card title="Conversation">
              <div className="space-y-3">
                {closed ? (
                  <Button fullWidth variant="secondary" loading={pending === "open"} disabled={pending !== null} onClick={() => void change("open", { status: "OPEN" })}>Reopen</Button>
                ) : (
                  <Button fullWidth variant="secondary" loading={pending === "close"} disabled={pending !== null} onClick={() => void change("close", { status: "CLOSED" })}>Close conversation</Button>
                )}
                <label className="block text-xs text-ink-muted">
                  Send to another team
                  <select
                    className={`${inlineFieldClass} mt-1 w-full py-2`}
                    value={thread.category}
                    disabled={pending !== null}
                    onChange={(event) => void change("route", { category: event.target.value as MessageCategory })}
                  >
                    {(Object.keys(TEAM_LABEL) as MessageCategory[]).map((key) => <option key={key} value={key}>{TEAM_LABEL[key]}</option>)}
                  </select>
                </label>
              </div>
            </Card>
            <Card title="Patient">
              <Link href={`/dashboard/patients/${thread.patient.id}`} className="text-sm font-semibold text-brand-blue hover:text-teal">
                {thread.patient.firstName} {thread.patient.lastName} →
              </Link>
            </Card>
          </aside>
        )}
      </div>
    </>
  );
}
