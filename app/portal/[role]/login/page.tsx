import type { Metadata } from "next";
import Link from "next/link";
import LoginForm from "../../../components/auth/LoginForm";
import { portalRegisterPath } from "../../../lib/portals";
import { PortalAuthLayout, PortalMark, portalStaticParams, resolvePortal } from "../portal-page";

type Props = { params: Promise<{ role: string }> };

export const generateStaticParams = portalStaticParams;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const portal = await resolvePortal(params);
  return { title: `${portal.name} Login` };
}

export default async function PortalLoginPage({ params }: Props) {
  const portal = await resolvePortal(params);

  return (
    <PortalAuthLayout portal={portal} active="login">
      <LoginForm
        portal={{ role: portal.role, slug: portal.slug }}
        mark={<PortalMark portal={portal} />}
        title={`${portal.name} login`}
        subtitle={`Sign in to your ${portal.name.toLowerCase()} workspace.`}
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
