import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen, CalendarCheck, Check, Compass, Eye, HeartPulse, Layers, LifeBuoy, Mail } from "lucide-react";
import MedBotOrb from "./components/MedBotOrb";
import MedSyncMark from "./components/MedSyncMark";
import ContactForm from "./components/landing/ContactForm";
import MarketingShell from "./components/landing/MarketingShell";
import SocialIcon from "./components/landing/SocialIcon";
import {
  FaqList,
  FeatureCard,
  GhostLink,
  PrimaryLink,
  SectionHeading,
  STATUS_NOTES,
  StatusPill,
} from "./components/landing/blocks";
import {
  AI_GROUP,
  CONTACT_CHANNELS,
  INSTAGRAM_CONTACT,
  FEATURE_GROUPS,
  ROLES,
  STATUS_LABELS,
  TEAM,
  VALUES,
  type FeatureStatus,
} from "./components/landing/content";
import PackagePrice, { RateCredit } from "./components/landing/PackagePrice";
import { GENERAL_FAQS, GUIDES, PLANS, WHY_MEDSYNC } from "./components/landing/site";

const HOME_URL = "https://medsync-billing.vercel.app/";
const HOME_TITLE = "MedSync Billing | Medical Billing & Healthcare Management";
const HOME_DESCRIPTION =
  "Manage medical billing, claims, coding, appointments and patient workflows in one secure healthcare platform with AI-powered assistance for clinics and billing teams.";

/** Search and link-preview details for the homepage only; other pages keep the defaults in layout.tsx. */
export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  description: HOME_DESCRIPTION,
  alternates: { canonical: HOME_URL },
  openGraph: {
    type: "website",
    url: HOME_URL,
    siteName: "MedSync Billing",
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    locale: "en_US",
  },
  twitter: {
    card: "summary",
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
  },
};

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("");
}

function ProductPreview() {
  const bars = [38, 55, 43, 70, 60, 84, 66, 94, 76, 100, 80, 91];
  return (
    <div className="relative mx-auto w-full max-w-xl" aria-label="Illustrative preview of the MedSync workspace" role="img">
      <div aria-hidden="true" className="medsync-glow absolute -inset-10 rounded-full bg-linear-to-br from-brand-blue/30 via-cyan-400/10 to-teal/30 blur-3xl" />
      <div aria-hidden="true" className="medsync-drift relative overflow-hidden rounded-2xl border border-white/10 bg-surface text-ink shadow-2xl shadow-navy-deep/60">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div className="flex items-center gap-2.5">
            <MedSyncMark compact />
            <div>
              <p className="text-sm font-bold text-ink">MedSync</p>
              <p className="text-xs text-ink-muted">Billing workspace</p>
            </div>
          </div>
          <span className="rounded-full bg-amber-50 px-3 py-1 text-[11px] font-semibold text-amber-700">Illustrative</span>
        </div>
        <div className="grid grid-cols-[96px_1fr] sm:grid-cols-[124px_1fr]">
          <div className="border-r border-line bg-navy p-3">
            {["Overview", "Patients", "Schedule", "Claims", "Payments", "Reports"].map((item, index) => (
              <div
                key={item}
                className={`mb-1.5 rounded-lg px-2.5 py-2 text-[11px] ${index === 0 ? "bg-white/10 font-semibold text-white" : "text-slate-400"}`}
              >
                {item}
              </div>
            ))}
          </div>
          <div className="min-w-0 p-4 sm:p-5">
            <p className="text-[11px] text-ink-muted">Revenue overview</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {[
                ["Claims", "248"],
                ["In review", "32"],
                ["Paid", "216"],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl border border-line p-2.5">
                  <p className="truncate text-[10px] text-ink-muted">{label}</p>
                  <p className="mt-1 text-lg font-bold text-ink sm:text-xl">{value}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 rounded-xl border border-line p-3">
              <p className="text-xs font-semibold text-ink">Billing activity</p>
              <div className="mt-3 flex h-24 items-end gap-1.5">
                {bars.map((height, index) => (
                  <div key={index} className="flex-1 rounded-t bg-linear-to-t from-brand-blue to-teal" style={{ height: `${height}%` }} />
                ))}
              </div>
            </div>
            <div className="mt-3 flex items-center gap-3 rounded-xl bg-surface-muted p-3">
              <MedBotOrb size={34} />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink">MedBot</p>
                <p className="truncate text-[11px] text-ink-muted">Ask about claims, schedules or balances.</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <MarketingShell>
        {/* Hero */}
        <section className="medsync-atmosphere bg-navy-deep text-white">
          <div className="mx-auto grid max-w-7xl items-center gap-14 px-5 pb-20 pt-14 sm:pt-20 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12 lg:px-8 lg:pb-28">
            <div className="medsync-enter">
              <span className="inline-flex items-center gap-2 rounded-full border border-teal/25 bg-teal/10 px-4 py-2 text-sm text-teal-100">
                <span className="size-2 rounded-full bg-teal" />
                Healthcare management & intelligent medical billing
              </span>
              <h1 className="mt-7 text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl lg:text-6xl">
                One connected platform for{" "}
                <span className="bg-linear-to-r from-brand-blue via-cyan-300 to-teal bg-clip-text text-transparent">
                  care, coding and revenue.
                </span>
              </h1>
              <p className="mt-6 max-w-xl text-base leading-8 text-slate-300 sm:text-lg">
                MedSync Billing brings patients, doctors, receptionists, billing specialists and administrators
                into one secure workspace, from the first appointment to the final payment.
              </p>
              <div className="mt-9 flex flex-wrap gap-3">
                <Link
                  href="/portals"
                  className="medsync-primary-action inline-flex items-center gap-2.5 rounded-xl px-6 py-3.5 font-semibold"
                >
                  Explore App <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/demo"
                  className="inline-flex items-center rounded-xl border border-white/15 bg-white/5 px-6 py-3.5 font-semibold text-white transition hover:border-white/30 hover:bg-white/10"
                >
                  Book a demo
                </Link>
              </div>
              <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold">
                <a href="#features" className="group inline-flex items-center gap-1.5 text-teal-100 transition hover:text-white">
                  See the features <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </a>
                <Link href="/pricing" className="group inline-flex items-center gap-1.5 text-teal-100 transition hover:text-white">
                  Explore plans and pricing <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </Link>
              </div>
              <ul className="mt-10 flex flex-wrap gap-2" aria-label="Workspaces">
                {ROLES.map((role) => (
                  <li key={role} className="rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-slate-300">
                    {role}
                  </li>
                ))}
              </ul>
            </div>
            <div className="medsync-enter medsync-enter-delay-2 px-1 sm:px-4">
              <ProductPreview />
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-28">
          <SectionHeading
            eyebrow="Platform capabilities"
            title="Everything a modern practice runs on"
            intro="Billing, coding, scheduling and administration in one system. Each capability is labelled with where it stands today, so you always know what's ready to use."
          />

          <dl className="medsync-reveal mx-auto mt-10 grid max-w-4xl gap-3 sm:grid-cols-3">
            {(Object.keys(STATUS_NOTES) as FeatureStatus[]).map((status) => (
              <div key={status} className="rounded-2xl border border-line bg-surface px-4 py-3">
                <dt><StatusPill status={status} /></dt>
                <dd className="mt-1 text-xs leading-5 text-ink-muted">{STATUS_NOTES[status]}</dd>
              </div>
            ))}
          </dl>

          <div className="mt-12 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {FEATURE_GROUPS.map((group) => (
              <FeatureCard key={group.title} group={group} />
            ))}
          </div>

          <article className="medsync-reveal medsync-atmosphere mt-5 grid gap-8 overflow-hidden rounded-[28px] bg-navy p-7 text-white sm:p-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
            <div>
              <MedBotOrb size={64} />
              <h3 className="mt-6 text-2xl font-bold">{AI_GROUP.title}</h3>
              <p className="mt-3 max-w-md leading-7 text-slate-300">{AI_GROUP.summary}</p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {AI_GROUP.items.map((item) => (
                <li key={item.label} className="flex items-start justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm transition hover:border-teal/40 hover:bg-white/10">
                  <span>{item.label}</span>
                  <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold text-slate-400">
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-slate-400" />
                    {STATUS_LABELS[item.status]}
                  </span>
                </li>
              ))}
            </ul>
          </article>
        </section>

        {/* Why MedSync */}
        <section id="why" className="border-t border-line bg-surface">
          <div className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-28">
            <SectionHeading
              eyebrow="Why MedSync"
              title="Built to take work off your plate"
              intro="Spend less time on paperwork and chasing payments, and more time on patients."
            />
            <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {WHY_MEDSYNC.map(({ title, text, icon: Icon }) => (
                <li key={title} className="medsync-reveal medsync-premium-card medsync-lift group p-6">
                  <span className="flex size-12 items-center justify-center rounded-2xl bg-linear-to-br from-brand-blue/12 to-teal/15 text-brand-blue transition-colors group-hover:text-teal">
                    <Icon className="size-6" aria-hidden="true" />
                  </span>
                  <h3 className="mt-5 font-bold text-ink">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-ink-muted">{text}</p>
                </li>
              ))}
            </ul>

            {/* Built for every role */}
            <div className="medsync-reveal mt-16 rounded-[28px] border border-line bg-canvas p-6 sm:p-9">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-blue">Built for every role</p>
                  <h3 className="mt-2 text-2xl font-bold text-ink">A workspace for everyone in the practice</h3>
                </div>
                <Link href="/learn#guides" className="group inline-flex items-center gap-1.5 text-sm font-semibold text-brand-blue">
                  Read the getting-started guides <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </Link>
              </div>
              <ul className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {GUIDES.map(({ role, icon: Icon, steps, portal }) => (
                  <li key={role}>
                    <Link href={portal} className="group medsync-interactive flex h-full flex-col rounded-2xl border border-line bg-surface p-4 hover:border-brand-blue/30">
                      <Icon className="size-5 text-teal" aria-hidden="true" />
                      <span className="mt-3 font-semibold text-ink">{role}</span>
                      <span className="mt-1 text-xs leading-5 text-ink-muted">{steps[0]}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* About */}
        <section id="about" className="border-y border-line bg-surface">
          <div className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-28">
            <div className="grid gap-12 lg:grid-cols-[1.1fr_0.9fr] lg:items-start">
              <div className="medsync-reveal">
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-blue">About MedSync Billing</p>
                <h2 className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
                  Simpler healthcare administration. A clearer revenue cycle.
                </h2>
                <p className="mt-5 leading-8 text-ink-muted">
                  MedSync Billing is a complete healthcare management and intelligent medical billing platform. It
                  aims to simplify healthcare administration and revenue cycle operations by connecting patients,
                  doctors, receptionists, billing specialists and administrators through one integrated platform.
                </p>

                <dl className="mt-9 grid gap-4 sm:grid-cols-3">
                  {[
                    { icon: Compass, title: "Purpose", text: "Remove the friction between care delivery and getting paid for it." },
                    { icon: Eye, title: "Vision", text: "Practices where clinical, front-desk and billing work flow through one accurate, transparent system." },
                    { icon: Layers, title: "Services", text: "Patient, doctor, reception and admin management, medical billing and coding, and AI assistance." },
                  ].map(({ icon: Icon, title, text }) => (
                    <div key={title} className="rounded-2xl border border-line bg-canvas p-5">
                      <Icon className="size-5 text-teal" aria-hidden="true" />
                      <dt className="mt-3 font-semibold text-ink">{title}</dt>
                      <dd className="mt-1.5 text-sm leading-6 text-ink-muted">{text}</dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div className="medsync-reveal rounded-[28px] bg-navy-deep p-7 text-white sm:p-9">
                <HeartPulse className="size-7 text-teal" aria-hidden="true" />
                <h3 className="mt-5 text-xl font-bold">What we stand for</h3>
                <ul className="mt-6 space-y-5">
                  {VALUES.map((value) => (
                    <li key={value.title} className="flex gap-4">
                      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-teal/15 text-teal">
                        <Check className="size-4" aria-hidden="true" />
                      </span>
                      <div>
                        <p className="font-semibold">{value.title}</p>
                        <p className="mt-1 text-sm leading-6 text-slate-400">{value.text}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Team */}
            <div id="team" className="mt-24">
              <SectionHeading
                eyebrow="Leadership"
                title="The team behind MedSync Billing"
                intro="The people building a more connected way to run healthcare operations."
              />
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
          </div>
        </section>

        {/* Pricing preview */}
        <section id="pricing" className="mx-auto max-w-7xl px-5 pt-20 lg:px-8 lg:pt-28">
          <SectionHeading
            eyebrow="Pricing"
            title="Simple plans that grow with you"
            intro="One price for the whole account, paid monthly or yearly."
          />
          <ul className="mx-auto mt-12 grid max-w-7xl gap-5 md:grid-cols-2 xl:grid-cols-4">
            {PLANS.map((plan) => (
              <li
                key={plan.id}
                className={`medsync-reveal medsync-premium-card medsync-lift flex flex-col p-6 ${plan.highlight ? "ring-2 ring-brand-blue" : ""}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-bold text-ink">{plan.name}</h3>
                  {plan.highlight && (
                    <span className="rounded-full bg-brand-blue/10 px-2.5 py-1 text-[11px] font-semibold text-brand-blue">Most popular</span>
                  )}
                </div>
                <p className="mt-1 text-sm text-ink-muted">{plan.tagline}</p>
                <p className="mt-5 text-ink">
                  <PackagePrice plan={plan} period="monthly" />
                </p>
                <p className="mt-2 flex-1 text-xs text-ink-muted">{plan.limits}</p>
                {plan.type && (
                  <Link href={`/checkout?plan=${plan.id}&cycle=monthly`} className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink transition hover:border-brand-blue/40 hover:bg-surface-muted">
                    Buy <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                )}
              </li>
            ))}
          </ul>
          <RateCredit />
          <p className="mt-8 text-center">
            <Link href="/pricing" className="group inline-flex items-center gap-1.5 font-semibold text-brand-blue">
              Compare packages <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </Link>
          </p>
        </section>

        {/* Resources & support */}
        <section id="resources" className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-28">
          <SectionHeading eyebrow="Resources & support" title="Help whenever you need it" />
          <ul className="mt-12 grid gap-5 md:grid-cols-3">
            {[
              { icon: BookOpen, title: "Getting started guides", text: "Step-by-step guides for administrators, doctors, billing, reception and patients.", href: "/learn#guides", cta: "Read the guides" },
              { icon: CalendarCheck, title: "Book a demo", text: "A guided tour of MedSync with sample data, shaped around how your practice works.", href: "/demo", cta: "Book a demo" },
              { icon: Mail, title: "Talk to our team", text: "Questions about setup, pricing or partnerships? Send us a message.", href: "/contact", cta: "Contact us" },
            ].map(({ icon: Icon, title, text, href, cta }) => (
              <li key={title}>
                <Link href={href} className="medsync-reveal medsync-premium-card medsync-lift group flex h-full flex-col p-6">
                  <Icon className="size-6 text-teal" aria-hidden="true" />
                  <h3 className="mt-4 font-bold text-ink">{title}</h3>
                  <p className="mt-2 flex-1 text-sm leading-6 text-ink-muted">{text}</p>
                  <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-blue">
                    {cta} <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          <div id="faq" className="mt-24 scroll-mt-24">
            <SectionHeading eyebrow="FAQ" title="Frequently asked questions" />
            <FaqList faqs={GENERAL_FAQS} />
            <p className="mt-6 flex items-center justify-center gap-2 text-sm text-ink-muted">
              <LifeBuoy className="size-4 text-teal" aria-hidden="true" />
              More answers in{" "}
              <Link href="/learn#faq" className="font-semibold text-brand-blue hover:underline">Learn</Link>
            </p>
          </div>
        </section>

        {/* Contact */}
        <section id="contact" className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-28">
          <div className="grid gap-10 lg:grid-cols-[0.85fr_1.15fr]">
            <div className="medsync-reveal">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-blue">Contact us</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-4xl">Let&apos;s talk</h2>
              <p className="mt-4 leading-7 text-ink-muted">
                Questions about MedSync Billing, a demo, or working together? Send a message or reach us directly.
              </p>
              <ul className="mt-8 space-y-3">
                {CONTACT_CHANNELS.map((item) => {
                  const body = (
                    <>
                      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-brand-blue/12 to-teal/15 text-brand-blue transition-colors group-hover:text-teal">
                        <SocialIcon channel={item.channel} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold uppercase tracking-wide text-ink-muted">{item.label}</span>
                        <span className="block truncate font-semibold text-ink">{item.handle}</span>
                      </span>
                      {item.href && <ArrowRight className="size-4 text-ink-muted transition-transform group-hover:translate-x-1 group-hover:text-brand-blue" aria-hidden="true" />}
                    </>
                  );
                  return (
                    <li key={item.channel}>
                      {item.href ? (
                        <a
                          href={item.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`${item.label}: ${item.handle} (opens in a new tab)`}
                          className="group medsync-interactive flex items-center gap-4 rounded-2xl border border-line bg-surface p-4 hover:border-brand-blue/30"
                        >
                          {body}
                        </a>
                      ) : (
                        <div className="group flex items-center gap-4 rounded-2xl border border-line bg-surface p-4">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
              <a
                href={INSTAGRAM_CONTACT.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Connect on Instagram: ${INSTAGRAM_CONTACT.handle} (opens in a new tab)`}
                data-instagram-contact
                className="medsync-primary-action mt-6 inline-flex items-center gap-2.5 rounded-xl px-6 py-3.5 font-semibold"
              >
                <SocialIcon channel="instagram" className="size-4.5" />
                Connect on Instagram
                <ArrowRight className="size-4" aria-hidden="true" />
              </a>
            </div>

            <div className="medsync-reveal medsync-premium-card p-6 sm:p-9">
              <h3 className="text-xl font-bold text-ink">Send us a message</h3>
              <p className="mt-1.5 mb-7 text-sm text-ink-muted">All fields are required.</p>
              <ContactForm />
            </div>
          </div>
        </section>

        {/* Closing call to action */}
        <section className="px-5 pb-20 lg:px-8 lg:pb-28">
          <div className="medsync-reveal medsync-atmosphere mx-auto flex max-w-5xl flex-col items-center gap-6 rounded-[28px] bg-navy px-6 py-14 text-center text-white sm:px-12">
            <h2 className="max-w-2xl text-3xl font-bold tracking-tight">Choose your workspace and step inside.</h2>
            <p className="max-w-xl leading-7 text-slate-300">
              Separate, secure portals for administrators, doctors, billing specialists, receptionists and patients.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <PrimaryLink href="/portals">Explore App</PrimaryLink>
              <GhostLink href="/demo">Book a demo</GhostLink>
            </div>
          </div>
        </section>
    </MarketingShell>
  );
}
