import type { Metadata } from "next";
import { Check, Compass, Eye, HeartPulse, Layers } from "lucide-react";
import MarketingShell from "../components/landing/MarketingShell";
import { CtaBand, PageHero, PrimaryLink, GhostLink, SectionHeading } from "../components/landing/blocks";
import { ROLES, TEAM, VALUES } from "../components/landing/content";

export const metadata: Metadata = {
  title: "About us",
  description: "Why we built MedSync Billing: our purpose, vision, values and the team behind the platform.",
};

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("");
}

export default function AboutPage() {
  return (
    <MarketingShell>
      <PageHero
        eyebrow="About MedSync Billing"
        title="Simpler healthcare administration."
        highlight="A clearer revenue cycle."
        intro="MedSync Billing connects patients, doctors, receptionists, billing specialists and administrators through one integrated platform, so care and getting paid for it stop pulling in different directions."
      >
        <PrimaryLink href="/demo">Book a demo</PrimaryLink>
        <GhostLink href="/contact">Contact us</GhostLink>
      </PageHero>

      {/* Story */}
      <section className="mx-auto grid max-w-7xl gap-12 px-5 py-20 lg:grid-cols-2 lg:items-center lg:px-8 lg:py-28">
        <div className="medsync-reveal">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-blue">Our story</p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-4xl">Why we built MedSync</h2>
          <div className="mt-5 space-y-4 leading-8 text-ink-muted">
            <p>
              In most practices, the front desk, the clinic and the billing office each keep their own version of the truth.
              Details are re-typed, codes are missed, claims come back denied, and nobody can see where the money is.
            </p>
            <p>
              We built MedSync Billing so that every step, from the first appointment to the final payment, happens on one
              accurate, shared record, with checks along the way and AI assistance that supports people rather than replacing
              their judgement.
            </p>
          </div>
        </div>
        <ul className="medsync-reveal grid gap-3 sm:grid-cols-2">
          {ROLES.map((role) => (
            <li key={role} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 font-semibold text-ink">
              <span className="flex size-8 items-center justify-center rounded-lg bg-teal/15 text-teal">
                <Check className="size-4" aria-hidden="true" />
              </span>
              {role}
            </li>
          ))}
          <li className="flex items-center rounded-2xl bg-navy p-4 text-sm leading-6 text-slate-300 sm:col-span-2">
            One platform, five workspaces, each showing people exactly what their role needs.
          </li>
        </ul>
      </section>

      {/* Mission / vision / services */}
      <section className="border-y border-line bg-surface">
        <div className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-28">
          <SectionHeading eyebrow="What drives us" title="Purpose, vision and services" />
          <dl className="mt-12 grid gap-5 md:grid-cols-3">
            {[
              { icon: Compass, title: "Purpose", text: "Remove the friction between care delivery and getting paid for it." },
              { icon: Eye, title: "Vision", text: "Practices where clinical, front-desk and billing work flow through one accurate, transparent system." },
              { icon: Layers, title: "Services", text: "Patient, doctor, reception and admin management, medical billing and coding, and AI assistance." },
            ].map(({ icon: Icon, title, text }) => (
              <div key={title} className="medsync-reveal medsync-premium-card p-7">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-linear-to-br from-brand-blue/12 to-teal/15 text-brand-blue">
                  <Icon className="size-6" aria-hidden="true" />
                </span>
                <dt className="mt-5 text-lg font-bold text-ink">{title}</dt>
                <dd className="mt-2 leading-7 text-ink-muted">{text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Values */}
      <section className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-28">
        <div className="medsync-reveal medsync-atmosphere grid gap-10 rounded-[28px] bg-navy-deep p-7 text-white sm:p-10 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <HeartPulse className="size-8 text-teal" aria-hidden="true" />
            <h2 className="mt-5 text-3xl font-bold">What we stand for</h2>
            <p className="mt-3 leading-7 text-slate-300">The principles behind every feature we ship.</p>
          </div>
          <ul className="grid gap-5 sm:grid-cols-2">
            {VALUES.map((value) => (
              <li key={value.title} className="rounded-2xl border border-white/10 bg-white/5 p-5">
                <p className="font-semibold">{value.title}</p>
                <p className="mt-1.5 text-sm leading-6 text-slate-400">{value.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Team */}
      <section id="team" className="scroll-mt-24 border-t border-line bg-surface">
        <div className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-28">
          <SectionHeading eyebrow="Leadership" title="The team behind MedSync Billing" intro="The people building a more connected way to run healthcare operations." />
          <ul className="mx-auto mt-12 grid max-w-4xl gap-5 sm:grid-cols-3">
            {TEAM.map((member) => (
              <li key={member.name} className="medsync-reveal medsync-premium-card medsync-lift group p-7 text-center">
                <span
                  aria-hidden="true"
                  className="mx-auto flex size-20 items-center justify-center rounded-full bg-linear-to-br from-teal to-brand-blue text-2xl font-bold text-white shadow-lg shadow-brand-blue/25 ring-4 ring-surface transition-transform duration-300 group-hover:scale-105"
                >
                  {initials(member.name)}
                </span>
                <p className="mt-5 text-lg font-bold text-ink">{member.name}</p>
                <p className="mt-1 text-sm font-medium text-brand-blue">{member.title}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <div className="pt-20 lg:pt-28">
        <CtaBand />
      </div>
    </MarketingShell>
  );
}
