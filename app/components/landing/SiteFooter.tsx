// Website › shared component (public website)
// What it does: The footer of the public website.
import Link from "next/link";
import BrandLockup from "./BrandLockup";
import SocialIcon from "./SocialIcon";
import { CONTACT_CHANNELS } from "./content";
import { FOOTER_COLUMNS } from "./site";

export default function SiteFooter() {
  return (
    <footer className="bg-navy-deep text-slate-300">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:grid-cols-2 lg:grid-cols-[1.4fr_repeat(4,1fr)] lg:px-8">
        <div>
          <Link href="/" aria-label="MedSync Billing home" className="inline-block rounded-lg">
            <BrandLockup />
          </Link>
          <p className="mt-4 max-w-xs text-sm leading-6 text-slate-400">
            Healthcare management and intelligent medical billing in one connected platform.
          </p>
          <ul className="mt-6 flex gap-2" aria-label="Follow us">
            {CONTACT_CHANNELS.filter((item) => item.href).map((item) => (
              <li key={item.channel}>
                <a
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${item.label} (opens in a new tab)`}
                  className="flex size-10 items-center justify-center rounded-xl border border-white/10 transition hover:-translate-y-0.5 hover:border-teal/50 hover:text-teal"
                >
                  <SocialIcon channel={item.channel} className="size-4.5" />
                </a>
              </li>
            ))}
          </ul>
        </div>
        {FOOTER_COLUMNS.map((column) => (
          <nav key={column.heading} aria-label={`Footer: ${column.heading}`}>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">{column.heading}</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              {column.links.map((link) => (
                <li key={link.label}>
                  <Link href={link.href} className="transition hover:text-teal">{link.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-5 py-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between lg:px-8">
          <p>© 2026 MedSync Billing. Built with purpose. Made by M.Shary</p>
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            <li><Link href="/security" className="transition hover:text-teal">Security & trust</Link></li>
            <li><Link href="/contact" className="transition hover:text-teal">Contact</Link></li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
