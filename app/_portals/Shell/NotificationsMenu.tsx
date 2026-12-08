// Dashboard frame (all portals)
// What it does: The notifications bell in the top bar: unread count, list and mark as read.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck } from "lucide-react";
import Spinner from "@/app/components/ui/Spinner";
import {
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type AppNotification,
} from "@/app/lib/api-client";
import { useDismiss } from "@/app/lib/hooks/useDismiss";

const POLL_MS = 60_000;

const relativeFormat = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

function timeAgo(iso: string): string {
  const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const steps: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  for (const [unit, size] of steps) {
    if (Math.abs(seconds) >= size) return relativeFormat.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

export default function NotificationsMenu() {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [error, setError] = useState("");

  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, containerRef, close, triggerRef);

  // Poll the unread count while the tab is visible.
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      getUnreadNotificationCount()
        .then(({ count }) => {
          if (!cancelled) setUnread(count);
        })
        .catch(() => {
          // The badge is best-effort; the list shows errors when opened.
        });
    };
    refresh();
    const timer = window.setInterval(refresh, POLL_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  function toggle() {
    const next = !open;
    setOpen(next);
    if (!next) return;
    setError("");
    listNotifications()
      .then((list) => {
        setItems(list);
        setUnread(list.filter((item) => !item.readAt).length);
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Notifications could not be loaded.");
      });
  }

  function openItem(item: AppNotification) {
    if (!item.readAt) {
      setItems((current) => current?.map((entry) => entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry) ?? null);
      setUnread((count) => Math.max(0, count - 1));
      void markNotificationRead(item.id).catch(() => undefined);
    }
    if (item.link?.startsWith("/dashboard")) {
      setOpen(false);
      router.push(item.link);
    }
  }

  async function markAll() {
    const previous = items;
    setItems((current) => current?.map((entry) => ({ ...entry, readAt: entry.readAt ?? new Date().toISOString() })) ?? null);
    setUnread(0);
    try {
      await markAllNotificationsRead();
    } catch {
      setItems(previous);
      setError("Could not mark notifications as read. Please try again.");
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className="relative rounded-xl p-2.5 text-ink-muted transition hover:bg-surface-muted hover:text-ink"
      >
        <Bell className="size-5" aria-hidden="true" />
        {unread > 0 && (
          <span className="absolute right-1.5 top-1.5 flex min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-[18px] text-white ring-2 ring-surface">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 top-full z-50 mt-2 w-[min(92vw,380px)] overflow-hidden rounded-2xl border border-line bg-surface shadow-xl shadow-navy-deep/10"
        >
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-sm font-semibold text-ink">Notifications</p>
            {items?.some((item) => !item.readAt) && (
              <button
                type="button"
                onClick={() => void markAll()}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-brand-blue hover:bg-brand-blue/10"
              >
                <CheckCheck className="size-3.5" aria-hidden="true" /> Mark all read
              </button>
            )}
          </div>

          <div className="max-h-[420px] overflow-y-auto">
            {error && <p role="alert" className="px-4 py-6 text-center text-sm text-red-600">{error}</p>}
            {!error && items === null && (
              <p role="status" className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-ink-muted">
                <Spinner size="sm" /> Loading…
              </p>
            )}
            {!error && items?.length === 0 && (
              <div className="px-4 py-10 text-center">
                <p className="text-sm font-semibold text-ink">You&apos;re all caught up</p>
                <p className="mt-1 text-xs text-ink-muted">New activity that needs your attention will appear here.</p>
              </div>
            )}
            {!error && items && items.length > 0 && (
              <ul className="divide-y divide-line">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => openItem(item)}
                      className={`flex w-full gap-3 px-4 py-3 text-left transition hover:bg-surface-muted ${item.readAt ? "" : "bg-brand-blue/[0.04]"}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-1.5 size-2 shrink-0 rounded-full ${item.readAt ? "bg-transparent" : "bg-brand-blue"}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm ${item.readAt ? "text-ink" : "font-semibold text-ink"}`}>
                          {item.title}
                          {!item.readAt && <span className="sr-only"> (unread)</span>}
                        </span>
                        {item.body && <span className="mt-0.5 block text-xs leading-5 text-ink-muted">{item.body}</span>}
                        <span className="mt-1 block text-[11px] text-ink-muted">{timeAgo(item.createdAt)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
