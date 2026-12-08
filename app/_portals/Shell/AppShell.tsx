// Dashboard frame (all portals)
// What it does: The persistent frame for every /dashboard route: sidebar, header and access check.
"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ShieldAlert, ShieldX } from "lucide-react";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import ThemeSync from "@/app/components/ThemeSync";
import { usePreferences } from "@/app/lib/hooks/usePreferences";
import { canAccessRoute, navigationFor } from "@/app/lib/navigation";
import { workspaceHome } from "@/app/lib/roles";
import Sidebar from "@/app/_portals/Shell/Sidebar";
import Topbar from "@/app/_portals/Shell/Topbar";
import IdleSignOut from "@/app/_portals/Shell/IdleSignOut";
import PlanNotice from "@/app/_portals/Shell/PlanNotice";

/** The persistent frame for every /dashboard route: sidebar, header and access check. */
export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useAuth();
  // The Super Admin's own workspace has only the Admin Panel, so the usual overview would be empty.
  const toPanel = user.organization.accountType === "PLATFORM" && pathname === "/dashboard/admin";
  useEffect(() => {
    if (toPanel) router.replace("/dashboard/admin/panel");
  }, [router, toPanel]);
  // Next.js keeps the scroll position when the new page is still in view, so a button low on one
  // page opened the next page part-way down. Every new page starts at the top; Back and Forward
  // still return to where the person was.
  const backOrForward = useRef(false);
  useEffect(() => {
    const remember = () => { backOrForward.current = true; };
    window.addEventListener("popstate", remember);
    return () => window.removeEventListener("popstate", remember);
  }, []);
  useEffect(() => {
    if (backOrForward.current) backOrForward.current = false;
    else window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname]);
  const sections = useMemo(() => navigationFor(user), [user]);
  const { preferences, update } = usePreferences();
  const { theme, density, skin, motion, accent, companion, sidebarCollapsed: collapsed } = preferences.appearance;
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeMobile = useCallback(() => setMobileOpen(false), []);
  const allowed = canAccessRoute(pathname, user);
  // The API refuses everything else until it's on, so show what to do instead of failed pages.
  const needsTwoFactor = Boolean(user.twoFactor?.required && !user.twoFactor.enabled) && !pathname.startsWith("/dashboard/settings/security");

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
          <PlanNotice />
          {/* Keyed by path so each page gets a short entry transition (motion settings permitting). */}
          <div key={pathname} className="medsync-page-enter">
            {needsTwoFactor ? <TwoFactorRequired /> : allowed ? children : <AccessDenied home={workspaceHome(user.role)} />}
          </div>
        </main>
        <footer className="mx-auto w-full print:hidden max-w-[1440px] px-4 pb-6 text-xs text-ink-muted sm:px-6 lg:px-8">
          © 2026 MedSync Billing · Made by M.Shary
          {/* The free rate service asks for this link wherever its rates are used. */}
          {user.organization.pkrRateSource === "ExchangeRate-API" && (
            <> · <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">Rates By Exchange Rate API</a></>
          )}
        </footer>
      </div>
    </div>
  );
}

function TwoFactorRequired() {
  return (
    <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-line bg-surface p-8 text-center shadow-sm">
      <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-700 dark:text-amber-300">
        <ShieldAlert className="size-6" aria-hidden="true" />
      </span>
      <h1 className="mt-4 text-xl font-bold text-ink">Turn on two-step sign-in to continue</h1>
      <p className="mt-2 text-sm leading-6 text-ink-muted">
        Your organization requires it for every staff account. It takes about a minute with an
        authenticator app on your phone.
      </p>
      <Link
        href="/dashboard/settings/security"
        className="mt-6 inline-flex rounded-xl bg-navy px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-deep"
      >
        Set it up
      </Link>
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
