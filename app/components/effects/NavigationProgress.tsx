// Website › shared component (components › effects)
// What it does: The thin loading bar at the top of the page while moving between pages.
"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * A thin bar across the top of the window from the moment an in-app link is clicked
 * until the new page shows, so a slow page (first visit in development, a slow
 * server) never looks like a click that did nothing.
 */
export default function NavigationProgress() {
  const pathname = usePathname();
  // The path the click left from; the bar shows until the path changes.
  const [leaving, setLeaving] = useState<string | null>(null);
  // Reset once the page changes, so coming back to the old page later doesn't show the bar.
  const [shownPath, setShownPath] = useState(pathname);
  if (pathname !== shownPath) {
    setShownPath(pathname);
    setLeaving(null);
  }
  const active = leaving !== null && leaving === pathname;

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      setLeaving(window.location.pathname);
    }
    // Programmatic navigation (sign-in, form redirects) announces itself with this event.
    function onStart() {
      setLeaving(window.location.pathname);
    }
    document.addEventListener("click", onClick, true);
    window.addEventListener("medsync:navigation-start", onStart);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("medsync:navigation-start", onStart);
    };
  }, []);

  if (!active) return null;
  return (
    <div role="progressbar" aria-label="Loading page" className="pointer-events-none fixed inset-x-0 top-0 z-100 h-1 overflow-hidden bg-brand-blue/15">
      <div className="h-full w-1/3 animate-[medsync-progress_1.1s_ease-in-out_infinite] rounded-full bg-brand-blue" />
    </div>
  );
}

/** Call before router.push/replace so the progress bar shows during a slow navigation. */
export function announceNavigation() {
  window.dispatchEvent(new Event("medsync:navigation-start"));
}
