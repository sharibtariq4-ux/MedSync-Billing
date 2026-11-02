"use client";

import { useEffect } from "react";
import type { Density, Theme } from "../lib/api-client";
import { applyAppearance, readCachedAppearance } from "../lib/theme";

/**
 * Applies an appearance to <html> and keeps "system" in step with the OS.
 * With no props it re-applies the device cache (sign-in pages, after client navigation).
 */
export default function ThemeSync({ theme, density }: { theme?: Theme; density?: Density }) {
  useEffect(() => {
    const appearance = theme && density ? { theme, density } : readCachedAppearance();
    applyAppearance(appearance, { cache: Boolean(theme && density) });

    if (appearance.theme !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyAppearance(appearance, { cache: false });
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [theme, density]);

  return null;
}

/** The marketing page is designed for light only. */
export function ForceLightTheme() {
  useEffect(() => {
    document.documentElement.dataset.theme = "light";
  }, []);
  return null;
}
