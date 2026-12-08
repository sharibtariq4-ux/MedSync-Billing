// Website › shared logic (lib)
// What it does: Signals that drive the visual effects of some themes.
"use client";

import { useSyncExternalStore } from "react";

/** Fired after an action the server confirmed (saved, signed, posted...). Visual themes react to it. */
export const SUCCESS_EVENT = "medsync:success";

export function celebrate() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SUCCESS_EVENT));
}

type LookSnapshot = { skin: string; motion: string; companion: boolean };
const SERVER_LOOK = JSON.stringify({ skin: "none", motion: "subtle", companion: false });

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-skin", "data-motion", "data-companion"] });
  return () => observer.disconnect();
}

function snapshot() {
  const data = document.documentElement.dataset;
  return JSON.stringify({ skin: data.skin ?? "none", motion: data.motion ?? "subtle", companion: data.companion !== "off" });
}

/** The look currently painted on <html> (including an unsaved preview), kept in sync. */
export function useLook(): LookSnapshot {
  return JSON.parse(useSyncExternalStore(subscribe, snapshot, () => SERVER_LOOK)) as LookSnapshot;
}
