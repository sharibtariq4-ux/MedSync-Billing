// Website › shared component (public website)
// What it does: Building blocks of the public pages: hero, section headings, feature cards and links.
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import { STATUS_LABELS, type FeatureGroup, type FeatureStatus } from "./content";
import type { Faq } from "./site";

/* Shared, server-rendered building blocks for the public marketing pages. */

const STATUS_STYLES: Record<FeatureStatus, { dot: string; text: string }> = {
  available: { dot: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-300" },
  preview: { dot: "bg-amber-500", text: "text-amber-700 dark:text-amber-300" },
  planned: { dot: "bg-slate-400", text: "text-ink-muted" },
};

export const STATUS_NOTES: Record<FeatureStatus, string> = {
  available: "Live in the app and backed by the MedSync API.",
  preview: "Screens you can try today, using sample data kept in your browser.",
  planned: "On the roadmap. Some depend on payer, clearinghouse, messaging or AI integrations.",
};

export function StatusPill({ status }: { status: FeatureStatus }) {
  const style = STATUS_STYLES[status];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold ${style.text}`}>
      <span aria-hidden="true" className={`size-1.5 rounded-full ${style.dot}`} />
      {STATUS_LABELS[status]}
    </span>
  );
}

export function FeatureCard({ group }: { group: FeatureGroup }) {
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

export function SectionHeading({
  eyebrow,
  title,
  intro,
  align = "center",
}: {
  eyebrow: string;
  title: string;
  intro?: string;
  align?: "center" | "left";
}) {
  return (
    <div className={`medsync-reveal max-w-2xl ${align === "center" ? "mx-auto text-center" : ""}`}>
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-blue">{eyebrow}</p>
      <h2 className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-4xl">{title}</h2>
      {intro && <p className="mt-4 leading-7 text-ink-muted">{intro}</p>}
    </div>
  );
}

/** Dark hero band used at the top of every secondary page. */
export function PageHero({
  eyebrow,
  title,
  highlight,
  intro,
  children,
}: {
  eyebrow: string;
  title: string;
  highlight?: string;
  intro: string;
  children?: ReactNode;
}) {
  return (
    <section className="medsync-atmosphere bg-navy-deep text-white">
      <div className="medsync-enter mx-auto max-w-4xl px-5 pb-20 pt-14 text-center sm:pt-20 lg:px-8 lg:pb-24">
        <span className="inline-flex items-center gap-2 rounded-full border border-teal/25 bg-teal/10 px-4 py-2 text-sm text-teal-100">
          <span className="size-2 rounded-full bg-teal" />
          {eyebrow}
        </span>
        <h1 className="mt-7 text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl">
          {title}
          {highlight && (
            <>
              {" "}
              <span className="bg-linear-to-r from-brand-blue via-cyan-300 to-teal bg-clip-text text-transparent">{highlight}</span>
            </>
          )}
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-base leading-8 text-slate-300 sm:text-lg">{intro}</p>
        {children && <div className="mt-9 flex flex-wrap justify-center gap-3">{children}</div>}
      </div>
    </section>
  );
}

export function PrimaryLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="medsync-primary-action inline-flex items-center gap-2.5 rounded-xl px-6 py-3.5 font-semibold">
      {children} <ArrowRight className="size-4" aria-hidden="true" />
    </Link>
  );
}

/** Secondary button for dark backgrounds. */
export function GhostLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center rounded-xl border border-white/15 bg-white/5 px-6 py-3.5 font-semibold text-white transition hover:border-white/30 hover:bg-white/10"
    >
      {children}
    </Link>
  );
}

/** Accessible accordion built on <details>, so it works without JavaScript. */
export function FaqList({ faqs }: { faqs: Faq[] }) {
  return (
    <div className="medsync-reveal mx-auto mt-10 max-w-3xl divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
      {faqs.map((faq) => (
        <details key={faq.q} className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-semibold text-ink transition hover:bg-surface-muted sm:px-6 [&::-webkit-details-marker]:hidden">
            {faq.q}
            <ChevronDown className="size-5 shrink-0 text-ink-muted transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <p className="px-5 pb-5 leading-7 text-ink-muted sm:px-6">{faq.a}</p>
        </details>
      ))}
    </div>
  );
}

export function FaqSection({ id = "faq", title = "Frequently asked questions", faqs }: { id?: string; title?: string; faqs: Faq[] }) {
  return (
    <section id={id} className="mx-auto max-w-7xl scroll-mt-24 px-5 py-20 lg:px-8 lg:py-24">
      <SectionHeading eyebrow="FAQ" title={title} />
      <FaqList faqs={faqs} />
    </section>
  );
}

/** Closing call-to-action band shared by the marketing pages. */
export function CtaBand({
  title = "Run your practice on MedSync.",
  text = "See how scheduling, care, coding and billing fit together in one secure workspace.",
}: {
  title?: string;
  text?: string;
}) {
  return (
    <section className="px-5 pb-20 lg:px-8 lg:pb-28">
      <div className="medsync-reveal medsync-atmosphere mx-auto flex max-w-5xl flex-col items-center gap-6 rounded-[28px] bg-navy px-6 py-14 text-center text-white sm:px-12">
        <h2 className="max-w-2xl text-3xl font-bold tracking-tight">{title}</h2>
        <p className="max-w-xl leading-7 text-slate-300">{text}</p>
        <div className="flex flex-wrap justify-center gap-3">
          <PrimaryLink href="/demo">Book a demo</PrimaryLink>
          <GhostLink href="/portals">Explore App</GhostLink>
        </div>
      </div>
    </section>
  );
}
