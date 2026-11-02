import type { Density, Theme } from "./api-client";

/**
 * The account preference is the source of truth. This device cache only exists so
 * the right theme is painted before the session loads (no white flash in dark mode),
 * including on the sign-in pages.
 */
export const APPEARANCE_CACHE_KEY = "medsync:appearance";

export type Appearance = { theme: Theme; density: Density };

/** Routes that always render light (marketing). */
const LIGHT_ONLY_PATHS = ["/"];

export function resolveTheme(theme: Theme): "light" | "dark" {
  if (theme !== "system") return theme;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyAppearance(appearance: Appearance, { cache = true } = {}) {
  const root = document.documentElement;
  const lightOnly = LIGHT_ONLY_PATHS.includes(window.location.pathname);
  root.dataset.theme = lightOnly ? "light" : resolveTheme(appearance.theme);
  root.dataset.density = appearance.density;
  if (!cache) return;
  try {
    window.localStorage.setItem(APPEARANCE_CACHE_KEY, JSON.stringify(appearance));
  } catch {
    // Without storage the theme still applies; it just can't pre-paint next visit.
  }
}

export function readCachedAppearance(): Appearance {
  try {
    const raw = window.localStorage.getItem(APPEARANCE_CACHE_KEY);
    const value = raw ? (JSON.parse(raw) as Partial<Appearance>) : {};
    return {
      theme: value.theme === "light" || value.theme === "dark" ? value.theme : "system",
      density: value.density === "compact" ? "compact" : "comfortable",
    };
  } catch {
    return { theme: "system", density: "comfortable" };
  }
}

/** Inlined into <head>; must stay dependency-free and tolerate any storage error. */
export const THEME_BOOT_SCRIPT = `(function(){try{var a={};try{a=JSON.parse(localStorage.getItem(${JSON.stringify(APPEARANCE_CACHE_KEY)})||"{}")}catch(e){}var t=a.theme==="light"||a.theme==="dark"?a.theme:"system";if(t==="system"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}if(${JSON.stringify(LIGHT_ONLY_PATHS)}.indexOf(location.pathname)!==-1){t="light"}var r=document.documentElement;r.dataset.theme=t;r.dataset.density=a.density==="compact"?"compact":"comfortable"}catch(e){}})();`;
