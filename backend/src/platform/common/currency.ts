// API › Platform › common · helper · used by: all portals
// What it does: Rupees and dollars: which currency a hospital uses and how amounts are written.
import { Prisma } from "@prisma/client";

export const CURRENCIES = ["USD", "PKR"] as const;
export type Currency = (typeof CURRENCIES)[number];

type Amount = Prisma.Decimal | number | string;
type Client = { organization: { findUnique(args: { where: { id: string }; select: { currency: true } }): Promise<{ currency: string } | null> } };

/** "$2,500.00" or "PKR 2,500.00". Exact: the value never becomes a JavaScript number. */
export function moneyText(value: Amount, currency: string): string {
  const fixed = new Prisma.Decimal(value).toFixed(2);
  const negative = fixed.startsWith("-");
  const [whole, cents] = fixed.replace("-", "").split(".");
  const digits = `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${cents}`;
  return `${negative ? "-" : ""}${currency === "USD" ? "$" : `${currency} `}${digits}`;
}

/** Limits are written in US dollars. A rupee limit is 300 times that, in round numbers. */
export function limitIn(currency: string, dollars: number): number {
  return currency === "PKR" ? dollars * 300 : dollars;
}

export async function currencyOf(client: Client, organizationId: string): Promise<string> {
  const row = await client.organization.findUnique({ where: { id: organizationId }, select: { currency: true } });
  if (!row) throw new Error("The organization for this amount wasn't found.");
  return row.currency;
}

/** An amount in the organization's own currency, for messages and errors. */
export async function moneyFor(client: Client, organizationId: string, value: Amount): Promise<string> {
  return moneyText(value, await currencyOf(client, organizationId));
}
