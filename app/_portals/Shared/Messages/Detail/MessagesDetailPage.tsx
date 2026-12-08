// Shared by several portals › Messages › Detail · route /dashboard/messages/[id]
// Page: One message conversation between a patient and the care team, with replies.
"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Paperclip, X } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass, inlineFieldClass } from "@/app/components/ui/TextField";
import {
  downloadThreadAttachment,
  getThread,
  replyToThread,
  sendThreadAttachment,
  updateThread,
  type MessageAttachment,
  type MessageCategory,
  type MessageThread,
} from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDateTimeIn } from "@/app/lib/zoned-time";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import { CATEGORY_LABEL, TEAM_LABEL } from "@/app/_portals/Shared/Messages/categories";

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
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const closed = thread.status === "CLOSED";

  function chooseFile(chosen: File | null) {
    setError("");
    if (chosen && chosen.size > 15 * 1024 * 1024) {
      setError("Files can be up to 15 MB.");
      return;
    }
    setFile(chosen);
  }

  async function send() {
    if (!body.trim() && !file) return;
    setPending("reply");
    setError("");
    try {
      onChange(file ? await sendThreadAttachment(thread.id, file, body.trim()) : await replyToThread(thread.id, body.trim()));
      setBody("");
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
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
                    {message.attachments.map((attachment) => (
                      <AttachmentLink key={attachment.id} threadId={thread.id} attachment={attachment} mine={mine} onError={setError} />
                    ))}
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
                {file && (
                  <p className="mt-2 inline-flex items-center gap-2 rounded-lg bg-surface-muted px-3 py-1.5 text-sm text-ink">
                    <Paperclip className="size-4 text-ink-muted" aria-hidden="true" />
                    {file.name} <span className="text-ink-muted">({formatSize(file.size)})</span>
                    <button
                      type="button"
                      aria-label="Remove attachment"
                      className="rounded p-0.5 text-ink-muted hover:text-red-600"
                      onClick={() => {
                        setFile(null);
                        if (fileInput.current) fileInput.current.value = "";
                      }}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </p>
                )}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-ink-muted">{isPatient ? "Not for emergencies: call 911." : "The patient is notified. The notification doesn't include your message."}</p>
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInput}
                      id="reply-file"
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,image/tiff"
                      className="sr-only"
                      onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
                    />
                    <Button variant="secondary" icon={<Paperclip className="size-4" aria-hidden="true" />} disabled={pending !== null} onClick={() => fileInput.current?.click()}>
                      Attach
                    </Button>
                    <Button loading={pending === "reply"} disabled={(!body.trim() && !file) || pending !== null} onClick={() => void send()}>Send</Button>
                  </div>
                </div>
                <p className="mt-1 text-xs text-ink-muted">Attach a PDF or photo up to 15 MB. Files are kept on {isPatient ? "your" : "the patient's"} record.</p>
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

function formatSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** A file sent in the conversation; downloads through the conversation's own access check. */
function AttachmentLink({ threadId, attachment, mine, onError }: { threadId: string; attachment: MessageAttachment; mine: boolean; onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  async function open() {
    setBusy(true);
    try {
      const { blob } = await downloadThreadAttachment(threadId, attachment.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = attachment.fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (downloadError) {
      onError(downloadError instanceof Error ? downloadError.message : "The file could not be downloaded.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void open()}
      className={`mt-2 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold ${mine ? "bg-white/15 text-white hover:bg-white/25" : "bg-surface text-ink hover:bg-surface-muted"}`}
    >
      <Paperclip className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{attachment.fileName}</span>
      <span className={`shrink-0 text-xs font-normal ${mine ? "text-white/75" : "text-ink-muted"}`}>{busy ? "Downloading…" : formatSize(attachment.sizeBytes)}</span>
    </button>
  );
}
