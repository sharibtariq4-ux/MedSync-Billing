import { notFound } from "next/navigation";
import AuthLayout from "../../components/AuthLayout";
import AuthTabs from "../../components/auth/AuthTabs";
import { PORTALS, findPortal, portalLoginPath, portalRegisterPath, type Portal } from "../../lib/portals";
import type { ReactNode } from "react";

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

export function PortalMark({ portal }: { portal: Portal }) {
  const Icon = portal.icon;
  return (
    <span className="flex size-16 items-center justify-center rounded-2xl bg-linear-to-br from-teal to-brand-blue text-white shadow-lg shadow-brand-blue/25">
      <Icon className="size-8" aria-hidden="true" />
    </span>
  );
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
          registerLabel={portal.signUp === "self" ? "Sign up" : "Get access"}
        />
      }
    >
      <div key={active} className="medsync-enter">{children}</div>
    </AuthLayout>
  );
}
