"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldX } from "lucide-react";
import { useAuth } from "../../lib/auth/AuthProvider";
import ThemeSync from "../../components/ThemeSync";
import { usePreferences } from "../../lib/hooks/usePreferences";
import { canAccessRoute, navigationFor } from "../../lib/navigation";
import { workspaceHome } from "../../lib/roles";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import IdleSignOut from "./IdleSignOut";

/** The persistent frame for every /dashboard route: sidebar, header and access check. */
export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const sections = useMemo(() => navigationFor(user), [user]);
  const { preferences, update } = usePreferences();
  const { theme, density, skin, motion, accent, companion, sidebarCollapsed: collapsed } = preferences.appearance;
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeMobile = useCallback(() => setMobileOpen(false), []);
  const allowed = canAccessRoute(pathname, user);

  return (
    <div className="medsync-shell min-h-screen bg-canvas text-ink">
      <ThemeSync appearance={{ theme, density, skin, motion, accent, companion }} />
      <IdleSignOut />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-60 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Printed statements and reports show only the page content. */}
      <div className="print:hidden">
      <Sidebar
        sections={sections}
        collapsed={collapsed}
        onToggleCollapsed={() => void update({ appearance: { sidebarCollapsed: !collapsed } }).catch(() => undefined)}
        mobileOpen={mobileOpen}
        onCloseMobile={closeMobile}
      />
      </div>

      <div className={`flex min-h-screen flex-col transition-[padding] duration-200 print:pl-0 ${collapsed ? "lg:pl-[76px]" : "lg:pl-64"}`}>
        <Topbar sections={sections} onOpenMobile={() => setMobileOpen(true)} mobileOpen={mobileOpen} />
        <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 focus:outline-none sm:px-6 sm:py-8 lg:px-8">
          {/* Keyed by path so each page gets a short entry transition (motion settings permitting). */}
          {user.twoFactor?.required && !user.twoFactor.enabled && !pathname.startsWith("/dashboard/settings/security") && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm print:hidden">
              <span className="text-ink"><strong>Two-step sign-in is required.</strong> Your organization asks every staff account to turn it on.</span>
              <Link href="/dashboard/settings/security" className="font-semibold text-brand-blue hover:text-teal">Turn it on →</Link>
            </div>
          )}
          <div key={pathname} className="medsync-page-enter">
            {allowed ? children : <AccessDenied home={workspaceHome(user.role)} />}
          </div>
        </main>
        <footer className="mx-auto w-full print:hidden max-w-[1440px] px-4 pb-6 text-xs text-ink-muted sm:px-6 lg:px-8">
          © 2026 MedSync Billing · Made by M.Shary
        </footer>
      </div>
    </div>
  );
}

function AccessDenied({ home }: { home: string }) {
  return (
    <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-line bg-surface p-8 text-center shadow-sm">
      <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-red-500/10 text-red-600">
        <ShieldX className="size-6" aria-hidden="true" />
      </span>
      <h1 className="mt-4 text-xl font-bold text-ink">You don&apos;t have access to this page</h1>
      <p className="mt-2 text-sm leading-6 text-ink-muted">
        This area isn&apos;t part of your role&apos;s workspace. If you think you need access, ask your
        organization&apos;s administrator.
      </p>
      <Link
        href={home}
        className="mt-6 inline-flex rounded-xl bg-navy px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-deep"
      >
        Go to my workspace
      </Link>
    </div>
  );
}
