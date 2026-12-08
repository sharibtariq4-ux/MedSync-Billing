// Website › shared component (components)
// What it does: The two-column frame of the sign-in and sign-up pages.
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import MedSyncMark from "./MedSyncMark";
import ThemeSync from "./ThemeSync";

type PanelItem = { title: string; text: string };

/**
 * Shared frame for sign-in, registration, invitation and setup pages:
 * a navy brand panel beside a bright form column.
 */
export default function AuthLayout({
  badge,
  headline,
  accent,
  intro,
  items,
  topAside,
  backLink,
  tabs,
  children,
}: {
  badge: string;
  headline: string;
  accent: string;
  intro: string;
  items: PanelItem[];
  /** Small prompt above the card, e.g. "Already have an account? Sign in". */
  topAside?: ReactNode;
  /** Link above the card, e.g. back to the portal selection. */
  backLink?: { href: string; label: string };
  /** Rendered at the top of the card, e.g. Login / Sign up tabs. */
  tabs?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="min-h-screen bg-canvas lg:grid lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <ThemeSync />
      <section className="medsync-atmosphere relative isolate flex min-w-0 flex-col bg-navy-deep px-6 py-8 text-white sm:px-10 lg:min-h-screen lg:px-14 lg:py-12 xl:px-20">
        <Link href="/" className="flex w-fit items-center gap-3">
          <MedSyncMark />
          <span className="text-xl font-bold tracking-tight sm:text-2xl">
            MedSync <span className="text-teal">Billing</span>
            <span className="mt-1 block text-xs font-normal tracking-wide text-slate-300">
              Revolutionizing healthcare through intelligent systems
            </span>
          </span>
        </Link>

        <div className="my-10 max-w-xl lg:my-auto lg:py-16">
          <span className="inline-flex items-center gap-2 rounded-full border border-teal/25 bg-teal/10 px-4 py-2 text-sm text-teal-100">
            <span className="size-2 rounded-full bg-teal" />
            {badge}
          </span>

          <h1 className="mt-6 text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
            {headline}{" "}
            <span className="bg-linear-to-r from-brand-blue via-cyan-300 to-teal bg-clip-text text-transparent">
              {accent}
            </span>
          </h1>

          <p className="mt-5 max-w-lg text-base leading-7 text-slate-300">{intro}</p>

          <ol className="mt-9 hidden space-y-5 sm:block">
            {items.map((item, index) => (
              <li key={item.title} className="flex gap-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-xs font-bold text-teal">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div>
                  <h2 className="font-semibold">{item.title}</h2>
                  <p className="mt-1 text-sm leading-6 text-slate-400">{item.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <p className="text-xs text-slate-500">MEDSYNC BILLING · INTELLIGENT HEALTHCARE OPERATIONS</p>
      </section>

      <section className="flex min-w-0 items-center justify-center px-4 py-10 sm:px-8 lg:px-10 xl:px-14">
        <div className="medsync-enter w-full max-w-xl">
          {(backLink || topAside) && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
              {backLink ? (
                <Link
                  href={backLink.href}
                  className="group inline-flex items-center gap-1.5 font-semibold text-ink-muted transition hover:text-brand-blue"
                >
                  <ArrowLeft className="size-4 transition-transform group-hover:-translate-x-0.5" aria-hidden="true" />
                  {backLink.label}
                </Link>
              ) : <span />}
              {topAside && <div className="flex items-center gap-2">{topAside}</div>}
            </div>
          )}
          <div className="medsync-premium-card p-6 sm:p-9">
            {tabs}
            {children}
          </div>
          <p className="mt-6 text-center text-xs text-ink-muted">
            © 2026 MedSync Billing · Made by M.Shary ·{" "}
            <Link href="/" className="transition hover:text-brand-blue">Back to homepage</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
