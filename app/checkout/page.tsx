import type { Metadata } from "next";
import MarketingShell from "../components/landing/MarketingShell";
import { PageHero } from "../components/landing/blocks";
import CheckoutForm from "./CheckoutForm";

export const metadata: Metadata = {
  title: "Checkout",
  description: "Buy a MedSync plan. You get your hospital code and administrator sign-in right away.",
  robots: { index: false },
};

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const query = await searchParams;
  const plan = typeof query.plan === "string" ? query.plan : "";
  const cycle = query.cycle === "yearly" ? "yearly" : "monthly";
  return (
    <MarketingShell>
      <PageHero eyebrow="Checkout" title="Set up your" highlight="hospital." intro="Enter your hospital's details. You get your hospital code and the administrator's sign-in right away." />
      <section className="relative z-10 mx-auto -mt-8 max-w-3xl px-5 pb-20 lg:px-8">
        <CheckoutForm initialPlan={plan} initialCycle={cycle} />
      </section>
    </MarketingShell>
  );
}
