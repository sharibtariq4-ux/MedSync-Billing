"use client";

import { useEffect, useState, type SubmitEvent } from "react";
import Link from "next/link";
import { ArrowRight, FlaskConical, ShoppingCart } from "lucide-react";
import Alert from "../components/ui/Alert";
import Button from "../components/ui/Button";
import Spinner from "../components/ui/Spinner";
import TextField, { fieldControlClass } from "../components/ui/TextField";
import CredentialsCard, { type ShownCredentials } from "../components/CredentialsCard";
import PackagePrice from "../components/landing/PackagePrice";
import { PLANS } from "../components/landing/site";
import { checkout, checkoutStatus, type Cycle } from "../lib/accounts-client";

const BUYABLE = PLANS.filter((plan) => plan.type);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9][0-9 -]{6,19}$/;

/**
 * The test checkout: no card is taken. The purchase is saved as TEST, the hospital and its
 * administrator are made, and the sign-in details are shown once and emailed to the hospital.
 */
export default function CheckoutForm({ initialPlan, initialCycle }: { initialPlan: string; initialCycle: "monthly" | "yearly" }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const [planId, setPlanId] = useState(BUYABLE.some((plan) => plan.id === initialPlan) ? initialPlan : "small");
  const [cycle, setCycle] = useState<"monthly" | "yearly">(initialCycle);
  const [form, setForm] = useState({ yourName: "", hospitalName: "", hospitalEmail: "", phone: "" });
  const [country, setCountry] = useState<"PK" | "OTHER">("PK");
  const [errors, setErrors] = useState<Partial<Record<keyof typeof form, string>>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [bought, setBought] = useState<(ShownCredentials & { status: string; plan: string }) | null>(null);
  const plan = BUYABLE.find((row) => row.id === planId) ?? BUYABLE[0];

  useEffect(() => {
    let cancelled = false;
    checkoutStatus()
      .then((result) => !cancelled && setOpen(result.open))
      .catch(() => !cancelled && setOpen(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm((current) => ({ ...current, [key]: event.target.value }));

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const found: typeof errors = {};
    if (form.hospitalName.trim().length < 2) found.hospitalName = "Enter the hospital's name.";
    if (!EMAIL.test(form.hospitalEmail.trim())) found.hospitalEmail = "Enter a valid email address.";
    if (!PHONE.test(form.phone.trim())) found.phone = "Enter a phone number, such as +92 300 1234567.";
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      const result = await checkout({
        plan: plan.type!,
        cycle: (cycle === "yearly" ? "YEARLY" : "MONTHLY") as Cycle,
        hospitalName: form.hospitalName.trim(),
        hospitalEmail: form.hospitalEmail.trim(),
        phone: form.phone.trim(),
        country,
        timezone: country === "PK" ? "Asia/Karachi" : Intl.DateTimeFormat().resolvedOptions().timeZone,
        yourName: form.yourName.trim() || undefined,
      });
      setBought({ ...result, adminEmail: result.adminEmail ?? result.email });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (buyError) {
      setError(buyError instanceof Error ? buyError.message : "The purchase didn't go through. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (open === null) return <div className="medsync-premium-card flex justify-center p-10 text-brand-blue"><Spinner label="Loading" /></div>;

  if (bought) {
    return (
      <div className="medsync-premium-card space-y-5 p-6 sm:p-8" data-checkout-done>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-2xl font-bold text-ink">Your hospital is ready</h2>
          {bought.status === "TEST" && <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-800 dark:text-amber-300"><FlaskConical className="size-3.5" aria-hidden="true" /> TEST purchase: nothing was charged</span>}
        </div>
        <p className="text-sm text-ink-muted">{bought.plan} plan, {bought.hospitalName}.</p>
        <CredentialsCard credentials={bought} />
        <Link href={bought.adminRole === "DOCTOR" ? "/portal/doctor/login" : "/portal/admin/login"} className="medsync-primary-action inline-flex items-center gap-2 rounded-xl px-5 py-3 font-semibold">
          Sign in now <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    );
  }

  if (!open) {
    return (
      <div className="medsync-premium-card space-y-4 p-6 sm:p-8">
        <h2 className="text-xl font-bold text-ink">Online buying isn&apos;t open yet</h2>
        <p className="text-ink-muted">Contact us and we&apos;ll set up your hospital for you.</p>
        <Link href="/contact" className="medsync-primary-action inline-flex items-center gap-2 rounded-xl px-5 py-3 font-semibold">Contact us <ArrowRight className="size-4" aria-hidden="true" /></Link>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="medsync-premium-card space-y-6 p-6 sm:p-8" aria-label="Checkout">
      <Alert tone="warning">
        <span className="inline-flex items-start gap-2"><FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> Test checkout: no card is needed and nothing is charged. The purchase is saved as a test.</span>
      </Alert>

      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-ink">Plan</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {BUYABLE.map((row) => (
            <label key={row.id} className={`cursor-pointer rounded-2xl border p-4 has-focus-visible:ring-2 has-focus-visible:ring-brand-blue ${planId === row.id ? "border-brand-blue bg-brand-blue/5" : "border-line"}`}>
              <input type="radio" name="plan" value={row.id} className="sr-only" checked={planId === row.id} onChange={() => setPlanId(row.id)} />
              <span className="block font-bold text-ink">{row.name}</span>
              <span className="mt-1 block text-xs text-ink-muted">{row.limits}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <label className="block text-sm font-semibold text-ink">Pay
          <select className={`${fieldControlClass} mt-1.5`} value={cycle} onChange={(event) => setCycle(event.target.value as "monthly" | "yearly")}>
            <option value="monthly">Every month</option>
            <option value="yearly">Every year</option>
          </select>
        </label>
        <p className="text-ink"><PackagePrice plan={plan} period={cycle} /></p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={plan.type === "SOLO_DOCTOR" ? "Clinic or doctor's name" : "Hospital name"} required maxLength={120} value={form.hospitalName} onChange={set("hospitalName")} error={errors.hospitalName} autoComplete="organization" />
        <TextField label="Hospital email" type="email" dir="ltr" required maxLength={254} value={form.hospitalEmail} onChange={set("hospitalEmail")} error={errors.hospitalEmail} autoComplete="email"
          hint="The administrator signs in with it. Your sign-in details and every sign-in notice go here." />
        <TextField label="Phone (WhatsApp)" type="tel" dir="ltr" required maxLength={20} value={form.phone} onChange={set("phone")} error={errors.phone} placeholder="+92 300 1234567" autoComplete="tel" />
        <label className="block text-sm font-semibold text-ink">Country
          <select className={`${fieldControlClass} mt-1.5`} value={country} onChange={(event) => setCountry(event.target.value as "PK" | "OTHER")}>
            <option value="PK">Pakistan (prices in PKR)</option>
            <option value="OTHER">Another country (prices in USD)</option>
          </select>
        </label>
        <TextField label="Your name (optional)" maxLength={80} value={form.yourName} onChange={set("yourName")} autoComplete="name" />
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" size="lg" fullWidth loading={busy} loadingLabel="Setting up…" icon={<ShoppingCart className="size-5" aria-hidden="true" />}>Buy {plan.name} (test)</Button>
      <p className="text-center text-xs text-ink-muted">You get the hospital code, the administrator ID and a temporary password. Keep them private.</p>
    </form>
  );
}
