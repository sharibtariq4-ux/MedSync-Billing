"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Minus, Plus } from "lucide-react";
import { ANNUAL_DISCOUNT, CURRENCY, PLANS, type Plan, type PlanId } from "../components/landing/site";

type Billing = "monthly" | "annual";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: CURRENCY, maximumFractionDigits: 0 });

function perProvider(plan: Plan, billing: Billing) {
  if (plan.monthly === null) return null;
  return billing === "annual" ? Math.round(plan.monthly * (1 - ANNUAL_DISCOUNT)) : plan.monthly;
}

function BillingToggle({ billing, onChange }: { billing: Billing; onChange: (b: Billing) => void }) {
  return (
    <div role="radiogroup" aria-label="Billing period" className="inline-flex rounded-full border border-line bg-surface p-1 text-sm font-semibold shadow-sm">
      {(["monthly", "annual"] as const).map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={billing === option}
          onClick={() => onChange(option)}
          className={`rounded-full px-4 py-2 transition ${billing === option ? "bg-navy text-white" : "text-ink-muted hover:text-ink"}`}
        >
          {option === "monthly" ? "Monthly" : (
            <>
              Annual <span className={billing === option ? "text-teal" : "text-emerald-600 dark:text-emerald-400"}>−{Math.round(ANNUAL_DISCOUNT * 100)}%</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}

export function PlanCards() {
  const [billing, setBilling] = useState<Billing>("annual");
  return (
    <div>
      <div className="flex justify-center">
        <BillingToggle billing={billing} onChange={setBilling} />
      </div>
      <ul className="mt-10 grid gap-5 lg:grid-cols-3">
        {PLANS.map((plan) => {
          const price = perProvider(plan, billing);
          return (
            <li
              key={plan.id}
              className={`medsync-premium-card relative flex flex-col p-7 ${plan.highlight ? "ring-2 ring-brand-blue" : ""}`}
            >
              {plan.highlight && (
                <span className="absolute -top-3 left-7 rounded-full bg-brand-blue px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white">
                  Most popular
                </span>
              )}
              <h3 className="text-xl font-bold text-ink">{plan.name}</h3>
              <p className="mt-1 text-sm text-ink-muted">{plan.tagline}</p>
              <div className="mt-6 min-h-[76px]">
                {price === null ? (
                  <>
                    <p className="text-4xl font-bold text-ink">Custom</p>
                    <p className="mt-1 text-sm text-ink-muted">Tailored to your organization</p>
                  </>
                ) : (
                  <>
                    <p className="text-ink">
                      <span className="text-4xl font-bold">{money.format(price)}</span>
                      <span className="text-sm text-ink-muted"> / provider / month</span>
                    </p>
                    <p className="mt-1 text-sm text-ink-muted">
                      {plan.base > 0 ? `+ ${money.format(billing === "annual" ? Math.round(plan.base * (1 - ANNUAL_DISCOUNT)) : plan.base)} platform fee / month. ` : ""}
                      {billing === "annual" ? "Billed yearly." : "Billed monthly."}
                    </p>
                  </>
                )}
              </div>
              <p className="mt-4 rounded-xl bg-surface-muted px-3 py-2 text-xs font-semibold text-ink">{plan.limits}</p>
              <ul className="mt-6 flex-1 space-y-3">
                {plan.includes.map((item) => (
                  <li key={item} className="flex gap-2.5 text-sm text-ink">
                    <Check className="mt-0.5 size-4 shrink-0 text-teal" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
              <div className="mt-8 grid gap-2">
                {plan.monthly === null ? (
                  <Link href="/contact" className="medsync-primary-action inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 font-semibold">
                    Talk to sales <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                ) : (
                  <Link href="/demo" className={`inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 font-semibold ${plan.highlight ? "medsync-primary-action" : "border border-line text-ink transition hover:border-brand-blue/40 hover:bg-surface-muted"}`}>
                    Get started <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Stepper({ label, value, onChange, min = 0, max = 200 }: { label: string; value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  const id = useId();
  const clamp = (n: number) => Math.min(max, Math.max(min, Number.isFinite(n) ? Math.round(n) : min));
  return (
    <div>
      <label htmlFor={id} className="text-sm font-semibold text-ink">{label}</label>
      <div className="mt-1.5 flex items-center gap-2">
        <button type="button" aria-label={`Fewer ${label.toLowerCase()}`} onClick={() => onChange(clamp(value - 1))} className="flex size-10 items-center justify-center rounded-xl border border-line text-ink transition hover:bg-surface-muted disabled:opacity-40" disabled={value <= min}>
          <Minus className="size-4" aria-hidden="true" />
        </button>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={value}
          onChange={(event) => onChange(clamp(event.target.valueAsNumber))}
          className="h-10 w-20 rounded-xl border border-line bg-surface text-center font-semibold text-ink"
        />
        <button type="button" aria-label={`More ${label.toLowerCase()}`} onClick={() => onChange(clamp(value + 1))} className="flex size-10 items-center justify-center rounded-xl border border-line text-ink transition hover:bg-surface-muted disabled:opacity-40" disabled={value >= max}>
          <Plus className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function PriceCalculator() {
  const pricedPlans = PLANS.filter((plan) => plan.monthly !== null);
  const [planId, setPlanId] = useState<PlanId>(pricedPlans.find((p) => p.highlight)?.id ?? pricedPlans[0].id);
  const [providers, setProviders] = useState(3);
  const [billing, setBilling] = useState<Billing>("annual");

  const plan = PLANS.find((p) => p.id === planId)!;
  const isStarter = plan.id === "starter";
  const count = isStarter ? 1 : providers;
  const factor = billing === "annual" ? 1 - ANNUAL_DISCOUNT : 1;
  const monthly = Math.round(((plan.monthly ?? 0) * count + plan.base) * factor);

  return (
    <div className="medsync-premium-card grid gap-8 p-6 sm:p-9 lg:grid-cols-[1.2fr_0.8fr]">
      <div className="space-y-6">
        <fieldset>
          <legend className="text-sm font-semibold text-ink">Plan</legend>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
            {pricedPlans.map((option) => (
              <label
                key={option.id}
                className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm font-semibold transition ${planId === option.id ? "border-brand-blue bg-brand-blue/5 text-ink" : "border-line text-ink-muted hover:border-brand-blue/30"}`}
              >
                <input type="radio" name="calc-plan" value={option.id} checked={planId === option.id} onChange={() => setPlanId(option.id)} className="accent-[var(--medsync-accent)]" />
                {option.name}
              </label>
            ))}
          </div>
        </fieldset>
        {isStarter ? (
          <p className="rounded-xl bg-surface-muted p-3 text-sm text-ink-muted">Starter covers one provider. Choose Practice for more.</p>
        ) : (
          <Stepper label="Providers" value={providers} onChange={setProviders} min={1} />
        )}
        <div>
          <p className="text-sm font-semibold text-ink">Billing period</p>
          <div className="mt-1.5">
            <BillingToggle billing={billing} onChange={setBilling} />
          </div>
        </div>
      </div>
      <div className="flex flex-col justify-between rounded-2xl bg-navy p-6 text-white" aria-live="polite">
        <div>
          <p className="text-sm text-slate-300">Your estimated price</p>
          <p className="mt-2 text-5xl font-bold">{money.format(monthly)}</p>
          <p className="mt-1 text-sm text-slate-300">per month{billing === "annual" ? `, ${money.format(monthly * 12)} billed yearly` : ""}</p>
          <p className="mt-4 text-xs leading-5 text-slate-400">
            {plan.name}: {count} provider{count === 1 ? "" : "s"}
            {plan.base > 0 ? " plus platform fee" : ""}. Staff and patient accounts included. Add-ons and taxes not included.
          </p>
        </div>
        <Link href="/demo" className="medsync-primary-action mt-6 inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 font-semibold">
          Book a demo <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
