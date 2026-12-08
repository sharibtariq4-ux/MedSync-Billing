// Website › shared logic (lib)
// What it does: Applies light or dark mode, density and motion, and remembers them on the device.
import type { Accent, Density, Motion, Skin, Theme } from "./api-client";

/**
 * The account preference is the source of truth. This device cache only exists so
 * the right look is painted before the session loads (no flash), including on the
 * landing and sign-in pages, which have no session.
 */
export const APPEARANCE_CACHE_KEY = "medsync:appearance";

export type Appearance = { theme: Theme; density: Density; skin: Skin; motion: Motion; accent: Accent; companion: boolean };

export const DEFAULT_APPEARANCE: Appearance = { theme: "system", density: "comfortable", skin: "none", motion: "subtle", accent: "blue", companion: true };

const THEMES: Theme[] = ["light", "dark", "system"];
const DENSITIES: Density[] = ["comfortable", "compact", "spacious"];
const SKINS: Skin[] = ["none", "cyberpunk", "robotic", "anime", "galaxy", "gaming"];
const MOTIONS: Motion[] = ["full", "subtle", "reduced", "none"];
const ACCENTS: Accent[] = ["blue", "teal", "violet", "emerald", "amber"];
/** Visual themes are all built on a dark base; "none" follows the user's choice. */
const DARK_SKINS: Skin[] = ["cyberpunk", "robotic", "anime", "galaxy", "gaming"];

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function resolveTheme(theme: Theme): "light" | "dark" {
  if (theme !== "system") return theme;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** The operating system's reduced-motion setting always caps the user's choice. */
export function effectiveMotion(motion: Motion): Motion {
  const osReduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!osReduce) return motion;
  return motion === "none" ? "none" : "reduced";
}

/** Writes the appearance to <html> data attributes; CSS does the rest. */
export function applyAppearance(appearance: Appearance, { cache = true } = {}) {
  const root = document.documentElement;
  root.dataset.theme = DARK_SKINS.includes(appearance.skin) ? "dark" : resolveTheme(appearance.theme);
  root.dataset.skin = appearance.skin;
  root.dataset.motion = effectiveMotion(appearance.motion);
  root.dataset.accent = appearance.accent;
  root.dataset.density = appearance.density;
  root.dataset.companion = appearance.companion ? "on" : "off";
  if (!cache) return;
  try {
    window.localStorage.setItem(APPEARANCE_CACHE_KEY, JSON.stringify(appearance));
  } catch {
    // Without storage the look still applies; it just can't pre-paint next visit.
  }
}

export function readCachedAppearance(): Appearance {
  try {
    const raw = window.localStorage.getItem(APPEARANCE_CACHE_KEY);
    const value = raw ? (JSON.parse(raw) as Partial<Appearance>) : {};
    return {
      theme: pick(value.theme, THEMES, DEFAULT_APPEARANCE.theme),
      density: pick(value.density, DENSITIES, DEFAULT_APPEARANCE.density),
      skin: pick(value.skin, SKINS, DEFAULT_APPEARANCE.skin),
      motion: pick(value.motion, MOTIONS, DEFAULT_APPEARANCE.motion),
      accent: pick(value.accent, ACCENTS, DEFAULT_APPEARANCE.accent),
      companion: value.companion !== false,
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

const list = (values: readonly string[]) => JSON.stringify(values);

/** Inlined into <head>; must stay dependency-free and tolerate any storage error. Mirrors applyAppearance. */
export const THEME_BOOT_SCRIPT = `(function(){try{var a={};try{a=JSON.parse(localStorage.getItem(${JSON.stringify(APPEARANCE_CACHE_KEY)})||"{}")}catch(e){}
function p(v,l,d){return l.indexOf(v)!==-1?v:d}
var s=p(a.skin,${list(SKINS)},"none"),t=p(a.theme,${list(THEMES)},"system"),m=p(a.motion,${list(MOTIONS)},"subtle");
if(t==="system"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}
if(${list(DARK_SKINS)}.indexOf(s)!==-1){t="dark"}
if(window.matchMedia("(prefers-reduced-motion: reduce)").matches&&m!=="none"){m="reduced"}
var r=document.documentElement;r.dataset.theme=t;r.dataset.skin=s;r.dataset.motion=m;
r.dataset.accent=p(a.accent,${list(ACCENTS)},"blue");r.dataset.density=p(a.density,${list(DENSITIES)},"comfortable");r.dataset.companion=a.companion===false?"off":"on"}catch(e){}})();`;
