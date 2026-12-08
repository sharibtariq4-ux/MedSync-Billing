// Dashboard frame (all portals)
// What it does: The profile menu in the top bar: the user's name, settings links and sign out.
"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { BellRing, ChevronDown, CircleHelp, LogOut, Settings, ShieldCheck, UserRound, type LucideIcon } from "lucide-react";
import Avatar from "@/app/components/ui/Avatar";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { useDismiss } from "@/app/lib/hooks/useDismiss";
import { ROLE_LABELS } from "@/app/lib/roles";
import { OPEN_HELP_EVENT } from "@/app/_portals/Shell/HelpMenu";

const ACCOUNT_ITEMS: Array<{ label: string; icon: LucideIcon; href: string }> = [
  { label: "My Profile", icon: UserRound, href: "/dashboard/profile" },
  { label: "Account Settings", icon: Settings, href: "/dashboard/settings/account" },
  { label: "Notification Preferences", icon: BellRing, href: "/dashboard/settings/notifications" },
  { label: "Security & Sessions", icon: ShieldCheck, href: "/dashboard/settings/security" },
];

export function displayNameFor(user: { firstName: string | null; lastName: string | null; email: string }) {
  return [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email;
}

export default function ProfileMenu() {
  const { user, signOut } = useAuth();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, containerRef, close, triggerRef);

  const name = displayNameFor(user);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`Account menu for ${name}`}
        className="flex items-center gap-2 rounded-xl p-1 pr-1.5 transition hover:bg-surface-muted sm:pr-2"
      >
        <Avatar name={name} src={user.avatarUrl} size={34} />
        <span className="hidden min-w-0 text-left leading-tight md:block">
          <span className="block max-w-[150px] truncate text-sm font-semibold text-ink">{name}</span>
          <span className="block text-[11px] text-ink-muted">{ROLE_LABELS[user.role]}</span>
        </span>
        <ChevronDown aria-hidden="true" className={`hidden size-4 text-ink-muted transition md:block ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[min(92vw,300px)] overflow-hidden rounded-2xl border border-line bg-surface shadow-xl shadow-navy-deep/10">
          <div className="flex items-center gap-3 border-b border-line px-4 py-4">
            <Avatar name={name} src={user.avatarUrl} size={44} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{name}</p>
              <p className="truncate text-xs text-ink-muted">{user.email}</p>
              <p className="mt-1 truncate text-[11px] text-ink-muted">
                {ROLE_LABELS[user.role]} · {user.organization.name}
              </p>
            </div>
          </div>

          <ul className="py-2">
            {ACCOUNT_ITEMS.map((item) => (
              <li key={item.label}>
                <Link
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className="flex w-full items-center gap-3 px-4 py-2 text-sm text-ink transition hover:bg-surface-muted"
                >
                  <item.icon aria-hidden="true" className="size-4 shrink-0" />
                  {item.label}
                </Link>
              </li>
            ))}
            <li>
              <MenuRow
                icon={CircleHelp}
                onClick={() => {
                  setOpen(false);
                  window.dispatchEvent(new Event(OPEN_HELP_EVENT));
                }}
              >
                Help &amp; Support
              </MenuRow>
            </li>
          </ul>

          <div className="border-t border-line py-2">
            <MenuRow
              icon={LogOut}
              onClick={() => {
                setSigningOut(true);
                void signOut();
              }}
              disabled={signingOut}
              tone="danger"
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </MenuRow>
          </div>
        </div>
      )}
    </div>
  );
}

function MenuRow({
  icon: Icon,
  children,
  onClick,
  disabled,
  tone,
}: {
  icon: LucideIcon;
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  tone?: "danger";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm transition disabled:cursor-default ${
        tone === "danger"
          ? "text-red-600 hover:bg-red-500/10 disabled:opacity-60"
          : disabled
            ? "text-ink-muted"
            : "text-ink hover:bg-surface-muted"
      }`}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {children}
    </button>
  );
}
