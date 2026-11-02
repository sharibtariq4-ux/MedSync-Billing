import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import LoginForm from "../../../components/auth/LoginForm";
import MedBotOrb from "../../../components/MedBotOrb";
import { demoAccountFor } from "../../../lib/demo-accounts";
import { portalRegisterPath } from "../../../lib/portals";
import { PortalAuthLayout, PortalFallback, portalStaticParams, resolvePortal } from "../portal-page";

type Props = { params: Promise<{ role: string }> };

export const generateStaticParams = portalStaticParams;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const portal = await resolvePortal(params);
  return { title: `${portal.name} Login` };
}

// The params read lives inside Suspense so the route's App Shell stays URL-independent.
export default function PortalLoginPage({ params }: Props) {
  return (
    <Suspense fallback={<PortalFallback />}>
      <PortalLogin params={params} />
    </Suspense>
  );
}

async function PortalLogin({ params }: Props) {
  const portal = await resolvePortal(params);

  return (
    <PortalAuthLayout portal={portal} active="login">
      <LoginForm
        portal={{ role: portal.role, slug: portal.slug }}
        mark={<MedBotOrb size={64} />}
        title={`${portal.name} login`}
        subtitle={`Sign in to your ${portal.name.toLowerCase()} workspace.`}
        demoAccount={demoAccountFor(portal.role)}
        footer={
          <p>
            {portal.signUp === "self" ? "New to the portal?" : "New to the team?"}{" "}
            <Link href={portalRegisterPath(portal.slug)} replace className="font-semibold text-brand-blue hover:text-teal">
              {portal.signUp === "self" ? "Create your account" : "Request access"}
            </Link>
          </p>
        }
      />
    </PortalAuthLayout>
  );
}
