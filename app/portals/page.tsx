import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, LockKeyhole } from "lucide-react";
import ThemeSync from "../components/ThemeSync";
import BrandLockup from "../components/landing/BrandLockup";
import { PORTALS, portalLoginPath, portalRegisterPath } from "../lib/portals";

export const metadata: Metadata = {
  title: "Choose your portal",
  description: "Sign in to MedSync Billing as an administrator, doctor, billing specialist, receptionist or patient.",
};

export default function PortalsPage() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <ThemeSync />

      <header className="medsync-atmosphere bg-navy-deep text-white">
        <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-4 px-5 lg:px-8">
          <Link href="/" aria-label="MedSync Billing home" className="rounded-lg">
            <BrandLockup />
          </Link>
          <Link
            href="/"
            className="group inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-slate-300 transition hover:text-white"
          >
            <ArrowLeft className="size-4 transition-transform group-hover:-translate-x-0.5" aria-hidden="true" />
            <span className="hidden sm:inline">Back to</span> home
          </Link>
        </div>

        <div className="medsync-enter mx-auto max-w-3xl px-5 pb-36 pt-12 text-center sm:pt-16">
          <span className="inline-flex items-center gap-2 rounded-full border border-teal/25 bg-teal/10 px-4 py-2 text-sm text-teal-100">
            <LockKeyhole className="size-4 text-teal" aria-hidden="true" />
            Secure, role-based access
          </span>
          <h1 className="mt-6 text-4xl font-bold tracking-tight sm:text-5xl">
            Choose your{" "}
            <span className="bg-linear-to-r from-brand-blue via-cyan-300 to-teal bg-clip-text text-transparent">portal</span>
          </h1>
          <p className="mx-auto mt-4 max-w-xl leading-7 text-slate-300">
            Each role has its own secure workspace. Select yours to log in or get started.
          </p>
        </div>
      </header>

      <main className="mx-auto -mt-24 w-full max-w-7xl flex-1 px-5 pb-20 lg:px-8">
        <ul className="flex flex-wrap justify-center gap-5">
          {PORTALS.map((portal, index) => {
            const Icon = portal.icon;
            return (
              <li
                key={portal.slug}
                className="medsync-enter w-full sm:w-[calc(50%-0.625rem)] lg:w-[calc(33.333%-0.834rem)]"
                style={{ animationDelay: `${120 + index * 70}ms` }}
              >
                <article className="medsync-premium-card medsync-lift group flex h-full flex-col p-7">
                  <div className="flex items-start justify-between gap-4">
                    <span className="flex size-14 items-center justify-center rounded-2xl bg-linear-to-br from-teal to-brand-blue text-white shadow-lg shadow-brand-blue/20 transition-transform duration-300 group-hover:scale-105 group-hover:rotate-[-3deg]">
                      <Icon className="size-7" aria-hidden="true" />
                    </span>
                    <span className="rounded-full border border-line px-2.5 py-1 text-[11px] font-semibold text-ink-muted">
                      {portal.signUp === "self" ? "Open sign-up" : "By invitation"}
                    </span>
                  </div>

                  <h2 className="mt-6 text-xl font-bold text-ink">{portal.name}</h2>
                  <p className="mt-2 text-sm leading-6 text-ink-muted">{portal.description}</p>

                  <ul className="mt-5 space-y-2 text-sm">
                    {portal.highlights.map((highlight) => (
                      <li key={highlight} className="flex items-center gap-2.5 text-ink">
                        <Check className="size-4 shrink-0 text-teal" aria-hidden="true" />
                        {highlight}
                      </li>
                    ))}
                  </ul>

                  <div className="mt-auto flex flex-wrap items-center gap-3 pt-7">
                    <Link
                      href={portalLoginPath(portal.slug)}
                      aria-label={`${portal.name} login`}
                      className="medsync-primary-action inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold"
                    >
                      Continue <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </Link>
                    <Link
                      href={portalRegisterPath(portal.slug)}
                      aria-label={portal.signUp === "self" ? `${portal.name} sign up` : `How to get ${portal.name.toLowerCase()} access`}
                      className="rounded-xl border border-line px-4 py-3 text-sm font-semibold text-ink transition hover:border-brand-blue/40 hover:bg-surface-muted"
                    >
                      {portal.signUp === "self" ? "Sign up" : "Get access"}
                    </Link>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>

        <p className="mx-auto mt-10 max-w-xl text-center text-sm leading-6 text-ink-muted">
          Not sure which portal is yours? Use the one that matches the role your administrator gave you. You&apos;ll
          always land in the workspace your account is authorized for.
        </p>
      </main>

      <footer className="border-t border-line">
        <p className="mx-auto max-w-7xl px-5 py-6 text-center text-xs text-ink-muted lg:px-8">
          © 2026 MedSync Billing · Made by M.Shary
        </p>
      </footer>
    </div>
  );
}
