"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Menu, X } from "lucide-react";
import BrandLockup from "./BrandLockup";
import { SECTION_LINKS } from "./content";
import { useDismiss } from "../../lib/hooks/useDismiss";

export default function LandingNav() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, panelRef, close, triggerRef);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={`sticky top-0 z-50 border-b transition-colors duration-300 ${
        scrolled || open
          ? "border-white/10 bg-navy-deep/90 shadow-lg shadow-navy-deep/20 backdrop-blur-md"
          : "border-transparent bg-navy-deep"
      }`}
    >
      <div ref={panelRef} className="mx-auto max-w-7xl px-5 lg:px-8">
        <div className="flex h-[72px] items-center justify-between gap-4">
          <Link href="/" aria-label="MedSync Billing home" className="rounded-lg">
            <BrandLockup />
          </Link>

          <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
            {SECTION_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="rounded-lg px-3.5 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/5 hover:text-white"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="hidden rounded-lg px-3.5 py-2 text-sm font-semibold text-slate-200 transition hover:text-white sm:inline-flex"
            >
              Sign in
            </Link>
            <Link
              href="/portals"
              className="medsync-primary-action hidden items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold sm:inline-flex"
            >
              Explore App <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <button
              ref={triggerRef}
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              aria-controls="landing-mobile-menu"
              aria-label={open ? "Close menu" : "Open menu"}
              className="inline-flex size-10 items-center justify-center rounded-xl border border-white/10 text-white transition hover:bg-white/10 md:hidden"
            >
              {open ? <X className="size-5" aria-hidden="true" /> : <Menu className="size-5" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {open && (
          <nav id="landing-mobile-menu" aria-label="Main" className="medsync-enter border-t border-white/10 pb-5 pt-3 md:hidden">
            {SECTION_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={close}
                className="block rounded-lg px-3 py-3 text-base font-medium text-slate-200 hover:bg-white/5"
              >
                {link.label}
              </a>
            ))}
            <div className="mt-3 grid gap-2 sm:hidden">
              <Link
                href="/portals"
                className="medsync-primary-action inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold"
              >
                Explore App <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <Link
                href="/login"
                className="inline-flex justify-center rounded-xl border border-white/15 px-4 py-3 text-sm font-semibold text-white"
              >
                Sign in
              </Link>
            </div>
          </nav>
        )}
      </div>
    </header>
  );
}
