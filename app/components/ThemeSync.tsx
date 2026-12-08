// Website › shared component (components)
// What it does: Applies the user's theme, light or dark mode and motion setting to the page.
"use client";

import { useEffect } from "react";
import { applyAppearance, readCachedAppearance, type Appearance } from "../lib/theme";

/**
 * Applies an appearance to <html> and keeps "system" theme and the OS reduced-motion
 * setting in step. With no appearance it re-applies the device cache (landing and
 * sign-in pages, which have no session).
 */
export default function ThemeSync({ appearance }: { appearance?: Appearance }) {
  const key = appearance ? JSON.stringify(appearance) : "";

  useEffect(() => {
    const current: Appearance = key ? (JSON.parse(key) as Appearance) : readCachedAppearance();
    applyAppearance(current, { cache: Boolean(key) });

    const reapply = () => applyAppearance(current, { cache: false });
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    scheme.addEventListener("change", reapply);
    motion.addEventListener("change", reapply);

    // Background animation stops while the tab is hidden, saving battery and CPU.
    const visibility = () => {
      document.documentElement.dataset.hidden = document.visibilityState === "hidden" ? "true" : "false";
    };
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      scheme.removeEventListener("change", reapply);
      motion.removeEventListener("change", reapply);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [key]);

  return null;
}
