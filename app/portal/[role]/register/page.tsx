import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ShieldCheck } from "lucide-react";
import PatientRegisterForm from "../../../components/auth/PatientRegisterForm";
import StaffRegisterForm from "../../../components/auth/StaffRegisterForm";
import { portalLoginPath } from "../../../lib/portals";
import MedBotOrb from "../../../components/MedBotOrb";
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

  if (portal.role === "PATIENT") {
    return (
      <PortalAuthLayout portal={portal} active="register">
        <MedBotOrb size={64} />
        <h2 className="mt-5 text-3xl font-bold tracking-tight text-ink">Create your patient account</h2>
        <p className="mt-2 text-sm leading-6 text-ink-muted">
          Book visits and see your record online. Already a patient at the clinic? Ask the front desk for a portal
          invitation so your existing records are linked.
        </p>
        <PatientRegisterForm />
        {loginLink}
      </PortalAuthLayout>
    );
  }

  return (
    <PortalAuthLayout portal={portal} active="register">
      <MedBotOrb size={64} />
      <h2 className="mt-5 text-3xl font-bold tracking-tight text-ink">Request {portal.name.toLowerCase()} access</h2>
      <p className="mt-2 text-sm leading-6 text-ink-muted">
        Create your account and verify your email. An administrator then reviews and approves your access.
      </p>
      <div className="mt-5 flex items-start gap-3 rounded-2xl border border-brand-blue/20 bg-brand-blue/5 p-4 text-sm leading-6 text-ink-muted">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-brand-blue" aria-hidden="true" />
        <p>
          To protect patient and financial data, you can&apos;t sign in until your administrator approves the request.
          Received an invitation link instead? Open it to join straight away.
        </p>
      </div>
      <StaffRegisterForm requestedRole={portal.role} portal={portal.slug} />
      {loginLink}
      {portal.slug === "admin" && (
        <p className="mt-3 text-center text-xs leading-5 text-ink-muted">
          Setting up MedSync Billing for a brand-new organization? Use the one-time{" "}
          <Link href="/setup" className="font-semibold text-brand-blue hover:text-teal">organization setup</Link>.
        </p>
      )}
    </PortalAuthLayout>
  );
}
