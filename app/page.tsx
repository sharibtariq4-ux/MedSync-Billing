import Link from "next/link";
import { ArrowRight, Check, Compass, Eye, HeartPulse, Layers } from "lucide-react";
import MedBotOrb from "./components/MedBotOrb";
import MedSyncMark from "./components/MedSyncMark";
import ThemeSync from "./components/ThemeSync";
import ContactForm from "./components/landing/ContactForm";
import BrandLockup from "./components/landing/BrandLockup";
import LandingNav from "./components/landing/LandingNav";
import SocialIcon from "./components/landing/SocialIcon";
import {
  AI_GROUP,
  CONTACT_CHANNELS,
  FEATURE_GROUPS,
  ROLES,
  SECTION_LINKS,
  STATUS_LABELS,
  TEAM,
  VALUES,
  type FeatureGroup,
  type FeatureStatus,
} from "./components/landing/content";

const STATUS_STYLES: Record<FeatureStatus, { dot: string; text: string }> = {
  available: { dot: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-300" },
  preview: { dot: "bg-amber-500", text: "text-amber-700 dark:text-amber-300" },
  planned: { dot: "bg-slate-400", text: "text-ink-muted" },
};

const STATUS_NOTES: Record<FeatureStatus, string> = {
  available: "Live in the app and backed by the MedSync API.",
  preview: "Screens you can try today, using sample data kept in your browser.",
  planned: "On the roadmap. Some depend on payer, clearinghouse, messaging or AI integrations.",
};

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("");
}

function SectionHeading({ eyebrow, title, intro }: { eyebrow: string; title: string; intro: string }) {
  return (
    <div className="medsync-reveal mx-auto max-w-2xl text-center">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-blue">{eyebrow}</p>
      <h2 className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-4xl">{title}</h2>
      <p className="mt-4 leading-7 text-ink-muted">{intro}</p>
    </div>
  );
}

function StatusPill({ status }: { status: FeatureStatus }) {
  const style = STATUS_STYLES[status];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold ${style.text}`}>
      <span aria-hidden="true" className={`size-1.5 rounded-full ${style.dot}`} />
      {STATUS_LABELS[status]}
    </span>
  );
}

function FeatureCard({ group }: { group: FeatureGroup }) {
  const Icon = group.icon;
  return (
    <article className="medsync-reveal medsync-premium-card medsync-lift group flex flex-col p-6 sm:p-7">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-linear-to-br from-brand-blue/12 to-teal/15 text-brand-blue transition-transform duration-300 group-hover:scale-110 group-hover:text-teal">
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <h3 className="mt-5 text-lg font-bold text-ink">{group.title}</h3>
      <p className="mt-2 text-sm leading-6 text-ink-muted">{group.summary}</p>
      <ul className="mt-5 space-y-2.5 border-t border-line pt-5">
        {group.items.map((item) => (
          <li key={item.label} className="flex items-start justify-between gap-3 text-sm">
            <span className="text-ink">{item.label}</span>
            <StatusPill status={item.status} />
          </li>
        ))}
      </ul>
    </article>
  );
}

function ProductPreview() {
  const bars = [38, 55, 43, 70, 60, 84, 66, 94, 76, 100, 80, 91];
  return (
    <div className="relative mx-auto w-full max-w-xl" aria-label="Illustrative preview of the MedSync workspace" role="img">
      <div aria-hidden="true" className="medsync-glow absolute -inset-10 rounded-full bg-linear-to-br from-brand-blue/30 via-cyan-400/10 to-teal/30 blur-3xl" />
      <div aria-hidden="true" className="medsync-drift relative overflow-hidden rounded-2xl border border-white/10 bg-white text-slate-800 shadow-2xl shadow-navy-deep/60">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <MedSyncMark compact />
            <div>
              <p className="text-sm font-bold text-slate-800">MedSync</p>
              <p className="text-xs text-slate-400">Billing workspace</p>
            </div>
          </div>
          <span className="rounded-full bg-amber-50 px-3 py-1 text-[11px] font-semibold text-amber-700">Illustrative</span>
        </div>
        <div className="grid grid-cols-[96px_1fr] sm:grid-cols-[124px_1fr]">
          <div className="border-r border-slate-100 bg-navy p-3">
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
            <p className="text-[11px] text-slate-400">Revenue overview</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {[
                ["Claims", "248"],
                ["In review", "32"],
                ["Paid", "216"],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl border border-slate-100 p-2.5">
                  <p className="truncate text-[10px] text-slate-500">{label}</p>
                  <p className="mt-1 text-lg font-bold text-slate-900 sm:text-xl">{value}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 rounded-xl border border-slate-100 p-3">
              <p className="text-xs font-semibold text-slate-700">Billing activity</p>
              <div className="mt-3 flex h-24 items-end gap-1.5">
                {bars.map((height, index) => (
                  <div key={index} className="flex-1 rounded-t bg-linear-to-t from-brand-blue to-teal" style={{ height: `${height}%` }} />
                ))}
              </div>
            </div>
            <div className="mt-3 flex items-center gap-3 rounded-xl bg-slate-50 p-3">
              <MedBotOrb size={34} />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-800">MedBot</p>
                <p className="truncate text-[11px] text-slate-500">Ask about claims, schedules or balances.</p>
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
    <div className="min-h-screen bg-canvas text-ink">
      <ThemeSync />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>
      <LandingNav />

      <main id="main">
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
                <a
                  href="#features"
                  className="inline-flex items-center rounded-xl border border-white/15 bg-white/5 px-6 py-3.5 font-semibold text-white transition hover:border-white/30 hover:bg-white/10"
                >
                  See the features
                </a>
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
            <Link href="/portals" className="medsync-primary-action inline-flex items-center gap-2.5 rounded-xl px-6 py-3.5 font-semibold">
              Explore App <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </section>
      </main>

      <footer className="bg-navy-deep text-slate-300">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr] lg:px-8">
          <div>
            <Link href="/" aria-label="MedSync Billing home" className="inline-block rounded-lg">
              <BrandLockup />
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-6 text-slate-400">
              Healthcare management and intelligent medical billing in one connected platform.
            </p>
          </div>
          <nav aria-label="Footer: platform">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">Platform</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li><Link href="/portals" className="transition hover:text-teal">Explore App</Link></li>
              <li><Link href="/login" className="transition hover:text-teal">Sign in</Link></li>
              <li><a href="#features" className="transition hover:text-teal">Features</a></li>
            </ul>
          </nav>
          <nav aria-label="Footer: company">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">Company</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              {SECTION_LINKS.filter((link) => link.href !== "#features").map((link) => (
                <li key={link.href}><a href={link.href} className="transition hover:text-teal">{link.label}</a></li>
              ))}
            </ul>
          </nav>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">Follow us</p>
            <ul className="mt-4 flex gap-2">
              {CONTACT_CHANNELS.filter((item) => item.href).map((item) => (
                <li key={item.channel}>
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${item.label} (opens in a new tab)`}
                    className="flex size-10 items-center justify-center rounded-xl border border-white/10 transition hover:-translate-y-0.5 hover:border-teal/50 hover:text-teal"
                  >
                    <SocialIcon channel={item.channel} className="size-[18px]" />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10">
          <p className="mx-auto max-w-7xl px-5 py-6 text-xs text-slate-500 lg:px-8">
            © 2026 MedSync Billing. Built with purpose. Made by M.Shary
          </p>
        </div>
      </footer>
    </div>
  );
}
