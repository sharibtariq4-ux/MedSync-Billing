// Shared by several portals › AI Chat · route /dashboard/ai-chat
// Page: The "MedBot" page. Chat with the AI assistant; it uses only what the user's role can open, and changes run only after the user confirms.
"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { BookOpen, History, MessageSquarePlus, Search, Send, ShieldCheck, Square, Trash2 } from "lucide-react";
import ReplyText from "@/app/components/ai/ReplyText";
import Companion from "@/app/components/companions/Companion";
import MedBotOrb from "@/app/components/MedBotOrb";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Spinner from "@/app/components/ui/Spinner";
import {
  ApiError,
  cancelAiAction,
  confirmAiAction,
  deleteAiConversation,
  deleteAllAiConversations,
  getAiConversation,
  getAiStatus,
  listAiConversations,
  streamAiChat,
  type AiAction,
  type AiConversationSummary,
  type AiSource,
  type AiStatus,
} from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { workspaceForRole, type WorkspaceRole } from "@/app/lib/roles";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/** Starter questions per workspace; each matches what MedBot can do there today. */
const SUGGESTIONS: Record<WorkspaceRole, string[]> = {
  patient: ["When is my next appointment?", "Book an appointment", "What do I owe?", "What are the symptoms of diabetes?"],
  receptionist: ["Who is on today's schedule?", "Find open times tomorrow", "Register a new patient", "Which appointments aren't confirmed?"],
  doctor: ["What's on my schedule today?", "Which notes still need signing?", "Show my revenue this month", "Show my follow-ups"],
  billing: ["Show all pending claims", "Find duplicate claims", "Show outstanding balances", "Generate this month's revenue report"],
  admin: ["Give me this month's hospital summary", "Generate this month's revenue report", "Show user activity this week", "What problems need attention?"],
};

type ChatEntry = {
  key: string;
  role: "USER" | "ASSISTANT";
  text: string;
  tools: string[];
  emergency?: string | null;
  notice?: { tone: "warning" | "error"; message: string } | null;
  pending?: boolean;
  sources?: AiSource[];
  suggestions?: string[];
  action?: AiAction | null;
};

function relativeDay(value: string) {
  const date = new Date(value);
  const days = Math.floor((Date.now() - date.getTime()) / 86_400_000);
  if (days < 1) return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (days < 7) return date.toLocaleDateString([], { weekday: "short" });
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export default function AiChatPage() {
  const { user } = useAuth();
  const workspace = workspaceForRole(user.role);
  const isPatient = user.role === "PATIENT";

  const [status, setStatus] = useState<AiStatus | null>(null);
  const [conversations, setConversations] = useState<AiConversationSummary[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [error, setError] = useState("");
  const [deciding, setDeciding] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const available = Boolean(status?.available);
  const canSend = available || (isPatient && status !== null);

  const refreshConversations = useCallback(() => {
    listAiConversations().then(setConversations).catch(() => setConversations([]));
  }, []);

  useEffect(() => {
    getAiStatus().then(setStatus).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "MedBot's status could not be loaded."));
    refreshConversations();
    // "Ask MedBot" links elsewhere in MedSync open this page with a question ready to review and send.
    const ask = new URLSearchParams(window.location.search).get("ask");
    if (ask) {
      setDraft(ask.slice(0, 4000));
      window.history.replaceState(null, "", window.location.pathname);
      inputRef.current?.focus();
    }
    return () => abortRef.current?.abort();
  }, [refreshConversations]);

  // Keep the newest text in view while a reply streams.
  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [entries]);

  const openConversation = async (id: string) => {
    if (streaming || id === activeId) return;
    setError("");
    setLoadingConversation(true);
    try {
      const conversation = await getAiConversation(id);
      setActiveId(conversation.id);
      setEntries(
        conversation.messages.map((message) => ({
          key: message.id,
          role: message.role,
          text: message.text,
          tools: message.tools,
          emergency: message.guidance,
          sources: message.sources,
          suggestions: message.suggestions,
          action: message.action,
        })),
      );
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "The conversation could not be opened.");
    } finally {
      setLoadingConversation(false);
    }
  };

  const startNew = () => {
    if (streaming) return;
    setActiveId(null);
    setEntries([]);
    setError("");
    inputRef.current?.focus();
  };

  const removeConversation = async (id: string) => {
    if (!window.confirm("Delete this conversation? This can't be undone.")) return;
    try {
      await deleteAiConversation(id);
      if (id === activeId) startNew();
      refreshConversations();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "The conversation could not be deleted.");
    }
  };

  const removeAll = async () => {
    if (!window.confirm("Delete all of your MedBot conversations? This can't be undone.")) return;
    try {
      await deleteAllAiConversations();
      startNew();
      refreshConversations();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Your conversations could not be deleted.");
    }
  };

  const send = async (text: string) => {
    const message = text.trim();
    // A patient can always send, because emergency guidance works even when MedBot is off.
    if (!message || streaming || !canSend) return;
    setError("");
    setDraft("");
    const replyKey = `reply-${Date.now()}`;
    setEntries((current) => [
      ...current,
      { key: `user-${Date.now()}`, role: "USER", text: message, tools: [] },
      { key: replyKey, role: "ASSISTANT", text: "", tools: [], pending: true },
    ]);
    const updateReply = (change: (entry: ChatEntry) => ChatEntry) =>
      setEntries((current) => current.map((entry) => (entry.key === replyKey ? change(entry) : entry)));

    let conversationId = activeId;
    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    try {
      await streamAiChat(
        { conversationId: activeId ?? undefined, message },
        (event) => {
          switch (event.type) {
            case "conversation":
              conversationId = event.id;
              setActiveId(event.id);
              break;
            case "emergency":
              updateReply((entry) => ({ ...entry, emergency: event.guidance }));
              break;
            case "tool":
              updateReply((entry) => ({ ...entry, tools: entry.tools.includes(event.label) ? entry.tools : [...entry.tools, event.label] }));
              break;
            case "text":
              updateReply((entry) => ({ ...entry, text: entry.text + event.delta }));
              break;
            case "sources":
              updateReply((entry) => ({ ...entry, sources: event.sources }));
              break;
            case "suggestions":
              updateReply((entry) => ({ ...entry, suggestions: event.suggestions }));
              break;
            case "action":
              updateReply((entry) => ({ ...entry, action: event.action }));
              break;
            case "notice":
              updateReply((entry) => ({ ...entry, notice: { tone: "warning", message: event.message } }));
              break;
            case "error":
              updateReply((entry) => ({ ...entry, notice: { tone: "error", message: event.message } }));
              break;
            case "done":
              updateReply((entry) => ({ ...entry, key: event.messageId, pending: false }));
              break;
          }
        },
        controller.signal,
      );
    } catch (sendError) {
      const stopped = controller.signal.aborted;
      updateReply((entry) => ({
        ...entry,
        notice: stopped ? { tone: "warning", message: "You stopped this reply." } : { tone: "error", message: sendError instanceof ApiError ? sendError.message : "MedBot couldn't be reached. Try again." },
      }));
      if (!stopped && sendError instanceof ApiError && sendError.status === 403) getAiStatus().then(setStatus).catch(() => undefined);
    } finally {
      updateReply((entry) => ({ ...entry, pending: false }));
      // A typed "yes" or "no", or a newer card, also changes the older ones.
      const id = conversationId;
      if (id && entries.some((entry) => entry.action?.status === "PENDING")) {
        getAiConversation(id)
          .then((saved) => {
            const status = new Map(saved.messages.flatMap((item) => (item.action ? [[item.action.id, item.action.status] as const] : [])));
            setEntries((current) => current.map((entry) => (entry.action ? { ...entry, action: { ...entry.action, status: status.get(entry.action.id) ?? entry.action.status } } : entry)));
          })
          // The server still refuses a card that's already been used.
          .catch(() => undefined);
      }
      abortRef.current = null;
      setStreaming(false);
      refreshConversations();
    }
  };

  /** Confirms or cancels the change on a card. */
  const decide = async (action: AiAction, confirm: boolean) => {
    if (deciding || streaming) return;
    setDeciding(action.id);
    setError("");
    const update = (status: string) => setEntries((current) => current.map((entry) => (entry.action?.id === action.id ? { ...entry, action: { ...entry.action, status } } : entry)));
    try {
      const result = await (confirm ? confirmAiAction(action.id) : cancelAiAction(action.id));
      update(result.status);
      setEntries((current) => [...current, { key: `action-${Date.now()}`, role: "ASSISTANT", text: result.message, tools: [] }]);
    } catch (decideError) {
      // It may have finished even if the answer was lost, so it can't be pressed again.
      update("CLOSED");
      setError(decideError instanceof ApiError ? decideError.message : "The answer was lost, so this may or may not be done. Check the page before you try again.");
    } finally {
      setDeciding("");
      refreshConversations();
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void send(draft);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send(draft);
    }
  };

  const lastKey = entries[entries.length - 1]?.key;

  return (
    <>
      <PageHeader
        eyebrow="Intelligence"
        title="MedBot"
        description={isPatient ? "Ask about your care, bills and health. Nothing changes until you confirm it." : "Ask about your work. MedBot uses only what your role can open, and nothing changes until you confirm it."}
        actions={<Button variant="secondary" icon={<MessageSquarePlus className="size-4" />} onClick={startNew} disabled={streaming}>New conversation</Button>}
      />

      {status && !available && (
        <div className="mb-6">
          <Alert tone="warning" title="MedBot is unavailable">
            {status.message}
            {status.reason === "NOT_CONFIGURED" && user.role === "ADMIN" && " Add ANTHROPIC_API_KEY to the API server's environment and restart it."}
            {(status.reason === "DISABLED" || status.reason === "ROLE_DISABLED") && user.role === "ADMIN" && (
              <> Turn it on in <Link href="/dashboard/settings/ai" className="font-semibold text-brand-blue underline-offset-2 hover:underline">Settings → AI assistant</Link>.</>
            )}
          </Alert>
        </div>
      )}
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}

      {isPatient && status && !available && (
        <div className="mb-6"><Alert tone="error" title="In an emergency"><Guidance text={status.emergencyGuidance} /></Alert></div>
      )}

      <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside aria-label="Your conversations" className="medsync-card order-2 rounded-2xl border border-line bg-surface p-4 shadow-(--medsync-shadow) lg:order-1">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <History className="size-4 text-ink-muted" aria-hidden="true" />
              Your conversations
            </h2>
            {conversations && conversations.length > 0 && (
              <button type="button" onClick={() => void removeAll()} disabled={streaming} className="text-xs font-medium text-ink-muted hover:text-red-600 disabled:opacity-50">
                Delete all
              </button>
            )}
          </div>
          {conversations === null ? (
            <Spinner label="Loading conversations" />
          ) : conversations.length === 0 ? (
            <p className="text-sm text-ink-muted">No conversations yet. Only you can see yours.</p>
          ) : (
            <ul className=".max-h-\[28rem\] {
    max-height: 28rem /* 448px */;
} space-y-1 overflow-y-auto">
              {conversations.map((conversation) => (
                <li key={conversation.id} className="group flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void openConversation(conversation.id)}
                    aria-current={conversation.id === activeId ? "true" : undefined}
                    disabled={streaming}
                    className={`min-w-0 flex-1 rounded-lg px-2.5 py-2 text-left text-sm transition disabled:cursor-not-allowed ${
                      conversation.id === activeId ? "bg-surface-muted font-semibold text-ink" : "text-ink-muted hover:bg-surface-muted hover:text-ink"
                    }`}
                  >
                    <span className="block truncate">{conversation.title}</span>
                    <span className="block text-xs font-normal text-ink-muted">{relativeDay(conversation.lastMessageAt)}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeConversation(conversation.id)}
                    disabled={streaming}
                    aria-label={`Delete conversation: ${conversation.title}`}
                    className="rounded-lg p-2 text-ink-muted opacity-70 transition hover:bg-red-500/10 hover:text-red-600 group-hover:opacity-100 disabled:opacity-40"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <section aria-label="Chat with MedBot" className="medsync-card order-1 flex min-h-128 flex-col rounded-2xl border border-line bg-surface shadow-(--medsync-shadow) lg:order-2">
          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6 lg:max-h-[60vh]" aria-live="polite" aria-busy={streaming}>
            {loadingConversation ? (
              <Spinner label="Opening conversation" />
            ) : entries.length === 0 ? (
              <div className="flex flex-col items-center py-6 text-center">
                <span className="flex items-end gap-2">
                  <MedBotOrb size={84} label="MedBot" />
                  <Companion size={80} />
                </span>
                <h2 className="mt-4 text-lg font-semibold text-ink">How can I help?</h2>
                {status && status.tools.length > 0 && (
                  <p className="mt-2 max-w-lg text-sm text-ink-muted">I use your real MedSync records. Health answers come from MedlinePlus, FDA, NIH and WHO, with links.</p>
                )}
                {status && status.tools.length === 0 && (
                  <p className="mt-2 max-w-lg text-sm text-ink-muted">Health answers come from MedlinePlus, FDA, NIH and WHO, with links.</p>
                )}
                <div className="mt-5 flex max-w-2xl flex-wrap justify-center gap-2">
                  {SUGGESTIONS[workspace].map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => void send(suggestion)}
                      disabled={!available || streaming}
                      className="rounded-full border border-line bg-surface-muted px-3.5 py-2 text-sm text-ink transition hover:border-brand-blue/40 hover:text-brand-blue disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              entries.map((entry) =>
                entry.role === "USER" ? (
                  <div key={entry.key} className="flex justify-end">
                    <p className="medsync-ai-bubble--user max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md px-4 py-2.5 text-sm leading-6">{entry.text}</p>
                  </div>
                ) : (
                  <div key={entry.key} className="flex items-start gap-3">
                    <span className="mt-1 shrink-0"><MedBotOrb size={28} /></span>
                    <div className="medsync-ai-bubble--assistant min-w-0 max-w-[90%] space-y-3 rounded-2xl rounded-tl-md px-4 py-3 text-ink">
                      {entry.emergency && <Alert tone="error" title="Get emergency help now"><Guidance text={entry.emergency} /></Alert>}
                      {entry.tools.length > 0 && (
                        <ul className="flex flex-wrap gap-1.5" aria-label="What MedBot looked up">
                          {entry.tools.map((tool) => (
                            <li key={tool} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs text-ink-muted">
                              <Search className="size-3" aria-hidden="true" />
                              {tool}
                            </li>
                          ))}
                        </ul>
                      )}
                      {entry.text ? (
                        <ReplyText text={entry.text} />
                      ) : (
                        entry.pending && !entry.emergency && (
                          <span className="medsync-ai-typing inline-flex py-1" role="status" aria-label="MedBot is working">
                            <span /><span /><span />
                          </span>
                        )
                      )}
                      {entry.action && <ActionCard action={entry.action} busy={deciding === entry.action.id} disabled={Boolean(deciding) || streaming || !available} onDecide={(confirm) => void decide(entry.action!, confirm)} />}
                      {entry.sources && entry.sources.length > 0 && (
                        <div className="border-t border-line pt-2">
                          <p className="flex items-center gap-1.5 text-xs font-semibold text-ink"><BookOpen className="size-3.5" aria-hidden="true" /> Sources</p>
                          <ul className="mt-1 space-y-1 text-xs">
                            {entry.sources.filter((source) => /^https:\/\//.test(source.url) || /^\/first-aid(#[a-z0-9-]+)?$/.test(source.url)).map((source) => (
                              <li key={source.url} className="break-words">
                                <a href={source.url} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-blue underline-offset-2 hover:underline">{source.title}</a>
                                <span className="text-ink-muted"> · {source.publisher}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {entry.key === lastKey && !entry.pending && available && entry.suggestions && entry.suggestions.length > 0 && (
                        <div className="flex flex-wrap gap-2" aria-label="Suggested questions">
                          {entry.suggestions.map((suggestion) => (
                            <button key={suggestion} type="button" disabled={streaming || Boolean(deciding)} onClick={() => void send(suggestion)} className="min-h-9 rounded-full border border-line bg-surface px-3 py-1.5 text-xs text-ink transition hover:border-brand-blue/40 hover:text-brand-blue disabled:opacity-50">
                              {suggestion}
                            </button>
                          ))}
                        </div>
                      )}
                      {entry.notice && <Alert tone={entry.notice.tone}>{entry.notice.message}</Alert>}
                    </div>
                  </div>
                ),
              )
            )}
          </div>

          <form onSubmit={onSubmit} className="border-t border-line p-4 sm:p-5">
            <label htmlFor="medbot-message" className="sr-only">Message MedBot</label>
            <div className="flex items-end gap-2">
              <textarea
                id="medbot-message"
                ref={inputRef}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={onKeyDown}
                rows={2}
                maxLength={4000}
                disabled={!canSend}
                placeholder={available ? "Ask MedBot… (Enter to send, Shift+Enter for a new line)" : isPatient ? "MedBot is off, but it still shows emergency guidance" : "MedBot is unavailable"}
                className=".min-h-\[3rem\] {
    min-height: 3rem /* 48px */;
} flex-1 resize-y rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink outline-none transition placeholder:text-ink-muted focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/20 disabled:cursor-not-allowed disabled:opacity-60"
              />
              {streaming ? (
                <Button type="button" variant="secondary" icon={<Square className="size-4" />} onClick={() => abortRef.current?.abort()}>Stop</Button>
              ) : (
                <Button type="submit" icon={<Send className="size-4" />} disabled={!canSend || Boolean(deciding) || !draft.trim()}>Send</Button>
              )}
            </div>
            <p className="mt-2 text-xs text-ink-muted">
              MedBot can make mistakes; check important details in MedSync.
              {isPatient ? " It can't diagnose or prescribe. In an emergency, call your local emergency number now and don't wait for a reply." : ""}
              {status?.dataMode === "SANDBOX" ? " Demo organization: sample data only." : ""}
              {status?.engine === "free" ? " Answers are made on MedSync's own server. Your questions aren't sent to an AI company." : ""}
            </p>
          </form>
        </section>
      </div>
    </>
  );
}
/** Each line goes in its own language's direction. Urdu is right to left. */
function Guidance({ text }: { text: string }) {
  return text.split("\n").map((line) => <span key={line} dir="auto" className="block font-medium text-ink [&+&]:mt-2">{line}</span>);
}

const ACTION_STATUS: Record<string, string> = {
  DONE: "Done",
  FAILED: "Not completed",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired. Ask again if you still need it.",
  RUNNING: "Started. Check the page to see if it finished.",
  CLOSED: "Closed",
};

/** A change MedBot prepared. It happens only when the person confirms it. */
function ActionCard({ action, busy, disabled, onDecide }: { action: AiAction; busy: boolean; disabled: boolean; onDecide: (confirm: boolean) => void }) {
  return (
    <section aria-label={action.summary.title} className="rounded-xl border border-brand-blue/40 bg-surface p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-ink"><ShieldCheck className="size-4 text-brand-blue" aria-hidden="true" /> {action.summary.title}</h3>
      <dl className="mt-3 space-y-1.5 text-sm">
        {action.summary.rows.map((row) => (
          <div key={row.label} className="grid gap-x-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <dt className="text-ink-muted">{row.label}</dt>
            <dd className=" .break-words {
    overflow-wrap: break-word;
}
font-medium text-ink" dir="auto">{row.value}</dd>
          </div>
        ))}
      </dl>
      {action.summary.note && <p className="mt-3 text-xs leading-5 text-ink-muted">{action.summary.note}</p>}
      {action.status === "PENDING" ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button loading={busy} disabled={disabled} onClick={() => onDecide(true)}>{action.summary.confirm}</Button>
          <Button variant="secondary" disabled={disabled} onClick={() => onDecide(false)}>Don&apos;t do this</Button>
        </div>
      ) : (
        <p className="mt-3 text-sm font-semibold text-ink">{ACTION_STATUS[action.status] ?? "Closed"}</p>
      )}
    </section>
  );
}
