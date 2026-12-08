// Website › shared component (public website)
// What it does: The top menu of the public website.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, ChevronDown, Menu, X } from "lucide-react";
import BrandLockup from "./BrandLockup";
import { NAV_MENUS, type NavMenu } from "./site";
import { useDismiss } from "../../lib/hooks/useDismiss";

function MegaPanel({ menu, onNavigate }: { menu: Extract<NavMenu, { groups: unknown[] }>; onNavigate: () => void }) {
  const wide = menu.groups.length > 2;
  return (
    <div
      className={`medsync-enter absolute left-1/2 top-full z-50 mt-2 -translate-x-1/2 rounded-2xl border border-line bg-surface p-5 text-ink shadow-2xl shadow-navy-deep/30 ${
        wide ? "w-[min(92vw,880px)]" : "w-[min(92vw,560px)]"
      }`}
    >
      <div className={`grid gap-5 ${wide ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-2"}`}>
        {menu.groups.map((group) => (
          <div key={group.heading}>
            <p className="px-2 text-[11px] font-bold uppercase tracking-[0.16em] text-ink-muted">{group.heading}</p>
            <ul className="mt-2 space-y-1">
              {group.links.map((link) => {
                const Icon = link.icon;
                return (
                  <li key={link.label}>
                    <Link
                      href={link.href}
                      onClick={onNavigate}
                      className="group flex gap-3 rounded-xl p-2 transition hover:bg-surface-muted"
                    >
                      {Icon && (
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-linear-to-br from-brand-blue/12 to-teal/15 text-brand-blue group-hover:text-teal">
                          <Icon className="size-4.5" aria-hidden="true" />
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-ink">{link.label}</span>
                        {link.description && <span className="mt-0.5 block text-xs leading-5 text-ink-muted">{link.description}</span>}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      {menu.footer && (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
          {menu.footer.map((link) => (
            <Link
              key={link.label}
              href={link.href}
              onClick={onNavigate}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-semibold text-brand-blue transition hover:bg-surface-muted"
            >
              {link.label} <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function LandingNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const desktopRef = useRef<HTMLElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const closeMenu = useCallback(() => setMenu(null), []);
  useDismiss(open, panelRef, close, triggerRef);
  useDismiss(menu !== null, desktopRef, closeMenu);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const isActive = (item: NavMenu) =>
    item.groups ? item.groups.some((g) => g.links.some((l) => l.href.split("#")[0] === pathname)) : pathname === item.href;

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

          <nav ref={desktopRef} aria-label="Main" className="hidden items-center gap-1 lg:flex">
            {NAV_MENUS.map((item) => {
              const active = isActive(item);
              const base = `inline-flex items-center gap-1 rounded-lg px-3.5 py-2 text-sm font-medium transition hover:bg-white/5 hover:text-white ${
                active ? "text-white" : "text-slate-300"
              }`;
              if (!item.groups) {
                return (
                  <Link key={item.label} href={item.href} className={base} aria-current={active ? "page" : undefined}>
                    {item.label}
                  </Link>
                );
              }
              const expanded = menu === item.label;
              return (
                <div
                  key={item.label}
                  className="relative"
                  onMouseEnter={() => setMenu(item.label)}
                  onMouseLeave={() => setMenu((current) => (current === item.label ? null : current))}
                >
                  <button
                    type="button"
                    className={base}
                    aria-expanded={expanded}
                    onClick={() => setMenu(expanded ? null : item.label)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") setMenu(null);
                    }}
                  >
                    {item.label}
                    <ChevronDown className={`size-4 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
                  </button>
                  {/* Invisible bridge over the gap keeps the panel open while the pointer moves into it. */}
                  {expanded && (
                    <div className="absolute left-1/2 top-full h-3 w-40 -translate-x-1/2" aria-hidden="true" />
                  )}
                  {expanded && <MegaPanel menu={item} onNavigate={closeMenu} />}
                </div>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="hidden rounded-lg px-3.5 py-2 text-sm font-semibold text-slate-200 transition hover:text-white sm:inline-flex"
            >
              Sign in
            </Link>
            <Link
              href="/demo"
              className="hidden rounded-xl border border-white/15 px-4 py-2.5 text-sm font-semibold text-white transition hover:border-white/30 hover:bg-white/10 xl:inline-flex"
            >
              Book a demo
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
              className="inline-flex size-10 items-center justify-center rounded-xl border border-white/10 text-white transition hover:bg-white/10 lg:hidden"
            >
              {open ? <X className="size-5" aria-hidden="true" /> : <Menu className="size-5" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {open && (
          <nav
            id="landing-mobile-menu"
            aria-label="Main"
            className="medsync-enter max-h-[calc(100vh-72px)] overflow-y-auto border-t border-white/10 pb-5 pt-3 lg:hidden"
          >
            {NAV_MENUS.map((item) =>
              !item.groups ? (
                <Link
                  key={item.label}
                  href={item.href}
                  onClick={close}
                  className="block rounded-lg px-3 py-3 text-base font-medium text-slate-200 hover:bg-white/5"
                >
                  {item.label}
                </Link>
              ) : (
                <details key={item.label} className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-3 py-3 text-base font-medium text-slate-200 hover:bg-white/5 [&::-webkit-details-marker]:hidden">
                    {item.label}
                    <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <div className="space-y-3 pb-2 pl-3">
                    {item.groups.map((group) => (
                      <div key={group.heading}>
                        <p className="px-3 pt-1 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-500">{group.heading}</p>
                        {group.links.map((link) => (
                          <Link
                            key={link.label}
                            href={link.href}
                            onClick={close}
                            className="block rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-white/5 hover:text-white"
                          >
                            {link.label}
                          </Link>
                        ))}
                      </div>
                    ))}
                    {item.footer?.map((link) => (
                      <Link
                        key={link.label}
                        href={link.href}
                        onClick={close}
                        className="block rounded-lg px-3 py-2 text-sm font-semibold text-teal hover:bg-white/5"
                      >
                        {link.label}
                      </Link>
                    ))}
                  </div>
                </details>
              ),
            )}
            <div className="mt-3 grid gap-2">
              <Link
                href="/portals"
                onClick={close}
                className="medsync-primary-action inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold"
              >
                Explore App <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <div className="grid grid-cols-2 gap-2">
                <Link
                  href="/demo"
                  onClick={close}
                  className="inline-flex justify-center rounded-xl border border-white/15 px-4 py-3 text-sm font-semibold text-white"
                >
                  Book a demo
                </Link>
                <Link
                  href="/login"
                  onClick={close}
                  className="inline-flex justify-center rounded-xl border border-white/15 px-4 py-3 text-sm font-semibold text-white"
                >
                  Sign in
                </Link>
              </div>
            </div>
          </nav>
        )}
      </div>
    </header>
  );
}
