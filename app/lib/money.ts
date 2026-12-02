/**
 * Money on screen. Each hospital charges in one currency (USD or PKR). The other currency is
 * shown beside it as an estimate (≈), from the hospital's exchange rate. Amounts arrive as
 * exact two-decimal text, and only the estimate is ever converted.
 */
export type Currency = "USD" | "PKR";

type MoneySettings = { currency: string; pkrPerUsd: number | null };

/** The open hospital's currency and rate. AuthProvider sets these before any page is shown. */
let settings: MoneySettings = { currency: "USD", pkrPerUsd: null };
const VIEW_KEY = "medsync-money";

export function setMoneySettings(next: { currency?: string | null; pkrPerUsd?: string | null }) {
  const rate = Number(next.pkrPerUsd);
  settings = { currency: next.currency || "USD", pkrPerUsd: Number.isFinite(rate) && rate > 0 ? rate : null };
}

/** Whether this browser shows both currencies. On unless someone turns it off. */
export function showsBothCurrencies(): boolean {
  try {
    return window.localStorage.getItem(VIEW_KEY) !== "one";
  } catch {
    return true;
  }
}

export function setShowsBothCurrencies(both: boolean) {
  try {
    window.localStorage.setItem(VIEW_KEY, both ? "both" : "one");
  } catch {
    // Storage is blocked, so the choice can't be kept.
  }
}

export const hasExchangeRate = () => settings.pkrPerUsd !== null;

/** One exact amount: $9.00 or PKR 2,500.00. */
export function moneyIn(value: string | number, currency: string): string {
  const amount = Number(value);
  const digits = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(amount));
  return `${amount < 0 ? "-" : ""}${currency === "USD" ? "$" : `${currency} `}${digits}`;
}

/** The same amount in the other currency, such as ≈ $9.03. Null without a rate, or for zero. */
export function estimate(value: string | number, currency: string, pkrPerUsd: number | null): string | null {
  const amount = Number(value);
  if (!pkrPerUsd || !amount || (currency !== "USD" && currency !== "PKR")) return null;
  return currency === "USD" ? `≈ ${moneyIn(amount * pkrPerUsd, "PKR")}` : `≈ ${moneyIn(amount / pkrPerUsd, "USD")}`;
}

/** Both currencies: PKR 2,500.00 (≈ $9.03). Uses the open hospital's rate unless another is given. */
export function bothCurrencies(value: string | number, currency: string = settings.currency, pkrPerUsd: number | null = settings.pkrPerUsd): string {
  const other = estimate(value, currency, pkrPerUsd);
  return other ? `${moneyIn(value, currency)} (${other})` : moneyIn(value, currency);
}

/** Any amount in the open hospital: both currencies, or only the real one if this browser is set that way. */
export function formatMoney(value: string | number | null | undefined): string {
  const amount = value ?? 0;
  return showsBothCurrencies() ? bothCurrencies(amount) : moneyIn(amount, settings.currency);
}

/** The exact amount in the open hospital's currency, for official forms and payment boxes. */
export function exactMoney(value: string | number | null | undefined): string {
  return moneyIn(value ?? 0, settings.currency);
}

/** A CSV row saying which currency the plain numbers in the file are in. */
export const currencyRow = () => ["Currency", settings.currency];

/** What to write next to a box where someone types an amount. */
export const moneyUnit = () => (settings.currency === "USD" ? "USD $" : settings.currency);

/** Limits are written in dollars. A rupee limit is 300 times that, the same as in the API. */
export const moneyLimit = (dollars: number) => (settings.currency === "PKR" ? dollars * 300 : dollars);
