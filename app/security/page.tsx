import type { Metadata } from "next";
import { Building2, Fingerprint, KeyRound, LockKeyhole, ScrollText, ShieldCheck, Sparkles, UserCheck } from "lucide-react";
import MarketingShell from "../components/landing/MarketingShell";
import { CtaBand, PageHero, SectionHeading } from "../components/landing/blocks";

export const metadata: Metadata = {
  title: "Security & trust",
  description: "How MedSync Billing protects accounts and data: sessions, access control, tenant isolation and audit logging.",
};

const PRACTICES = [
  { icon: KeyRound, title: "Protected sessions", text: "Short-lived access tokens in HttpOnly, SameSite cookies that page scripts can't read, with refresh tokens that rotate on every use." },
  { icon: Fingerprint, title: "Theft detection", text: "A refresh token that is replayed after it has been rotated is treated as stolen, and that session is revoked immediately." },
  { icon: LockKeyhole, title: "Sign-in protection", text: "Accounts lock for 15 minutes after five failed sign-ins, and sign-in endpoints are rate-limited." },
  { icon: UserCheck, title: "Verified accounts", text: "New accounts confirm their email address with a one-time code, and staff sign-ups wait for an administrator's approval." },
  { icon: ShieldCheck, title: "Role-based access", text: "Every role maps to specific permissions, and every request is checked on the server. Administrators don't get clinical records by default." },
  { icon: Building2, title: "Organization isolation", text: "All data is scoped to your organization, and related records are tied together so they can't cross between organizations." },
  { icon: ScrollText, title: "Audit trail", text: "Sign-ins, sign-outs, failed attempts, lockouts, registrations and invitations are written to an audit log administrators can review." },
  { icon: Sparkles, title: "Responsible AI", text: "MedBot only works with records the signed-in user is already allowed to see, and supports people's decisions rather than making them." },
];

export default function SecurityPage() {
  return (
    <MarketingShell>
      <PageHero
        eyebrow="Security & trust"
        title="Your data,"
        highlight="protected at every step."
        intro="Healthcare data deserves care. Here's how MedSync Billing protects accounts, sessions and records."
      />

      <section className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-24">
        <SectionHeading eyebrow="How we protect you" title="Security built into the platform" />
        <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PRACTICES.map(({ icon: Icon, title, text }) => (
            <li key={title} className="medsync-reveal medsync-premium-card p-6">
              <span className="flex size-11 items-center justify-center rounded-xl bg-teal/15 text-teal">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <h3 className="mt-4 font-bold text-ink">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-ink-muted">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="px-5 pb-20 lg:px-8 lg:pb-24">
        <div className="medsync-reveal mx-auto max-w-4xl rounded-[28px] border border-line bg-surface p-7 sm:p-9">
          <h2 className="text-xl font-bold text-ink">Compliance and real patient data</h2>
          <p className="mt-3 leading-7 text-ink-muted">
            Handling real patient information requires the right hosting, operational controls and agreements, including
            business associate agreements with hosting and AI providers. Talk to us before going live with real patient
            data, and we&apos;ll walk you through what your deployment needs.
          </p>
        </div>
      </section>

      <CtaBand title="Questions about security?" text="Our team is happy to walk you through how MedSync protects your practice." />
    </MarketingShell>
  );
}
