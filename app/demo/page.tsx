import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check, Compass, LayoutGrid, Tags } from "lucide-react";
import MarketingShell from "../components/landing/MarketingShell";
import DemoRequestForm from "../components/landing/DemoRequestForm";
import { FaqSection, SectionHeading } from "../components/landing/blocks";
import { DEMO_FAQS, WHY_MEDSYNC } from "../components/landing/site";

export const metadata: Metadata = {
  title: "Book a demo",
  description: "Book a free, guided demo of MedSync Billing, shaped around how your practice works.",
};

export default function DemoPage() {
  return (
    <MarketingShell>
      <section className="medsync-atmosphere bg-navy-deep text-white">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 pb-20 pt-14 sm:pt-20 lg:grid-cols-[0.9fr_1.1fr] lg:items-start lg:px-8 lg:pb-28">
          <div className="medsync-enter">
            <span className="inline-flex items-center gap-2 rounded-full border border-teal/25 bg-teal/10 px-4 py-2 text-sm text-teal-100">
              <span className="size-2 rounded-full bg-teal" />
              Free · about 30 minutes
            </span>
            <h1 className="mt-7 text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl">
              See MedSync{" "}
              <span className="bg-linear-to-r from-brand-blue via-cyan-300 to-teal bg-clip-text text-transparent">in action.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-8 text-slate-300 sm:text-lg">
              Tell us a little about your practice and we&apos;ll arrange a guided tour, focused on the parts that matter to you.
            </p>
            <ul className="mt-8 space-y-3">
              {[
                "A walkthrough of every role, from front desk to billing",
                "Your questions answered about setup, data and pricing",
                "A clear plan for getting your team started",
              ].map((item) => (
                <li key={item} className="flex gap-3 text-slate-200">
                  <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-teal/15 text-teal">
                    <Check className="size-4" aria-hidden="true" />
                  </span>
                  {item}
                </li>
              ))}
            </ul>
            <p className="mt-8 text-sm text-slate-400">
              Prefer to look around first?{" "}
              <Link href="/portals" className="font-semibold text-teal-100 underline-offset-4 hover:underline">Explore the app</Link>
            </p>
          </div>
          <div id="schedule" className="medsync-enter medsync-enter-delay-2 scroll-mt-24 rounded-[28px] border border-white/10 bg-surface p-6 text-ink shadow-2xl shadow-navy-deep/50 sm:p-8">
            <h2 className="text-xl font-bold text-ink">Request your demo</h2>
            <p className="mb-6 mt-1.5 text-sm text-ink-muted">We&apos;ll reply by email to find a time that works.</p>
            <DemoRequestForm />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-28">
        <SectionHeading eyebrow="Why MedSync" title="What you'll see in your demo" />
        <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {WHY_MEDSYNC.map(({ title, text, icon: Icon }) => (
            <li key={title} className="medsync-reveal medsync-premium-card p-6">
              <Icon className="size-6 text-teal" aria-hidden="true" />
              <h3 className="mt-4 font-bold text-ink">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-ink-muted">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <FaqSection title="Demo questions" faqs={DEMO_FAQS} />

      <section className="mx-auto max-w-7xl px-5 pb-20 lg:px-8 lg:pb-28">
        <SectionHeading eyebrow="Other ways to start" title="We're here to help every step of the way" />
        <ul className="mt-12 grid gap-5 md:grid-cols-3">
          {[
            { icon: LayoutGrid, title: "Explore the app", text: "Open any portal and look around.", href: "/portals" },
            { icon: Tags, title: "Compare plans", text: "See what each plan includes and estimate your price.", href: "/pricing" },
            { icon: Compass, title: "Read the guides", text: "Step-by-step getting-started guides for every role.", href: "/learn#guides" },
          ].map(({ icon: Icon, title, text, href }) => (
            <li key={title}>
              <Link href={href} className="medsync-reveal medsync-premium-card medsync-lift group flex h-full flex-col p-6">
                <Icon className="size-6 text-teal" aria-hidden="true" />
                <h3 className="mt-4 font-bold text-ink">{title}</h3>
                <p className="mt-2 flex-1 text-sm leading-6 text-ink-muted">{text}</p>
                <ArrowRight className="mt-4 size-4 text-brand-blue transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </MarketingShell>
  );
}
