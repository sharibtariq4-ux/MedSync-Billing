// Website › shared logic (lib)
// What it does: Extra page languages using the browser's built-in translator.
"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Languages } from "lucide-react";

/**
 * More page languages with the browser's built-in translator (the Translator API in desktop
 * Chrome 138+ and Edge). Chrome says it runs on the device after a one-time language download,
 * so no page text goes to a translation company. English and Urdu use MedSync's own wording
 * (language.tsx). Amounts, IDs, phone numbers and anything typed into a box are never changed.
 * https://developer.chrome.com/docs/ai/translator-api
 */

/** Chrome's list. Urdu isn't on it, so MedSync's own Urdu is used instead. */
export const MACHINE_LANGUAGES: Array<{ code: string; name: string; rtl?: boolean }> = [
  { code: "ar", name: "العربية", rtl: true }, { code: "bn", name: "বাংলা" }, { code: "bg", name: "Български" }, { code: "zh", name: "中文 (简体)" },
  { code: "zh-Hant", name: "中文 (繁體)" }, { code: "hr", name: "Hrvatski" }, { code: "cs", name: "Čeština" }, { code: "da", name: "Dansk" },
  { code: "nl", name: "Nederlands" }, { code: "fi", name: "Suomi" }, { code: "fr", name: "Français" }, { code: "de", name: "Deutsch" },
  { code: "el", name: "Ελληνικά" }, { code: "he", name: "עברית", rtl: true }, { code: "hi", name: "हिन्दी" }, { code: "hu", name: "Magyar" },
  { code: "id", name: "Bahasa Indonesia" }, { code: "it", name: "Italiano" }, { code: "ja", name: "日本語" }, { code: "kn", name: "ಕನ್ನಡ" },
  { code: "ko", name: "한국어" }, { code: "lt", name: "Lietuvių" }, { code: "mr", name: "मराठी" }, { code: "no", name: "Norsk" },
  { code: "pl", name: "Polski" }, { code: "pt", name: "Português" }, { code: "ro", name: "Română" }, { code: "ru", name: "Русский" },
  { code: "sk", name: "Slovenčina" }, { code: "sl", name: "Slovenščina" }, { code: "es", name: "Español" }, { code: "sv", name: "Svenska" },
  { code: "ta", name: "தமிழ்" }, { code: "te", name: "తెలుగు" }, { code: "th", name: "ไทย" }, { code: "tr", name: "Türkçe" },
  { code: "uk", name: "Українська" }, { code: "vi", name: "Tiếng Việt" },
];

type TranslatorLike = { translate(text: string): Promise<string>; destroy(): void };
type TranslatorApi = {
  availability(options: { sourceLanguage: string; targetLanguage: string }): Promise<"unavailable" | "downloadable" | "downloading" | "available">;
  create(options: { sourceLanguage: string; targetLanguage: string; monitor?: (monitor: EventTarget) => void }): Promise<TranslatorLike>;
};
const api = (): TranslatorApi | null => (typeof self !== "undefined" && "Translator" in self ? (self as unknown as { Translator: TranslatorApi }).Translator : null);

const KEY = "medsync-page-language";
const CHANGED = "medsync:page-language";
const noUpdates = () => () => undefined;

function read(): string {
  try {
    const code = window.localStorage.getItem(KEY) ?? "";
    return MACHINE_LANGUAGES.some((row) => row.code === code) ? code : "";
  } catch {
    return "";
  }
}
function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}
/** The machine-translated language chosen in this browser, or "" for English or Urdu. */
export const usePageLanguage = () => useSyncExternalStore(subscribe, read, () => "");
export const canTranslatePages = () => api() !== null;

export function setPageLanguage(code: string) {
  try {
    if (code) window.localStorage.setItem(KEY, code);
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage is blocked, so the choice lasts only for this page.
  }
  // Must run during the click: Chrome only downloads a language after the person clicks.
  if (code) void translatorFor(code).catch(() => undefined);
  window.dispatchEvent(new Event(CHANGED));
}

/* ---------- One translator per language, kept while the page is open ---------- */

const translators = new Map<string, Promise<TranslatorLike>>();
const progress = new EventTarget();
function translatorFor(code: string): Promise<TranslatorLike> {
  const translator = api();
  if (!translator) return Promise.reject(new Error("unsupported"));
  let made = translators.get(code);
  if (!made) {
    made = translator.create({
      sourceLanguage: "en",
      targetLanguage: code,
      monitor: (monitor) => monitor.addEventListener("downloadprogress", (event) => progress.dispatchEvent(new CustomEvent("progress", { detail: (event as Event & { loaded: number }).loaded }))),
    });
    made.catch(() => translators.delete(code));
    translators.set(code, made);
  }
  return made;
}

/* ---------- Translating the page ---------- */

/** Never translated: typed text, code, amounts, IDs and phone numbers (shown left to right), and anything marked. */
const SKIP = "script, style, textarea, input, select, option, code, pre, kbd, svg, [contenteditable], [translate='no'], [data-no-translate], [dir='ltr'], .font-mono";
const ATTRIBUTES = ["placeholder", "aria-label", "title"] as const;
const worthIt = (text: string) => /\p{L}{2}/u.test(text) && text.trim().length <= 2000;

function collect(root: Node, texts: Text[], elements: Element[]) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      if (node.nodeType === Node.ELEMENT_NODE) return (node as Element).matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      return worthIt(node.nodeValue ?? "") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    },
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node as Text);
  if (root.nodeType === Node.ELEMENT_NODE) {
    for (const element of [root as Element, ...(root as Element).querySelectorAll(`[${ATTRIBUTES.join("],[")}]`)]) {
      if (!element.closest(SKIP) || element.matches("input, textarea, select")) elements.push(element);
    }
  }
}

/** Translates the page and keeps translating what's added later. Puts English back when it's turned off. */
export function PageTranslator() {
  const code = usePageLanguage();
  const supported = useSyncExternalStore(noUpdates, canTranslatePages, () => true);
  const [state, setState] = useState<"idle" | "needs-click" | "downloading" | "working" | "failed">("idle");
  const [percent, setPercent] = useState(0);
  const [attempt, setAttempt] = useState(0);
  /** The English text, and what the translator wrote in its place. */
  const originals = useRef(new Map<Node, { english: string; written: string }>());
  const attributeOriginals = useRef(new Map<Element, Partial<Record<string, { english: string; written: string }>>>());

  useEffect(() => {
    const onProgress = (event: Event) => setPercent(Math.round(((event as CustomEvent<number>).detail ?? 0) * 100));
    progress.addEventListener("progress", onProgress);
    return () => progress.removeEventListener("progress", onProgress);
  }, []);

  useEffect(() => {
    const language = MACHINE_LANGUAGES.find((row) => row.code === code);
    const html = document.documentElement;
    if (!language || !supported) {
      // Back to the page's own words, except where the page has changed the text since.
      for (const [node, { english, written }] of originals.current) if (node.nodeValue === written) node.nodeValue = english;
      for (const [element, values] of attributeOriginals.current) {
        for (const [name, value] of Object.entries(values)) if (value && element.getAttribute(name) === value.written) element.setAttribute(name, value.english);
      }
      originals.current.clear();
      attributeOriginals.current.clear();
      html.removeAttribute("data-machine-language");
      return;
    }
    let stopped = false;
    let writing = false;
    const cache = new Map<string, string>();
    try {
      for (const [english, translated] of JSON.parse(window.sessionStorage.getItem(`${KEY}:${code}`) ?? "[]") as Array<[string, string]>) cache.set(english, translated);
    } catch {
      // A cache that can't be read is just skipped.
    }
    const save = () => {
      try {
        window.sessionStorage.setItem(`${KEY}:${code}`, JSON.stringify([...cache].slice(-3000)));
      } catch {
        // Too big or blocked: translations are made again next time.
      }
    };
    html.setAttribute("data-machine-language", code);

    let translator: TranslatorLike | null = null;
    const translate = async (english: string) => {
      const trimmed = english.trim();
      const known = cache.get(trimmed);
      if (known !== undefined) return english.replace(trimmed, known);
      const result = await translator!.translate(trimmed);
      cache.set(trimmed, result);
      return english.replace(trimmed, result);
    };

    let pending: Node[] = [];
    let running = false;
    const run = async () => {
      if (running || !translator) return;
      running = true;
      setState("working");
      while (pending.length && !stopped) {
        const roots = pending;
        pending = [];
        const texts: Text[] = [];
        const elements: Element[] = [];
        for (const root of roots) if (root.isConnected) collect(root, texts, elements);
        for (const node of texts) {
          if (stopped) break;
          const current = node.nodeValue ?? "";
          const saved = originals.current.get(node);
          // Still showing an earlier translation: start from its English. Otherwise the page put new English text there.
          const source = saved && saved.written === current ? saved.english : current;
          try {
            const translated = await translate(source);
            if (stopped || !node.isConnected || node.nodeValue !== current) continue;
            originals.current.set(node, { english: source, written: translated });
            writing = true;
            node.nodeValue = translated;
            writing = false;
          } catch {
            // This piece stays in English.
          }
        }
        for (const element of elements) {
          for (const name of ATTRIBUTES) {
            const value = element.getAttribute(name);
            if (!value || !worthIt(value)) continue;
            const saved = attributeOriginals.current.get(element) ?? {};
            const english = saved[name] && saved[name]!.written === value ? saved[name]!.english : value;
            try {
              const translated = await translate(english);
              if (stopped) break;
              attributeOriginals.current.set(element, { ...saved, [name]: { english, written: translated } });
              writing = true;
              element.setAttribute(name, translated);
              writing = false;
            } catch {
              // This one stays in English.
            }
          }
        }
        save();
      }
      running = false;
      if (!stopped) setState("idle");
    };

    const observer = new MutationObserver((records) => {
      if (writing) return;
      for (const record of records) pending.push(record.type === "characterData" ? record.target.parentNode ?? record.target : record.target);
      void run();
    });

    void (async () => {
      const translatorApi = api()!;
      const availability = await translatorApi.availability({ sourceLanguage: "en", targetLanguage: code }).catch(() => "unavailable" as const);
      if (stopped) return;
      if (availability === "unavailable") return setState("failed");
      // A language that isn't downloaded yet needs a click first.
      if (availability !== "available" && !translators.has(code)) return setState("needs-click");
      setState(availability === "available" ? "working" : "downloading");
      try {
        translator = await translatorFor(code);
      } catch {
        if (!stopped) setState("failed");
        return;
      }
      if (stopped) return;
      pending.push(document.body);
      observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRIBUTES] });
      await run();
    })();

    return () => {
      stopped = true;
      observer.disconnect();
    };
  }, [code, supported, attempt]);

  const language = MACHINE_LANGUAGES.find((row) => row.code === code);
  if (!language) return null;
  const box = "fixed bottom-4 left-1/2 z-[60] -translate-x-1/2 rounded-xl border border-line bg-surface px-4 py-2 text-sm text-ink shadow-lg print:hidden";
  if (!supported) {
    return (
      <p role="status" className={box} translate="no">
        {`${language.name}: `}This browser can&apos;t translate pages privately. Open MedSync in Chrome or Edge on a computer, or choose English or اردو.{" "}
        <button type="button" className="font-semibold text-brand-blue underline" onClick={() => setPageLanguage("")}>English</button>
      </p>
    );
  }
  if (state === "needs-click") {
    return (
      <p role="status" className={box} translate="no">
        <button type="button" className="font-semibold text-brand-blue underline" onClick={() => { setPageLanguage(code); setAttempt((value) => value + 1); }}>{`Translate this page to ${language.name}`}</button>
      </p>
    );
  }
  if (state === "downloading") return <p role="status" className={box} translate="no">{`Downloading ${language.name} to this computer… ${percent}%`}</p>;
  if (state === "failed") {
    return (
      <p role="status" className={box} translate="no">
        {`${language.name} isn't available in this browser. `}
        <button type="button" className="font-semibold text-brand-blue underline" onClick={() => setPageLanguage("")}>English</button>
      </p>
    );
  }
  return null;
}

/** The menu: MedSync's own English and Urdu, then the browser's languages. */
export function LanguageMenu({ className = "", current, onOwnLanguage }: { className?: string; current: "en" | "ur"; onOwnLanguage: (language: "en" | "ur") => void }) {
  const code = usePageLanguage();
  const supported = useSyncExternalStore(noUpdates, canTranslatePages, () => false);
  const [open, setOpen] = useState(false);
  /** Where the list goes on the screen, so a scrolling side menu can't cut it off. */
  const [place, setPlace] = useState<CSSProperties>({});
  const menu = useRef<HTMLDivElement>(null);
  const toggle = (button: HTMLButtonElement) => {
    if (!open) {
      const box = button.getBoundingClientRect();
      const height = Math.min(320, window.innerHeight - 16);
      const below = window.innerHeight - box.bottom - 8 >= height;
      const left = Math.min(Math.max(8, box.right - 240), window.innerWidth - 248);
      setPlace({ position: "fixed", left, width: Math.min(240, window.innerWidth - 16), maxHeight: height, ...(below ? { top: box.bottom + 4 } : { bottom: Math.max(8, window.innerHeight - box.top + 4) }) });
    }
    setOpen(!open);
  };
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !menu.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const shown = code ? MACHINE_LANGUAGES.find((row) => row.code === code)?.name : current === "ur" ? "اردو" : "English";
  const item = "block w-full rounded-lg px-3 py-1.5 text-start text-sm text-ink hover:bg-surface-muted aria-[current=true]:font-bold aria-[current=true]:text-brand-blue";
  return (
    <div ref={menu} className="relative" translate="no">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Language: ${shown}`}
        onClick={(event) => toggle(event.currentTarget)}
        className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-sm font-semibold text-ink-muted hover:bg-surface-muted hover:text-ink ${className}`}
      >
        <Languages className="size-4" aria-hidden="true" />
        <span className="max-w-24 truncate">{shown}</span>
      </button>
      {open && (
        <div role="menu" style={place} className="z-[70] overflow-y-auto rounded-xl border border-line bg-surface p-1 text-ink shadow-lg">
          {(["en", "ur"] as const).map((language) => (
            <button key={language} type="button" role="menuitem" lang={language} aria-current={!code && current === language} className={item}
              onClick={() => { setPageLanguage(""); onOwnLanguage(language); setOpen(false); }}>
              {language === "en" ? "English" : "اردو (Urdu)"}
            </button>
          ))}
          <p className="mt-1 border-t border-line px-3 pt-2 text-xs text-ink-muted">
            {supported ? "Translated by your browser, on this computer:" : "More languages need Chrome or Edge on a computer."}
          </p>
          {supported && MACHINE_LANGUAGES.map((language) => (
            <button key={language.code} type="button" role="menuitem" lang={language.code} aria-current={code === language.code} className={item}
              onClick={() => { onOwnLanguage("en"); setPageLanguage(language.code); setOpen(false); }}>
              {language.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
