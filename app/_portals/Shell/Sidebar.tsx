// Dashboard frame (all portals)
// What it does: The left menu: the user's organization and the menu sections of their portal.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Lock, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import MedSyncMark from "@/app/components/MedSyncMark";
import MoneyToggle from "@/app/_portals/Shell/MoneyToggle";
import { getLoginUnread } from "@/app/lib/accounts-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { LanguageToggle, useT } from "@/app/lib/language";
import { findActiveItem, WORKSPACE_LABELS, type NavItem, type NavSection } from "@/app/lib/navigation";
import { workspaceForRole } from "@/app/lib/roles";

export default function Sidebar({
  sections,
  collapsed,
  onToggleCollapsed,
  mobileOpen,
  onCloseMobile,
}: {
  sections: NavSection[];
  collapsed: boolean;
  onToggleCollapsed: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const t = useT();
  const pathname = usePathname();
  const { user } = useAuth();
  const active = findActiveItem(sections, pathname)?.item;
  const unread = useLoginUnread(sections, pathname);
  // Features outside the plan stay in the menu, with a lock: "Upgrade your plan".
  const locked = (item: NavItem) => Boolean(item.feature && !user.isSuperAdmin && user.entitlements && !user.entitlements.features.includes(item.feature));
  // The drawer is always full width on small screens; collapse applies from lg up.
  const compact = collapsed && !mobileOpen;

  // Escape closes the mobile drawer.
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseMobile();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  return (
    <>
      {mobileOpen && (
        <div
          aria-hidden="true"
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-navy-deep/60 backdrop-blur-[2px] lg:hidden"
        />
      )}

      <aside
        id="medsync-sidebar"
        aria-label="Main navigation"
        className={`medsync-sidebar fixed inset-y-0 left-0 z-50 flex flex-col border-r border-white/5 bg-linear-to-b from-navy to-navy-deep text-slate-300 transition-[width,transform] duration-200 ease-out ${
          compact ? "lg:w-19" : "lg:w-64"
        } w-72 ${mobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full lg:translate-x-0"}`}
      >
        <div className={`flex h-16 shrink-0 items-center gap-3 border-b border-white/5 ${compact ? "justify-center px-2" : "px-5"}`}>
          <Link href="/dashboard" onClick={onCloseMobile} className="flex min-w-0 items-center gap-3" aria-label="MedSync Billing, go to overview">
            <MedSyncMark compact />
            {!compact && (
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-[15px] font-bold tracking-tight text-white">
                  MedSync <span className="text-teal">Billing</span>
                </span>
                <span className="block truncate text-[11px] text-slate-400">
                  {WORKSPACE_LABELS[workspaceForRole(user.role)]}
                </span>
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="ml-auto rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white lg:hidden"
          >
            <X className="size-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto overscroll-contain px-3 py-4 scrollbar-thin">
          {sections.map((section, index) => (
            <div key={section.title} className={index ? "mt-5" : ""}>
              {compact ? (
                index > 0 && <div className="mx-3 mb-3 border-t border-white/10" />
              ) : (
                <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  {t(section.title)}
                </p>
              )}
              <ul className="space-y-0.5">
                {section.items.map((item) => (
                  <li key={item.label}>
                    <NavLink item={item} active={item === active} compact={compact} onNavigate={onCloseMobile} locked={locked(item)} count={item.badge ? unread : 0} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className={`shrink-0 border-t border-white/5 p-3 ${compact ? "flex justify-center" : ""}`}>
          {!compact && (
            <div className="mb-2 rounded-xl bg-white/4 px-3 py-2.5">
              <p className="truncate text-xs font-semibold text-slate-200" title={user.organization.name}>
                {user.organization.name}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-slate-500"><span className="font-mono">{user.memberCode ?? "No ID yet"}</span></p>
              <LanguageToggle className="mt-1 -ml-2 text-slate-300 hover:bg-white/5 hover:text-white sm:hidden" />
              <MoneyToggle className="text-slate-300 hover:bg-white/5 hover:text-white md:hidden" />
            </div>
          )}
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-controls="medsync-sidebar"
            aria-expanded={!collapsed}
            className={`hidden items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-400 hover:bg-white/5 hover:text-white lg:flex ${compact ? "justify-center" : "w-full"}`}
          >
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
            {!compact && "Collapse"}
          </button>
        </div>
      </aside>
    </>
  );
}

/** New sign-ins since the administrator last opened Login activity. Checked every minute. */
export const LOGIN_SEEN_EVENT = "medsync:login-activity-seen";
function useLoginUnread(sections: NavSection[], pathname: string) {
  const wanted = sections.some((section) => section.items.some((item) => item.badge === "login-activity"));
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    const load = () => void getLoginUnread().then((result) => !cancelled && setCount(result.count)).catch(() => undefined);
    load();
    const timer = window.setInterval(load, 60_000);
    const seen = () => setCount(0);
    window.addEventListener(LOGIN_SEEN_EVENT, seen);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener(LOGIN_SEEN_EVENT, seen);
    };
  }, [wanted, pathname]);
  return wanted ? count : 0;
}

function NavLink({
  item,
  active,
  compact,
  onNavigate,
  locked = false,
  count = 0,
}: {
  item: NavItem;
  active: boolean;
  compact: boolean;
  onNavigate: () => void;
  locked?: boolean;
  count?: number;
}) {
  const t = useT();
  const Icon = item.icon;
  const planned = item.status === "planned";
  const base = `group relative flex items-center gap-3 rounded-lg text-sm transition ${compact ? "justify-center px-0 py-2.5" : "px-3 py-2"}`;
  const tooltip = compact
    ? `${item.label}${planned ? " (coming soon)" : item.status === "preview" ? " (preview)" : ""}`
    : planned
      ? "Coming soon"
      : undefined;

  const content = (
    <>
      {active && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-0.75 rounded-full bg-teal" />}
      <Icon aria-hidden="true" className={`size-4.5 shrink-0 ${active ? "text-teal" : planned ? "text-slate-600" : "text-slate-400 group-hover:text-slate-200"}`} />
      {compact ? (
        <span className="sr-only">{item.label}</span>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate">{t(item.label)}</span>
          {planned && (
            <span className="rounded-full border border-white/10 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Soon
            </span>
          )}
          {locked && (
            <span title={t("Upgrade your plan")} className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 px-1.5 py-px text-[10px] font-semibold text-amber-300">
              <Lock className="size-3" aria-hidden="true" /> {t("Upgrade")}
            </span>
          )}
          {count > 0 && !locked && (
            <span className="rounded-full bg-red-500 px-1.5 py-px text-[10px] font-bold text-white" aria-label={`${count} ${t("unread")}`} data-unread={count}>{count > 99 ? "99+" : count}</span>
          )}
          {item.status === "preview" && (
            <span title="Preview: data stays in this browser" className="size-1.5 rounded-full bg-amber-400/80">
              <span className="sr-only">(preview, browser-only data)</span>
            </span>
          )}
        </>
      )}
    </>
  );

  if (!item.href) {
    return (
      <span aria-disabled="true" title={tooltip} className={`${base} cursor-default text-slate-500`}>
        {content}
      </span>
    );
  }

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      title={tooltip}
      aria-current={active ? "page" : undefined}
      className={`${base} ${
        active
          ? "bg-white/8 font-semibold text-white"
          : planned
            ? "text-slate-500 hover:bg-white/4"
            : "text-slate-300 hover:bg-white/5 hover:text-white"
      }`}
    >
      {content}
    </Link>
  );
}
