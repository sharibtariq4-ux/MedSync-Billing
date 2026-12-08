// Website › shared logic (lib)
// What it does: English and Urdu text, and the language switch.
"use client";

import { useCallback, useSyncExternalStore, type ReactNode } from "react";
import { LanguageMenu } from "./page-translate";
import { URDU } from "./urdu";

export type Language = "en" | "ur";

const KEY = "medsync-language";
const CHANGED = "medsync:language";

function read(): Language {
  try {
    return window.localStorage.getItem(KEY) === "ur" ? "ur" : "en";
  } catch {
    return "en";
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  // Another tab changed it.
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** This browser's language choice. Pages are built in English, then switch when they open. */
export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, read, () => "en");
}

/** Translates a whole English sentence. Anything without a translation stays in English. */
export function useT() {
  const language = useLanguage();
  return useCallback((text: string) => (language === "ur" ? (URDU[text] ?? text) : text), [language]);
}

/** A part of the page that has translations. Urdu reads right to left. */
export function Localized({ children, className }: { children: ReactNode; className?: string }) {
  const language = useLanguage();
  return (
    <div lang={language} dir={language === "ur" ? "rtl" : "ltr"} className={className}>
      {children}
    </div>
  );
}

function choose(language: Language) {
  try {
    window.localStorage.setItem(KEY, language);
  } catch {
    // Storage is blocked, so the choice can't be kept.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** English and Urdu from MedSync's own wording, and more languages from the browser's translator. */
export function LanguageToggle({ className = "" }: { className?: string }) {
  const language = useLanguage();
  return <LanguageMenu className={className} current={language} onOwnLanguage={choose} />;
}
