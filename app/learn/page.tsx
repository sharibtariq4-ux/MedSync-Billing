import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import MarketingShell from "../components/landing/MarketingShell";
import { CtaBand, FaqList, PageHero, SectionHeading } from "../components/landing/blocks";
import { GENERAL_FAQS, GUIDES, PRICING_FAQS } from "../components/landing/site";

export const metadata: Metadata = {
  title: "Learn",
  description: "Getting-started guides for every MedSync Billing role, and answers to common questions.",
};

export default function LearnPage() {
  return (
    <MarketingShell>
      <PageHero
        eyebrow="Learn"
        title="Guides and answers"
        highlight="for every role."
        intro="Everything you need to get your team started on MedSync Billing, from the first sign-in to your first paid claim."
      />

      <nav aria-label="On this page" className="border-b border-line bg-surface">
        <ul className="mx-auto flex max-w-7xl gap-2 overflow-x-auto px-5 py-4 lg:px-8">
          {GUIDES.map((guide) => (
            <li key={guide.role} className="shrink-0">
              <a
                href={`#guide-${guide.role.toLowerCase().replace(/\s+/g, "-")}`}
                className="block rounded-full border border-line px-3.5 py-1.5 text-xs font-semibold text-ink-muted transition hover:border-brand-blue/40 hover:text-ink"
              >
                {guide.role}
              </a>
            </li>
          ))}
          <li className="shrink-0">
            <a href="#faq" className="block rounded-full border border-line px-3.5 py-1.5 text-xs font-semibold text-ink-muted transition hover:border-brand-blue/40 hover:text-ink">
              FAQ
            </a>
          </li>
        </ul>
      </nav>

      <section id="guides" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-20 lg:px-8 lg:py-24">
        <SectionHeading eyebrow="Getting started" title="Step-by-step guides" intro="Pick your role to see the first things to do in your workspace." />
        <ol className="mt-12 grid gap-5 lg:grid-cols-2">
          {GUIDES.map(({ role, icon: Icon, steps, portal }) => (
            <li
              key={role}
              id={`guide-${role.toLowerCase().replace(/\s+/g, "-")}`}
              className="medsync-reveal medsync-premium-card scroll-mt-24 flex flex-col p-6 sm:p-7"
            >
              <div className="flex items-center gap-3">
                <span className="flex size-11 items-center justify-center rounded-xl bg-linear-to-br from-brand-blue/12 to-teal/15 text-brand-blue">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="text-lg font-bold text-ink">{role}</h3>
              </div>
              <ol className="mt-5 flex-1 space-y-3">
                {steps.map((step, index) => (
                  <li key={step} className="flex gap-3 text-sm leading-6 text-ink">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-bold text-white">{index + 1}</span>
                    {step}
                  </li>
                ))}
              </ol>
              <Link href={portal} className="group mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-blue">
                Open the {role.toLowerCase()} portal <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section id="faq" className="scroll-mt-24 border-t border-line bg-surface">
        <div className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-24">
          <SectionHeading eyebrow="FAQ" title="Frequently asked questions" />
          <h3 className="mx-auto mt-10 max-w-3xl text-sm font-bold uppercase tracking-[0.14em] text-ink-muted">About the platform</h3>
          <FaqList faqs={GENERAL_FAQS} />
          <h3 className="mx-auto mt-12 max-w-3xl text-sm font-bold uppercase tracking-[0.14em] text-ink-muted">Plans and billing</h3>
          <FaqList faqs={PRICING_FAQS} />
          <p className="mt-10 text-center text-sm text-ink-muted">
            Still have questions?{" "}
            <Link href="/contact" className="font-semibold text-brand-blue hover:underline">Contact us</Link>
          </p>
        </div>
      </section>

      <div className="pt-20 lg:pt-28">
        <CtaBand />
      </div>
    </MarketingShell>
  );
}
