import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen, CalendarCheck, KeyRound, ShieldCheck } from "lucide-react";
import ContactForm from "../components/landing/ContactForm";
import MarketingShell from "../components/landing/MarketingShell";
import SocialIcon from "../components/landing/SocialIcon";
import { CtaBand, FaqSection, PageHero } from "../components/landing/blocks";
import { CONTACT_CHANNELS } from "../components/landing/content";
import type { Faq } from "../components/landing/site";

export const metadata: Metadata = {
  title: "Contact us",
  description: "Questions about MedSync Billing, a demo, or working together? Get in touch with the team.",
};

const OPTIONS = [
  { icon: CalendarCheck, title: "Talk to an expert", text: "Book a guided demo of the platform.", href: "/demo", cta: "Book a demo" },
  { icon: BookOpen, title: "Self-guided help", text: "Getting-started guides for every role.", href: "/learn#guides", cta: "Read the guides" },
  { icon: KeyRound, title: "Can't sign in?", text: "Reset your password from the sign-in page.", href: "/forgot-password", cta: "Reset password" },
  { icon: ShieldCheck, title: "Security questions", text: "How we protect accounts and data.", href: "/security", cta: "Security & trust" },
];

const CONTACT_FAQS: Faq[] = [
  { q: "How quickly will you reply?", a: "We aim to reply to every message within one business day." },
  { q: "I'm a patient. Who should I contact about my bill?", a: "Please contact your clinic directly. They manage your appointments and statements. You can also see your visits and balances in the patient portal." },
  { q: "I'm locked out of my account.", a: "After several failed sign-ins an account is locked for 15 minutes. Wait, then try again or reset your password. Staff can also ask their administrator for help." },
  { q: "Can I request a feature?", a: "Yes. Send us a message with what you need and how your practice would use it." },
];

export default function ContactPage() {
  return (
    <MarketingShell>
      <PageHero
        eyebrow="Contact us"
        title="We'd love to"
        highlight="hear from you."
        intro="Questions about MedSync Billing, a demo, pricing or working together? Send a message or reach us directly."
      />

      <section className="mx-auto max-w-7xl px-5 py-16 lg:px-8 lg:py-20">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {OPTIONS.map(({ icon: Icon, title, text, href, cta }) => (
            <li key={title}>
              <Link href={href} className="medsync-reveal medsync-premium-card medsync-lift group flex h-full flex-col p-5">
                <Icon className="size-6 text-teal" aria-hidden="true" />
                <h2 className="mt-3 font-bold text-ink">{title}</h2>
                <p className="mt-1 flex-1 text-sm leading-6 text-ink-muted">{text}</p>
                <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-blue">
                  {cta} <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
              </Link>
            </li>
          ))}
        </ul>

        <div className="mt-14 grid gap-10 lg:grid-cols-[0.85fr_1.15fr]">
          <div className="medsync-reveal">
            <h2 className="text-2xl font-bold text-ink">Reach us directly</h2>
            <ul className="mt-6 space-y-3">
              {CONTACT_CHANNELS.map((item) => {
                const body = (
                  <>
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-brand-blue/12 to-teal/15 text-brand-blue">
                      <SocialIcon channel={item.channel} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold uppercase tracking-wide text-ink-muted">{item.label}</span>
                      <span className="block truncate font-semibold text-ink">{item.handle}</span>
                    </span>
                    {item.href && <ArrowRight className="size-4 text-ink-muted" aria-hidden="true" />}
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
                        className="medsync-interactive flex items-center gap-4 rounded-2xl border border-line bg-surface p-4 hover:border-brand-blue/30"
                      >
                        {body}
                      </a>
                    ) : (
                      <div className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-4">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="mt-6 rounded-2xl bg-navy p-5 text-sm leading-6 text-slate-300">
              <p className="font-semibold text-white">Response time</p>
              <p className="mt-1">We aim to reply within one business day.</p>
            </div>
          </div>
          <div className="medsync-reveal medsync-premium-card p-6 sm:p-9">
            <h2 className="text-xl font-bold text-ink">Send us a message</h2>
            <p className="mb-7 mt-1.5 text-sm text-ink-muted">All fields are required.</p>
            <ContactForm />
          </div>
        </div>
      </section>

      <FaqSection faqs={CONTACT_FAQS} />
      <CtaBand />
    </MarketingShell>
  );
}
