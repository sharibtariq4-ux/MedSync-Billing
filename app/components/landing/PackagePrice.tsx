// Website › shared component (public website)
// What it does: Shows a plan's price in rupees or dollars on the pricing page.
"use client";

import { useEffect, useState } from "react";
import { moneyIn } from "../../lib/money";
import { CURRENCY, type Plan } from "./site";

type Price = { type: string; currency: string; monthly: string; yearly: string; other: null | { currency: string; monthly: string; yearly: string } };
type Prices = { packages: Price[]; rateCredit: boolean };

const TYPES: Record<Plan["id"], string> = { solo: "SOLO_DOCTOR", small: "SMALL_PRACTICE", hospital: "HOSPITAL", agency: "BILLING_AGENCY" };

/** One request for every price on the page. */
let request: Promise<Prices | null> | null = null;
function loadPrices() {
  request ??= fetch("/api/v1/package-prices")
    .then((response) => (response.ok ? (response.json() as Promise<Prices>) : null))
    .catch(() => null);
  return request;
}

function usePrices() {
  const [prices, setPrices] = useState<Prices | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadPrices().then((result) => !cancelled && setPrices(result));
    return () => {
      cancelled = true;
    };
  }, []);
  return prices;
}

/** A package's current price in both currencies. The price in site.ts shows until it loads. */
export default function PackagePrice({ plan, period, large = false }: { plan: Plan; period: "monthly" | "yearly"; large?: boolean }) {
  const current = usePrices()?.packages.find((row) => row.type === TYPES[plan.id]);
  const price = current ? moneyIn(current[period], current.currency) : moneyIn(plan[period], CURRENCY);
  return (
    <>
      <span className={`${large ? "text-4xl" : "text-3xl"} font-bold`} dir="ltr">{price.replace(/\.00$/, "")}</span>
      <span className="text-sm text-ink-muted"> / {period === "yearly" ? "year" : "month"}</span>
      {/* Keeps its height, so the page doesn't move when it loads. */}
      <span className="mt-1 block min-h-5 text-sm text-ink-muted" dir="ltr">
        {current?.other ? `≈ ${moneyIn(current.other[period], current.other.currency)}` : ""}
      </span>
    </>
  );
}

/** The free rate service asks for this link wherever its rates are used. */
export function RateCredit() {
  if (!usePrices()?.rateCredit) return null;
  return (
    <p className="mt-6 text-center text-xs text-ink-muted">
      ≈ amounts are estimates. <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">Rates By Exchange Rate API</a>
    </p>
  );
}
