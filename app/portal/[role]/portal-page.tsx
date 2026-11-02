import { notFound } from "next/navigation";
import AuthLayout from "../../components/AuthLayout";
import AuthTabs from "../../components/auth/AuthTabs";
import Spinner from "../../components/ui/Spinner";
import { PORTALS, findPortal, portalLoginPath, portalRegisterPath, type Portal } from "../../lib/portals";
import type { ReactNode } from "react";

/**
 * Shown while a portal page's `params` resolve. Every portal is prerendered, so
 * this only appears for the instant of a client navigation.
 */
export function PortalFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas text-brand-blue">
      <Spinner label="Loading portal" />
    </div>
  );
}

/** Every portal is prerendered; any other segment is a 404. */
export function portalStaticParams() {
  return PORTALS.map((portal) => ({ role: portal.slug }));
}

export async function resolvePortal(params: Promise<{ role: string }>): Promise<Portal> {
  const { role } = await params;
  const portal = findPortal(role);
  if (!portal) notFound();
  return portal;
}

/** The shared frame for a portal's Log in and Sign up pages. */
export function PortalAuthLayout({
  portal,
  active,
  children,
}: {
  portal: Portal;
  active: "login" | "register";
  children: ReactNode;
}) {
  return (
    <AuthLayout
      badge={portal.badge}
      headline={portal.headline}
      accent={portal.accent}
      intro={portal.intro}
      items={portal.panel}
      backLink={{ href: "/portals", label: "All portals" }}
      topAside={
        <span className="rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold text-ink-muted">
          {portal.name} portal
        </span>
      }
      tabs={
        <AuthTabs
          active={active}
          loginHref={portalLoginPath(portal.slug)}
          registerHref={portalRegisterPath(portal.slug)}
        />
      }
    >
      <div key={active} className="medsync-enter">{children}</div>
    </AuthLayout>
  );
}
