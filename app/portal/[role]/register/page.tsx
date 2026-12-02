import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import SignUpForm from "../../../components/auth/SignUpForm";
import SignUpIntro from "../../../components/auth/SignUpIntro";
import { Localized } from "../../../lib/language";
import { portalLoginPath } from "../../../lib/portals";
import { PortalAuthLayout, PortalFallback, portalStaticParams, resolvePortal } from "../portal-page";

type Props = { params: Promise<{ role: string }> };

export const generateStaticParams = portalStaticParams;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const portal = await resolvePortal(params);
  return { title: `${portal.name} Sign Up` };
}

// The params read lives inside Suspense so the route's App Shell stays URL-independent.
export default function PortalRegisterPage({ params }: Props) {
  return (
    <Suspense fallback={<PortalFallback />}>
      <PortalRegister params={params} />
    </Suspense>
  );
}

async function PortalRegister({ params }: Props) {
  const portal = await resolvePortal(params);
  const loginLink = (
    <p className="mt-6 text-center text-sm text-ink-muted">
      Already have an account?{" "}
      <Link href={portalLoginPath(portal.slug)} replace className="font-semibold text-brand-blue hover:text-teal">
        Log in
      </Link>
    </p>
  );

  return (
    <PortalAuthLayout portal={portal} active="register">
      <Localized>
        <SignUpIntro role={portal.role} />
        <SignUpForm role={portal.role} portal={portal.slug} />
      </Localized>
      {loginLink}
      {portal.slug === "admin" && (
        <p className="mt-3 text-center text-xs leading-5 text-ink-muted">
          Setting up MedSync Billing for the first time? Use the one-time{" "}
          <Link href="/setup" className="font-semibold text-brand-blue hover:text-teal">organization setup</Link>.
        </p>
      )}
    </PortalAuthLayout>
  );
}
