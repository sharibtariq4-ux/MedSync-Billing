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
        mark={<PortalMark portal={portal} />}
        title={`${portal.name} login`}
        subtitle={`Sign in to your ${portal.name.toLowerCase()} workspace.`}
        footer={
          portal.signUp === "self" ? (
            <p>
              New to the portal?{" "}
              <Link href={portalRegisterPath(portal.slug)} replace className="font-semibold text-brand-blue hover:text-teal">
                Create your account
              </Link>
            </p>
          ) : (
            <p>
              {portal.name} accounts are created by invitation from your organization&apos;s administrator.{" "}
              <Link href={portalRegisterPath(portal.slug)} replace className="font-semibold text-brand-blue hover:text-teal">
                How to get access
              </Link>
            </p>
          )
        }
      />
    </PortalAuthLayout>
  );
}
