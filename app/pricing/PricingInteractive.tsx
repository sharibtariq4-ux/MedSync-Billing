"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ShoppingCart } from "lucide-react";
import PackagePrice, { RateCredit } from "../components/landing/PackagePrice";
import { PLANS } from "../components/landing/site";

type Billing = "monthly" | "yearly";

/** The three packages, with a monthly or yearly price for the whole account. */
export function PlanCards() {
  const [billing, setBilling] = useState<Billing>("monthly");
  return (
    <div>
      <div className="flex justify-center">
        <div role="radiogroup" aria-label="Billing period" className="inline-flex rounded-full border border-line bg-surface p-1 text-sm font-semibold shadow-sm">
          {(["monthly", "yearly"] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={billing === option}
              onClick={() => setBilling(option)}
              className={`rounded-full px-4 py-2 capitalize transition ${billing === option ? "bg-navy text-white" : "text-ink-muted hover:text-ink"}`}
            >
              {option}
            </button>
          ))}
        </div>
      </div>
      <ul className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {PLANS.map((plan) => (
          <li key={plan.id} className={`medsync-premium-card relative flex flex-col p-7 ${plan.highlight ? "ring-2 ring-brand-blue" : ""}`}>
            <h3 className="text-xl font-bold text-ink">{plan.name}</h3>
            <p className="mt-1 text-sm text-ink-muted">{plan.tagline}</p>
            <p className="mt-6 text-ink">
              <PackagePrice plan={plan} period={billing} large />
            </p>
            <p className="mt-3 text-sm font-semibold text-teal">First 7 days free</p>
            <p className="mt-4 rounded-xl bg-surface-muted px-3 py-2 text-xs font-semibold text-ink">{plan.limits}</p>
            <ul className="mt-6 flex-1 space-y-3">
              {plan.includes.map((item) => (
                <li key={item} className="flex gap-2.5 text-sm text-ink">
                  <Check className="mt-0.5 size-4 shrink-0 text-teal" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
            {plan.type ? (
              <>
                <Link href={`/checkout?plan=${plan.id}&cycle=${billing}`} data-buy={plan.id} className={`mt-8 inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 font-semibold ${plan.highlight ? "medsync-primary-action" : "border border-line text-ink transition hover:border-brand-blue/40 hover:bg-surface-muted"}`}>
                  <ShoppingCart className="size-4" aria-hidden="true" /> Buy
                </Link>
                <Link href="/demo" className="mt-2 text-center text-sm font-semibold text-brand-blue underline-offset-2 hover:underline">Book a demo first</Link>
              </>
            ) : (
              <Link href="/contact" className="mt-8 inline-flex items-center justify-center gap-2 rounded-xl border border-line px-5 py-3 font-semibold text-ink transition hover:border-brand-blue/40 hover:bg-surface-muted">
                Contact us <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            )}
          </li>
        ))}
      </ul>
      <RateCredit />
    </div>
  );
}
