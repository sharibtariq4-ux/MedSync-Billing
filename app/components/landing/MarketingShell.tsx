// Website › shared component (public website)
// What it does: The frame (menu and footer) around every public website page.
import type { ReactNode } from "react";
import ThemeSync from "../ThemeSync";
import LandingNav from "./LandingNav";
import MessageButton from "./MessageButton";
import SiteFooter from "./SiteFooter";

/** Header, skip link and footer shared by every public marketing page. */
export default function MarketingShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <ThemeSync />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-60 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>
      <LandingNav />
      <main id="main">{children}</main>
      <SiteFooter />
      <MessageButton />
    </div>
  );
}
