import type { Metadata } from "next";
import Link from "next/link";
import { MailCheck } from "lucide-react";
import PatientRegisterForm from "../../../components/auth/PatientRegisterForm";
import { portalLoginPath } from "../../../lib/portals";
import { PortalAuthLayout, PortalMark, portalStaticParams, resolvePortal } from "../portal-page";

type Props = { params: Promise<{ role: string }> };

export const generateStaticParams = portalStaticParams;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const portal = await resolvePortal(params);
  return { title: portal.signUp === "self" ? `${portal.name} Sign Up` : `${portal.name} Access` };
}

export default async function PortalRegisterPage({ params }: Props) {
  const portal = await resolvePortal(params);

  if (portal.signUp === "self") {
    return (
      <PortalAuthLayout portal={portal} active="register">
        <PortalMark portal={portal} />
        <h2 className="mt-5 text-3xl font-bold tracking-tight text-ink">Create your patient account</h2>
        <p className="mt-2 text-sm leading-6 text-ink-muted">
          Use the practice code your clinic gave you. Are you on the care team? Use your staff portal instead.
        </p>
        <PatientRegisterForm />
      </PortalAuthLayout>
    );
  }

  // Staff accounts are never self-created: an administrator invites each person,
  // and the server assigns the role from the invitation.
  return (
    <PortalAuthLayout portal={portal} active="register">
      <PortalMark portal={portal} />
      <h2 className="mt-5 text-3xl font-bold tracking-tight text-ink">Getting {portal.name.toLowerCase()} access</h2>
      <p className="mt-2 text-sm leading-6 text-ink-muted">
        To protect patient and financial data, {portal.name.toLowerCase()} accounts are created by your
        organization&apos;s administrator, never by open sign-up.
      </p>

      <ol className="mt-7 space-y-4">
        {[
          { title: "Ask your administrator", text: `Request a ${portal.name.toLowerCase()} account for your work email address.` },
          { title: "Open your invitation link", text: "The link is personal, single-use and valid for 7 days." },
          { title: "Set your password and sign in", text: "Your workspace and permissions are ready as soon as you join." },
        ].map((step, index) => (
          <li key={step.title} className="flex gap-4 rounded-2xl border border-line bg-surface-muted p-4">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-blue/10 text-xs font-bold text-brand-blue">
              {index + 1}
            </span>
            <div>
              <p className="text-sm font-semibold text-ink">{step.title}</p>
              <p className="mt-0.5 text-sm leading-6 text-ink-muted">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-7 flex items-start gap-3 rounded-2xl border border-brand-blue/20 bg-brand-blue/5 p-4 text-sm leading-6 text-ink-muted">
        <MailCheck className="mt-0.5 size-5 shrink-0 text-brand-blue" aria-hidden="true" />
        <p>Already have an invitation link? Open it directly; it takes you straight to account setup.</p>
      </div>

      {portal.slug === "admin" && (
        <p className="mt-5 text-sm leading-6 text-ink-muted">
          Setting up MedSync Billing for the first time? The first administrator is created once, during{" "}
          <Link href="/setup" className="font-semibold text-brand-blue hover:text-teal">organization setup</Link>.
        </p>
      )}

      <Link
        href={portalLoginPath(portal.slug)}
        replace
        className="medsync-primary-action mt-8 flex h-12 items-center justify-center rounded-xl text-sm font-semibold"
      >
        I already have an account, log in
      </Link>
    </PortalAuthLayout>
  );
}
