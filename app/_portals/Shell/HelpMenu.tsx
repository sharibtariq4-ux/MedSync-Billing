// Dashboard frame (all portals)
// What it does: The help menu in the top bar.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleHelp } from "lucide-react";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { useDismiss } from "@/app/lib/hooks/useDismiss";

/** Other components open this panel by dispatching this event. */
export const OPEN_HELP_EVENT = "medsync:open-help";

const SHORTCUTS: Array<[string, string]> = [
  ["Ctrl K  or  /", "Search"],
  ["Esc", "Close menus and dialogs"],
  ["Tab", "Move between controls"],
];

export default function HelpMenu() {
  const { user } = useAuth();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, containerRef, close, triggerRef);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_HELP_EVENT, show);
    return () => window.removeEventListener(OPEN_HELP_EVENT, show);
  }, []);

  const isPatient = user.role === "PATIENT";

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Help and support"
        className="rounded-xl p-2.5 text-ink-muted transition hover:bg-surface-muted hover:text-ink"
      >
        <CircleHelp className="size-5" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Help and support"
          className="absolute right-0 top-full z-50 mt-2 w-[min(92vw,340px)] rounded-2xl border border-line bg-surface p-4 shadow-xl shadow-navy-deep/10"
        >
          <p className="text-sm font-semibold text-ink">Help &amp; support</p>

          {isPatient && (
            <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs leading-5 text-ink">
              <strong>Medical emergency?</strong> Call <strong>911</strong> or go to the nearest emergency room.
              This portal is not monitored for urgent medical needs.
            </div>
          )}

          <p className="mt-3 text-sm leading-6 text-ink-muted">
            {isPatient
              ? `For questions about appointments, records or bills, contact ${user.organization.name} directly.`
              : `For account access, roles or permissions, contact your administrator at ${user.organization.name}.`}
          </p>

          <p className="mt-4 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Keyboard shortcuts</p>
          <dl className="mt-2 space-y-1.5">
            {SHORTCUTS.map(([keys, action]) => (
              <div key={keys} className="flex items-center justify-between gap-3 text-sm">
                <dt className="text-ink-muted">{action}</dt>
                <dd>
                  <kbd className="rounded-md border border-line bg-surface-muted px-1.5 py-0.5 font-sans text-[11px] font-semibold text-ink">
                    {keys}
                  </kbd>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
