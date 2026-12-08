// Doctor portal › Encounters
// Part of this tab: Type-ahead search over the loaded CMS code sets (ICD-10-CM or HCPCS), by code or by words in the description.
"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Search } from "lucide-react";
import Spinner from "@/app/components/ui/Spinner";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { searchCodes, type CodeMatch, type CodeSetSystem } from "@/app/lib/api-client";

/**
 * Type-ahead search over the loaded CMS code sets (ICD-10-CM or HCPCS), by code or
 * by words in the description. Non-billable categories and terminated codes are
 * shown but can't be picked, so the list teaches the right level of detail.
 */
export default function CodeSearch({
  system,
  label,
  placeholder,
  exclude = [],
  onPick,
}: {
  system: CodeSetSystem;
  label: string;
  placeholder: string;
  /** Codes already chosen; shown as added. */
  exclude?: string[];
  onPick: (match: CodeMatch) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CodeMatch[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapper = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      searchCodes(system, term, controller.signal)
        .then((matches) => {
          setResults(matches);
          setError("");
          setActive(Math.max(0, matches.findIndex((match) => match.billable && !match.terminated)));
        })
        .catch((searchError: unknown) => {
          if (controller.signal.aborted) return;
          setResults([]);
          setError(searchError instanceof Error ? searchError.message : "Search failed.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 220);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, system]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  const pickable = (match: CodeMatch) => match.billable && !match.terminated && !exclude.includes(match.code);
  const showList = open && query.trim().length >= 2;

  function pick(match: CodeMatch) {
    if (!pickable(match)) return;
    onPick(match);
    setQuery("");
    setResults([]);
    setOpen(false);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!showList || !results.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => (current + step + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (results[active]) pick(results[active]);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div ref={wrapper} className="relative">
      <label htmlFor={`${id}-input`} className="mb-1.5 block text-sm font-semibold text-ink">{label}</label>
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
        <input
          id={`${id}-input`}
          role="combobox"
          aria-expanded={showList}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={showList && results[active] ? `${id}-option-${active}` : undefined}
          autoComplete="off"
          className={`${fieldControlClass} pl-10`}
          placeholder={placeholder}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            if (event.target.value.trim().length < 2) setResults([]);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
        {loading && <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-muted"><Spinner size="sm" /></span>}
      </div>
      {showList && (
        <ul
          id={`${id}-list`}
          role="listbox"
          className="absolute z-30 mt-1 max-h-80 w-full overflow-auto rounded-xl border border-line bg-surface p-1 shadow-lg"
        >
          {error && <li className="px-3 py-2 text-sm text-red-600">{error}</li>}
          {!error && !loading && !results.length && <li className="px-3 py-2 text-sm text-ink-muted">No matching codes.</li>}
          {results.map((match, index) => {
            const added = exclude.includes(match.code);
            const disabled = !pickable(match);
            return (
              <li
                key={match.code}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={index === active}
                aria-disabled={disabled}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => pick(match)}
                onMouseEnter={() => setActive(index)}
                className={`flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2 text-sm ${
                  index === active ? "bg-surface-muted" : ""
                } ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <span className="w-16 shrink-0 font-mono font-semibold text-ink">{match.display}</span>
                <span className="min-w-0 flex-1 text-ink">{match.description}</span>
                <span className="shrink-0 text-xs text-ink-muted">
                  {added ? "Added" : match.terminated ? "Terminated" : !match.billable ? "Category" : ""}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
