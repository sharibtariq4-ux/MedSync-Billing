// Shared by several portals › Team Chat · route /dashboard/chat
// Page: The "Chat" page. Each chat belongs to one hospital.
"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type SubmitEvent } from "react";
import { ArrowLeft, Lock, MessageCirclePlus, Send } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import {
  getChat,
  getChatContacts,
  getOlderMessages,
  listChats,
  openAppointmentChat,
  openChatWith,
  sendChatMessage,
  type ChatContacts,
  type ChatMessage,
  type ChatRoom,
  type ChatSummary,
} from "@/app/lib/accounts-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { Localized, useT } from "@/app/lib/language";
import { formatDateTimeIn } from "@/app/lib/zoned-time";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const REFRESH_MS = 5000;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

export default function ChatPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading chat" /></div>}>
      <Localized><Chat /></Localized>
    </Suspense>
  );
}

/** Chats in the hospital that's open now. ?room= opens one, and ?appointment= opens that visit's chat. */
function Chat() {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useAuth();
  const roomId = params.get("room");
  const appointmentId = params.get("appointment");
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setChats(await listChats());
      setError("");
    } catch (loadError) {
      setError(messageOf(loadError));
    }
  }, []);

  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    // The next refresh waits for this one, so a slow connection never piles up requests.
    const tick = async () => {
      if (document.visibilityState === "visible") await refresh();
      if (!stopped) timer = window.setTimeout(() => void tick(), REFRESH_MS * 2);
    };
    void tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [refresh]);

  useEffect(() => {
    if (!appointmentId) return;
    let cancelled = false;
    openAppointmentChat(appointmentId)
      .then((room) => !cancelled && router.replace(`/dashboard/chat?room=${room.id}`))
      .catch((openError: unknown) => {
        if (cancelled) return;
        setError(messageOf(openError));
        router.replace("/dashboard/chat");
      });
    return () => {
      cancelled = true;
    };
  }, [appointmentId, router]);

  const opened = useCallback((id: string) => router.push(`/dashboard/chat?room=${id}`), [router]);

  return (
    <>
      <PageHeader
        eyebrow={user.organization.name}
        title={t("Chat")}
        description={t("Each chat belongs to one hospital. Switch hospital at the top to see your other chats.")}
        actions={<Button icon={<MessageCirclePlus className="size-4" aria-hidden="true" />} onClick={() => setStarting(true)}>{t("New chat")}</Button>}
      />
      {error && <div className="mb-4"><Alert tone="error">{t(error)}</Alert></div>}
      <div className="grid min-h-[32rem] overflow-hidden rounded-2xl border border-line bg-surface lg:grid-cols-[22rem_1fr]">
        <div className={`border-line lg:border-e ${roomId ? "hidden lg:block" : ""}`}>
          {!chats ? (
            !error && <div className="flex justify-center py-12 text-brand-blue"><Spinner label={t("Loading chat")} /></div>
          ) : !chats.length ? (
            <EmptyState title={t("No chats yet")} description={t("Press New chat to start one.")} />
          ) : (
            <ul className="max-h-[70vh] divide-y divide-line overflow-y-auto">
              {chats.map((chat) => (
                <li key={chat.id}>
                  <button type="button" onClick={() => opened(chat.id)} aria-current={chat.id === roomId ? "true" : undefined} className={`block w-full px-4 py-3 text-start hover:bg-surface-muted ${chat.id === roomId ? "bg-surface-muted" : ""}`}>
                    <span className="flex items-center justify-between gap-2">
                      <span className={`truncate text-sm text-ink ${chat.unread ? "font-bold" : "font-semibold"}`} dir="auto">{chat.person?.name ?? t("Unknown person")}</span>
                      {chat.unread && <span className="size-2.5 shrink-0 rounded-full bg-brand-blue"><span className="sr-only">{t("Unread")}</span></span>}
                      {chat.lockedReason && <Lock className="size-3.5 shrink-0 text-ink-muted" aria-label={t("Locked")} />}
                    </span>
                    {chat.person && <span className="mt-0.5 block truncate text-xs text-ink-muted" dir="ltr">{chat.person.roleLabel} - {chat.person.memberCode ?? "No ID"} - {chat.hospital}</span>}
                    <span className="mt-0.5 block truncate font-mono text-[11px] text-ink-muted" dir="ltr">{chat.linkId}</span>
                    {chat.preview && <span className="mt-1 block truncate text-sm text-ink-muted" dir="auto">{chat.preview}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={roomId ? "" : "hidden lg:block"}>
          {roomId ? (
            <Conversation key={roomId} id={roomId} timeZone={user.organization.timezone} onBack={() => router.push("/dashboard/chat")} onChanged={refresh} />
          ) : (
            <div className="flex h-full items-center justify-center p-8 text-sm text-ink-muted">{t("Choose a chat to read it.")}</div>
          )}
        </div>
      </div>
      {starting && <NewChat timeZone={user.organization.timezone} onClose={() => setStarting(false)} onOpened={(id) => { setStarting(false); opened(id); void refresh(); }} />}
    </>
  );
}

function Conversation({ id, timeZone, onBack, onChanged }: { id: string; timeZone: string; onBack: () => void; onChanged: () => Promise<void> }) {
  const t = useT();
  const [room, setRoom] = useState<ChatRoom | null>(null);
  /** Older pages, loaded above the newest messages. */
  const [earlier, setEarlier] = useState<ChatMessage[]>([]);
  const [hasOlder, setHasOlder] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    const tick = async () => {
      if (document.visibilityState === "visible") {
        try {
          const next = await getChat(id);
          // A refresh that started before a sent message must not hide it.
          if (!stopped) setRoom((current) => ((current?.messages.at(-1)?.createdAt ?? "") > (next.messages.at(-1)?.createdAt ?? "") ? current : next));
        } catch (loadError) {
          if (!stopped) setError(messageOf(loadError));
        }
      }
      if (!stopped) timer = window.setTimeout(() => void tick(), REFRESH_MS);
    };
    void tick().then(() => {
      if (!stopped) void onChanged();
    });
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [id, onChanged]);

  const lastId = room?.messages.at(-1)?.id;
  useEffect(() => {
    if (lastId) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [lastId]);

  async function older(first: ChatMessage) {
    setLoadingOlder(true);
    try {
      const page = await getOlderMessages(id, first.id);
      if (!active.current) return;
      setEarlier((current) => [...page.messages, ...(current.length ? current : (room?.messages ?? []))]);
      setHasOlder(page.older);
    } catch (loadError) {
      if (active.current) setError(messageOf(loadError));
    } finally {
      if (active.current) setLoadingOlder(false);
    }
  }

  async function send(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError("");
    try {
      const updated = await sendChatMessage(id, body);
      if (!active.current) return;
      setRoom(updated);
      setText("");
      void onChanged();
    } catch (sendError) {
      if (active.current) setError(messageOf(sendError));
    } finally {
      if (active.current) setSending(false);
    }
  }

  if (!room) {
    return error
      ? <div className="p-6"><Alert tone="error">{t(error)}</Alert></div>
      : <div className="flex justify-center py-12 text-brand-blue"><Spinner label={t("Loading chat")} /></div>;
  }

  const known = new Set(earlier.map((message) => message.id));
  const messages = [...earlier, ...room.messages.filter((message) => !known.has(message.id))];
  const canLoadOlder = hasOlder ?? room.older;

  return (
    <section className="flex h-full max-h-[78vh] flex-col" aria-label={room.person?.label}>
      <header className="flex items-start gap-3 border-b border-line px-4 py-3">
        <button type="button" onClick={onBack} aria-label={t("Back to chats")} className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted lg:hidden">
          <ArrowLeft className="size-5 rtl:rotate-180" aria-hidden="true" />
        </button>
        <div className="min-w-0">
          <h2 className="break-words font-semibold text-ink" dir="auto">{room.person?.label ?? t("Unknown person")}</h2>
          <p className="mt-0.5 break-all font-mono text-xs text-ink-muted" dir="ltr">{room.linkId}</p>
          {room.appointment && <p className="mt-0.5 text-xs text-ink-muted" dir="ltr">{formatDateTimeIn(room.appointment.startsAt, timeZone)}</p>}
        </div>
      </header>
      <div className="flex-1 space-y-3 overflow-y-auto p-4" role="log" aria-live="polite">
        {canLoadOlder && messages[0] && (
          <div className="text-center"><Button size="sm" variant="secondary" loading={loadingOlder} onClick={() => void older(messages[0])}>{t("Load older")}</Button></div>
        )}
        {!messages.length && <p className="py-8 text-center text-sm text-ink-muted">{t("No messages yet. Say hello.")}</p>}
        {messages.map((message) => (
          <div key={message.id} className={`flex ${message.mine ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 ${message.mine ? "bg-navy text-white" : "bg-surface-muted text-ink"}`}>
              <p className={`text-[11px] ${message.mine ? "text-slate-300" : "text-ink-muted"}`} dir="auto">{message.sender}</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6" dir="auto">{message.body}</p>
              <p className={`mt-1 text-[11px] ${message.mine ? "text-slate-300" : "text-ink-muted"}`} dir="ltr">{formatDateTimeIn(message.createdAt, timeZone)}</p>
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <footer className="border-t border-line p-4">
        {error && <div className="mb-3"><Alert tone="error">{t(error)}</Alert></div>}
        {room.lockedReason ? (
          <p className="flex items-center gap-2 text-sm text-ink-muted"><Lock className="size-4 shrink-0" aria-hidden="true" /> {t(room.lockedReason)}</p>
        ) : (
          <form onSubmit={send} className="flex items-end gap-2">
            <label htmlFor="chat-message" className="sr-only">{t("Message")}</label>
            <textarea
              id="chat-message"
              rows={2}
              maxLength={4000}
              dir="auto"
              value={text}
              placeholder={t("Write a message")}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }}
              className={`${fieldControlClass} min-w-0 flex-1 resize-none`}
            />
            <Button type="submit" loading={sending} disabled={!text.trim()} icon={<Send className="size-4 rtl:rotate-180" aria-hidden="true" />}>{t("Send")}</Button>
          </form>
        )}
      </footer>
    </section>
  );
}

function NewChat({ timeZone, onClose, onOpened }: { timeZone: string; onClose: () => void; onOpened: (id: string) => void }) {
  const t = useT();
  const { user } = useAuth();
  const [q, setQ] = useState("");
  const [contacts, setContacts] = useState<ChatContacts | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      getChatContacts(q.trim() || undefined)
        .then((result) => {
          if (cancelled) return;
          setContacts(result);
          setError("");
        })
        .catch((loadError: unknown) => !cancelled && setError(messageOf(loadError)));
    }, q ? 300 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [q]);

  async function open(key: string, start: () => Promise<ChatRoom>) {
    setBusy(key);
    setError("");
    try {
      onOpened((await start()).id);
    } catch (openError) {
      setError(messageOf(openError));
      setBusy(null);
    }
  }

  return (
    <Dialog open title={t("New chat")} description={user.organization.name} onClose={onClose}>
      <Localized className="space-y-5">
        <TextField
          label={t("Search by name or ID")}
          value={q}
          maxLength={80}
          data-autofocus
          hint={user.role === "PATIENT" ? undefined : t("Search to find patients.")}
          onChange={(event) => setQ(event.target.value)}
        />
        {error && <Alert tone="error">{t(error)}</Alert>}
        {!contacts ? !error && <div className="flex justify-center text-brand-blue"><Spinner label={t("Loading chat")} /></div> : (
          <>
            {contacts.appointments.length > 0 && (
              <section>
                <h3 className="mb-2 text-sm font-semibold text-ink">{t("From your appointments")}</h3>
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {contacts.appointments.map((visit) => (
                    <li key={visit.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-ink" dir="auto">{visit.person.label}</p>
                        <p className="break-all font-mono text-[11px] text-ink-muted" dir="ltr">{visit.code}</p>
                        <p className="text-xs text-ink-muted" dir="ltr">{formatDateTimeIn(visit.startsAt, timeZone)}</p>
                        {visit.lockedReason && <p className="mt-1 flex items-center gap-1 text-xs text-ink-muted"><Lock className="size-3.5 shrink-0" aria-hidden="true" /> {t(visit.lockedReason)}</p>}
                      </div>
                      <Button size="sm" disabled={Boolean(visit.lockedReason) || busy !== null} loading={busy === visit.id} onClick={() => void open(visit.id, () => openAppointmentChat(visit.id))}>{t("Chat")}</Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section>
              <h3 className="mb-2 text-sm font-semibold text-ink">{t("People")}</h3>
              {!contacts.people.length ? <p className="text-sm text-ink-muted">{t("Nobody was found.")}</p> : (
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {contacts.people.map((person) => (
                    <li key={person.id} className="flex items-center justify-between gap-3 p-3">
                      <p className="min-w-0 text-sm text-ink" dir="auto">{person.label}</p>
                      <Button size="sm" variant="secondary" disabled={busy !== null} loading={busy === person.id} onClick={() => void open(person.id, () => openChatWith(person.id))}>{t("Chat")}</Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </Localized>
    </Dialog>
  );
}
