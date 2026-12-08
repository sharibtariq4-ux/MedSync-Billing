// Website › shared logic (lib)
// What it does: The list of visual themes, motion settings and accent colours.
import type { Accent, Motion, Skin } from "./api-client";

/**
 * Visual themes layered over light/dark. Each sets its own palette in
 * styles/themes.css under [data-skin="…"]; "none" is the classic MedSync look,
 * which follows the light/dark/system choice.
 */
export type SkinDefinition = {
  value: Skin;
  label: string;
  tagline: string;
  /** Light/dark base the skin is built on (Tailwind dark: styles follow it). */
  base: "light" | "dark" | "user";
  /** Which companion character the theme can show (Stage 4b). */
  companion: "robot" | "anime" | null;
  /** Colors for the settings gallery thumbnail: canvas, surface, accent, glow. */
  swatch: [string, string, string, string];
  available: boolean;
};

export const SKINS: SkinDefinition[] = [
  { value: "none", label: "Classic MedSync", tagline: "Clean and calm. Follows your light, dark or system choice.", base: "user", companion: null, swatch: ["#f4f7fb", "#ffffff", "#438bff", "#16c7b7"], available: true },
  { value: "cyberpunk", label: "Cyberpunk AI", tagline: "Neon cyan and violet over a deep grid, with glowing edges.", base: "dark", companion: null, swatch: ["#070512", "#110c24", "#22d3ee", "#c026d3"], available: true },
  { value: "galaxy", label: "AI Galaxy", tagline: "Deep space, soft starlight and luminous purple-blue gradients.", base: "dark", companion: null, swatch: ["#060818", "#0e1230", "#8b5cf6", "#38bdf8"], available: true },
  { value: "robotic", label: "Robotic Intelligence", tagline: "Circuit traces, steel panels and a robot companion.", base: "dark", companion: "robot", swatch: ["#0a0f14", "#121a22", "#2dd4bf", "#f59e0b"], available: true },
  { value: "anime", label: "Anime Universe", tagline: "Twilight pastels, drifting petals and an original mascot.", base: "dark", companion: "anime", swatch: ["#1a1030", "#24183f", "#f472b6", "#a78bfa"], available: true },
  { value: "gaming", label: "Gaming Interface", tagline: "HUD frames, energy borders and crisp feedback.", base: "dark", companion: "robot", swatch: ["#05080a", "#0d1418", "#a3e635", "#22d3ee"], available: true },
];

export const MOTIONS: Array<{ value: Motion; label: string; description: string }> = [
  { value: "full", label: "Full", description: "Animated backgrounds, glows and interaction effects." },
  { value: "subtle", label: "Subtle", description: "Gentle transitions and hover effects; backgrounds stay still." },
  { value: "reduced", label: "Reduced", description: "Fades only. Nothing moves across the screen." },
  { value: "none", label: "None", description: "No animation at all." },
];

/** Accent replaces the interface blue; status colors (paid, denied, overdue) never change. */
export const ACCENTS: Array<{ value: Accent; label: string; color: string }> = [
  { value: "blue", label: "Blue", color: "#438bff" },
  { value: "teal", label: "Teal", color: "#0fa596" },
  { value: "violet", label: "Violet", color: "#8b5cf6" },
  { value: "emerald", label: "Emerald", color: "#10b981" },
  { value: "amber", label: "Amber", color: "#f59e0b" },
];

export function skinDefinition(skin: Skin): SkinDefinition {
  return SKINS.find((item) => item.value === skin) ?? SKINS[0];
}
