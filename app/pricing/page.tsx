import type { Metadata } from "next";
import { Check, Minus } from "lucide-react";
import MarketingShell from "../components/landing/MarketingShell";
import { FaqSection, PageHero, PrimaryLink, SectionHeading } from "../components/landing/blocks";
import { ADD_ONS, PLAN_COMPARISON, PLANS, PRICING_FAQS } from "../components/landing/site";
import { PlanCards, PriceCalculator } from "./PricingInteractive";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Simple per-provider plans for MedSync Billing, with staff and patient accounts included.",
};

const CORE = [
  { title: "Scheduling", items: ["Appointment booking", "Provider availability", "Check-in and check-out"] },
  { title: "Patient records", items: ["Registration and insurance", "Medical history", "Patient portal"] },
  { title: "Clinical documentation", items: ["Encounters", "Diagnoses and procedures", "Follow-ups"] },
  { title: "Billing", items: ["Charges and invoices", "Statements and balances", "Revenue reports"] },
  { title: "Security", items: ["Role-based access", "Audit log", "Session protection"] },
];

function Cell({ value }: { value: boolean | string }) {
  if (value === true) return <Check className="mx-auto size-5 text-teal" aria-label="Included" />;
  if (value === false) return <Minus className="mx-auto size-5 text-ink-muted/50" aria-label="Not included" />;
  return <span className="text-sm text-ink">{value}</span>;
}

export default function PricingPage() {
  return (
    <MarketingShell>
      <PageHero
        eyebrow="Pricing"
        title="Plans that fit"
        highlight="your practice."
        intro="Pay per provider. Receptionists, billing staff, administrators and patients are always included at no extra cost."
      />

      <section className="mx-auto -mt-8 max-w-7xl px-5 lg:px-8">
        <PlanCards />
      </section>

      {/* Core features */}
      <section className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-24">
        <SectionHeading eyebrow="In every plan" title="Core features included" />
        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {CORE.map((group) => (
            <li key={group.title} className="medsync-reveal rounded-2xl border border-line bg-surface p-5">
              <h3 className="font-bold text-ink">{group.title}</h3>
              <ul className="mt-3 space-y-2">
                {group.items.map((item) => (
                  <li key={item} className="flex gap-2 text-sm text-ink-muted">
                    <Check className="mt-0.5 size-4 shrink-0 text-teal" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>

      {/* Add-ons */}
      <section className="border-y border-line bg-surface">
        <div className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-24">
          <SectionHeading eyebrow="Add-ons" title="Extend your plan" intro="Optional extras you can turn on when you need them." />
          <ul className="mt-12 grid gap-5 md:grid-cols-3">
            {ADD_ONS.map(({ name, price, description, icon: Icon }) => (
              <li key={name} className="medsync-reveal medsync-premium-card p-6">
                <Icon className="size-6 text-teal" aria-hidden="true" />
                <h3 className="mt-4 font-bold text-ink">{name}</h3>
                <p className="mt-1 text-sm font-semibold text-brand-blue">{price}</p>
                <p className="mt-2 text-sm leading-6 text-ink-muted">{description}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Comparison */}
      <section className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-24">
        <SectionHeading eyebrow="Compare" title="Compare plans in detail" />
        <div className="medsync-reveal mt-12 overflow-x-auto rounded-2xl border border-line bg-surface">
          <table className="w-full min-w-[640px] text-left">
            <caption className="sr-only">Features included in each plan</caption>
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="p-4 text-sm font-semibold text-ink-muted">Feature</th>
                {PLANS.map((plan) => (
                  <th key={plan.id} scope="col" className={`p-4 text-center text-sm font-bold ${plan.highlight ? "text-brand-blue" : "text-ink"}`}>
                    {plan.name}
                  </th>
                ))}
              </tr>
            </thead>
            {PLAN_COMPARISON.map((section) => (
              <tbody key={section.category}>
                <tr className="bg-surface-muted">
                  <th scope="colgroup" colSpan={PLANS.length + 1} className="px-4 py-2.5 text-xs font-bold uppercase tracking-[0.14em] text-ink-muted">
                    {section.category}
                  </th>
                </tr>
                {section.rows.map((row) => (
                  <tr key={row.label} className="border-t border-line">
                    <th scope="row" className="p-4 text-sm font-medium text-ink">{row.label}</th>
                    {PLANS.map((plan) => (
                      <td key={plan.id} className="p-4 text-center">
                        <Cell value={row.values[plan.id]} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </section>

      {/* Calculator */}
      <section id="calculator" className="mx-auto max-w-5xl scroll-mt-24 px-5 pb-4 lg:px-8">
        <SectionHeading eyebrow="Estimate" title="Calculate your monthly price" />
        <div className="medsync-reveal mt-10">
          <PriceCalculator />
        </div>
      </section>

      <FaqSection title="Pricing questions" faqs={PRICING_FAQS} />

      <section className="px-5 pb-20 lg:px-8 lg:pb-28">
        <div className="medsync-reveal medsync-atmosphere mx-auto flex max-w-5xl flex-col items-center gap-5 rounded-[28px] bg-navy px-6 py-12 text-center text-white sm:px-12">
          <h2 className="text-3xl font-bold tracking-tight">Not seeing the perfect fit?</h2>
          <p className="max-w-xl leading-7 text-slate-300">Tell us about your practice and we&apos;ll put together a plan that works.</p>
          <PrimaryLink href="/contact">Contact us</PrimaryLink>
        </div>
      </section>
    </MarketingShell>
  );
}
