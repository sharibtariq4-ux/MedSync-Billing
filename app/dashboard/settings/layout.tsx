"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import {
  Bell,
  Bot,
  Building2,
  Database,
  Palette,
  Plug,
  Receipt,
  ShieldCheck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "../../lib/auth/AuthProvider";
import { workspaceForRole, type WorkspaceRole } from "../../lib/roles";
import { PageHeader } from "../components/WorkspacePage";

type Tab = { label: string; href?: string; icon: LucideIcon; roles?: WorkspaceRole[] };

const TABS: Tab[] = [
  { label: "Account & general", href: "/dashboard/settings/account", icon: UserRound },
  { label: "Appearance", href: "/dashboard/settings/appearance", icon: Palette },
  { label: "Notifications", href: "/dashboard/settings/notifications", icon: Bell },
  { label: "Security & sessions", href: "/dashboard/settings/security", icon: ShieldCheck },
  { label: "Organization", href: "/dashboard/admin/organization", icon: Building2, roles: ["admin"] },
  { label: "Billing configuration", icon: Receipt, roles: ["admin", "billing"] },
  { label: "AI assistant", icon: Bot },
  { label: "Integrations", icon: Plug, roles: ["admin"] },
  { label: "Data management", icon: Database, roles: ["admin"] },
];

export default function SettingsLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const workspace = workspaceForRole(user.role);
  const tabs = TABS.filter((tab) => !tab.roles || tab.roles.includes(workspace));

  return (
    <>
      <PageHeader title="Settings" description="Preferences for your account. They follow you on every device you sign in to." />
      <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
          <ul className="flex gap-1 lg:flex-col">
            {tabs.map((tab) => {
              const active = tab.href === pathname;
              const Icon = tab.icon;
              const className = `flex items-center gap-3 whitespace-nowrap rounded-xl px-3 py-2.5 text-sm transition ${
                active
                  ? "bg-surface font-semibold text-ink shadow-sm ring-1 ring-line"
                  : tab.href
                    ? "text-ink-muted hover:bg-surface hover:text-ink"
                    : "cursor-default text-ink-muted/70"
              }`;
              return (
                <li key={tab.label} className="shrink-0">
                  {tab.href ? (
                    <Link href={tab.href} aria-current={active ? "page" : undefined} className={className}>
                      <Icon aria-hidden="true" className={`size-4 ${active ? "text-brand-blue" : ""}`} />
                      {tab.label}
                    </Link>
                  ) : (
                    <span aria-disabled="true" title="Coming soon" className={className}>
                      <Icon aria-hidden="true" className="size-4" />
                      {tab.label}
                      <span className="ml-auto rounded-full border border-line px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide">
                        Soon
                      </span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="min-w-0 space-y-6">{children}</div>
      </div>
    </>
  );
}
