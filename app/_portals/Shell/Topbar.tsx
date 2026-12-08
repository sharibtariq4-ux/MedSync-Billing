// Dashboard frame (all portals)
// What it does: The top bar: search, help, notifications and the profile menu.
"use client";

import { usePathname } from "next/navigation";
import { ChevronRight, Menu } from "lucide-react";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { findActiveItem, WORKSPACE_LABELS, type NavSection } from "@/app/lib/navigation";
import { workspaceForRole } from "@/app/lib/roles";
import { LanguageToggle } from "@/app/lib/language";
import GlobalSearch from "@/app/_portals/Shell/GlobalSearch";
import HelpMenu from "@/app/_portals/Shell/HelpMenu";
import HospitalSwitcher from "@/app/_portals/Shell/HospitalSwitcher";
import MoneyToggle from "@/app/_portals/Shell/MoneyToggle";
import NotificationsMenu from "@/app/_portals/Shell/NotificationsMenu";
import ProfileMenu from "@/app/_portals/Shell/ProfileMenu";

export default function Topbar({
  sections,
  onOpenMobile,
  mobileOpen,
}: {
  sections: NavSection[];
  onOpenMobile: () => void;
  mobileOpen: boolean;
}) {
  const pathname = usePathname();
  const { user } = useAuth();
  const active = findActiveItem(sections, pathname);
  const crumbs = [
    WORKSPACE_LABELS[workspaceForRole(user.role)],
    ...(active ? [active.section.title, active.item.label] : []),
  ].filter((crumb, index, all) => all.indexOf(crumb) === index);

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/85 backdrop-blur-md supports-[backdrop-filter]:bg-surface/75 print:hidden">
      <div className="mx-auto flex h-16 w-full max-w-[1440px] items-center gap-2 px-3 sm:gap-3 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="Open navigation"
          aria-controls="medsync-sidebar"
          aria-expanded={mobileOpen}
          className="rounded-xl p-2.5 text-ink-muted hover:bg-surface-muted hover:text-ink lg:hidden"
        >
          <Menu className="size-5" aria-hidden="true" />
        </button>

        <nav aria-label="Breadcrumb" className="hidden min-w-0 2xl:block">
          <ol className="flex items-center gap-1.5 text-sm">
            {crumbs.map((crumb, index) => (
              <li key={crumb} className="flex min-w-0 items-center gap-1.5">
                {index > 0 && <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-ink-muted/60" />}
                <span
                  aria-current={index === crumbs.length - 1 ? "page" : undefined}
                  className={`truncate ${index === crumbs.length - 1 ? "font-semibold text-ink" : "text-ink-muted"}`}
                >
                  {crumb}
                </span>
              </li>
            ))}
          </ol>
        </nav>

        <div className="mx-auto w-full max-w-md min-w-0 flex-1 2xl:mr-0">
          <GlobalSearch sections={sections} />
        </div>

        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          <HospitalSwitcher />
          <MoneyToggle className="max-md:hidden" />
          <LanguageToggle className="max-sm:hidden" />
          <HelpMenu />
          <NotificationsMenu />
          <div className="mx-1 hidden h-6 w-px bg-line sm:block" aria-hidden="true" />
          <ProfileMenu />
        </div>
      </div>
    </header>
  );
}
