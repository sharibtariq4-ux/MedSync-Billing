"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import {
  Bell,
  Bot,
  CalendarSync,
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
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/** planned: opens the module's roadmap page instead of a settings page. */
type Tab = { label: string; href: string; icon: LucideIcon; roles?: WorkspaceRole[]; planned?: boolean };

const TABS: Tab[] = [
  { label: "Account & general", href: "/dashboard/settings/account", icon: UserRound },
  { label: "Appearance", href: "/dashboard/settings/appearance", icon: Palette },
  { label: "Notifications", href: "/dashboard/settings/notifications", icon: Bell },
  { label: "Security & sessions", href: "/dashboard/settings/security", icon: ShieldCheck },
  { label: "Calendar link", href: "/dashboard/settings/calendar", icon: CalendarSync },
  { label: "Organization", href: "/dashboard/admin/organization", icon: Building2, roles: ["admin"] },
  { label: "Billing configuration", href: "/dashboard/settings/billing", icon: Receipt, roles: ["admin", "billing"] },
  { label: "AI assistant", href: "/dashboard/settings/ai", icon: Bot },
  { label: "Integrations", href: "/dashboard/admin/integrations", icon: Plug, roles: ["admin"] },
  { label: "Data management", href: "/dashboard/admin/data", icon: Database, roles: ["admin"] },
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
                active ? "bg-surface font-semibold text-ink shadow-sm ring-1 ring-line" : "text-ink-muted hover:bg-surface hover:text-ink"
              }`;
              return (
                <li key={tab.label} className="shrink-0">
                  <Link
                    href={tab.href}
                    aria-current={active ? "page" : undefined}
                    title={tab.planned ? "Planned: opens the roadmap for this section" : undefined}
                    className={className}
                  >
                    <Icon aria-hidden="true" className={`size-4 ${active ? "text-brand-blue" : ""}`} />
                    {tab.label}
                    {tab.planned && (
                      <span className="ml-auto rounded-full border border-line px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide">
                        Soon
                      </span>
                    )}
                  </Link>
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
