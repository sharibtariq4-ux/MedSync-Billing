// Dashboard frame (all portals)
// What it does: The search box in the top bar: finds pages from the menu and records the user may open.
"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileSearch, Search, Stethoscope, UserRound, X } from "lucide-react";
import Spinner from "@/app/components/ui/Spinner";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { searchRecords, type SearchResults } from "@/app/lib/api-client";
import { useDismiss } from "@/app/lib/hooks/useDismiss";
import { canAccessRoute, type NavSection } from "@/app/lib/navigation";

const MIN_QUERY = 2;
const DEBOUNCE_MS = 250;

type ResultItem = {
  key: string;
  group: "Pages" | "Patients" | "Providers";
  label: string;
  detail?: string;
  href: string;
};

function formatDob(iso: string | null): string | undefined {
  if (!iso) return undefined;
  // Dates of birth are calendar dates; format in UTC so they never shift a day.
  return `DOB ${new Date(iso).toLocaleDateString(undefined, { timeZone: "UTC", dateStyle: "medium" })}`;
}

export default function GlobalSearch({ sections }: { sections: NavSection[] }) {
  const router = useRouter();
  const { user, can } = useAuth();
  const listId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [records, setRecords] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const searchesRecords = can("patients.read") || can("providers.read");
  const trimmed = query.trim();

  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, containerRef, close, inputRef);

  // Ctrl/Cmd+K or "/" focuses search from anywhere outside a text field.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing = target?.closest("input, textarea, select, [contenteditable='true']");
      if ((event.key === "k" && (event.metaKey || event.ctrlKey)) || (event.key === "/" && !typing)) {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  // Debounced record search; stale requests are aborted.
  useEffect(() => {
    if (!searchesRecords || trimmed.length < MIN_QUERY) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      searchRecords(trimmed, controller.signal)
        .then((result) => setRecords(result))
        .catch((searchError: unknown) => {
          if (controller.signal.aborted) return;
          setRecords(null);
          setError(searchError instanceof Error ? searchError.message : "Search is unavailable.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, DEBOUNCE_MS);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [trimmed, searchesRecords]);

  const results = useMemo<ResultItem[]>(() => {
    if (trimmed.length < MIN_QUERY) return [];
    const needle = trimmed.toLowerCase();

    const pages: ResultItem[] = sections
      .flatMap((section) => section.items.map((item) => ({ section, item })))
      .filter(({ item }) => item.href && item.status !== "planned" && item.label.toLowerCase().includes(needle))
      .slice(0, 5)
      .map(({ section, item }) => ({
        key: `page:${item.href}`,
        group: "Pages",
        label: item.label,
        detail: section.title,
        href: item.href!,
      }));

    const patients: ResultItem[] = (records?.patients ?? []).map((patient) => ({
      key: `patient:${patient.id}`,
      group: "Patients",
      label: `${patient.firstName} ${patient.lastName}`,
      detail: [formatDob(patient.dateOfBirth), patient.status !== "ACTIVE" ? patient.status.toLowerCase() : null]
        .filter(Boolean)
        .join(" · ") || undefined,
      href: `/dashboard/patients/${patient.id}`,
    }));

    const providers: ResultItem[] = canAccessRoute("/dashboard/providers", user)
      ? (records?.providers ?? []).map((provider) => ({
          key: `provider:${provider.id}`,
          group: "Providers",
          label: provider.fullName,
          detail: provider.specialty,
          href: "/dashboard/providers",
        }))
      : [];

    return [...pages, ...patients, ...providers];
  }, [trimmed, sections, records, user]);

  const highlighted = Math.min(activeIndex, Math.max(results.length - 1, 0));

  function go(result: ResultItem) {
    setOpen(false);
    setQuery("");
    setRecords(null);
    (document.activeElement as HTMLElement | null)?.blur();
    router.push(result.href);
  }

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => (results.length ? (index + 1) % results.length : 0));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (results.length ? (index - 1 + results.length) % results.length : 0));
    } else if (event.key === "Enter" && results[highlighted]) {
      event.preventDefault();
      go(results[highlighted]);
    }
  }

  const showPanel = open && trimmed.length > 0;
  const groups = ["Pages", "Patients", "Providers"] as const;
  const placeholder = "Search…";

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showPanel && results[highlighted] ? `${listId}-${highlighted}` : undefined}
          aria-label={can("patients.read") ? "Search patients, providers and pages" : "Search pages"}
          autoComplete="off"
          spellCheck={false}
          maxLength={80}
          placeholder={placeholder}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
            setOpen(true);
            if (event.target.value.trim().length < MIN_QUERY) {
              setRecords(null);
              setError("");
            }
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onInputKeyDown}
          className="h-10 w-full rounded-xl border border-line bg-surface-muted pl-9 pr-16 text-sm text-ink placeholder:text-ink-muted/80 focus:border-brand-blue focus:bg-surface focus:outline-none focus:ring-4 focus:ring-brand-blue/15 [&::-webkit-search-cancel-button]:hidden"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setRecords(null);
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-muted hover:text-ink"
          >
            <X className="size-4" />
          </button>
        ) : (
          <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded-md border border-line bg-surface px-1.5 py-0.5 font-sans text-[10px] font-semibold text-ink-muted sm:block">
            Ctrl K
          </kbd>
        )}
      </div>

      {showPanel && (
        <div className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-2xl border border-line bg-surface shadow-xl shadow-navy-deep/10">
          <div id={listId} role="listbox" aria-label="Search results" className="max-h-[60vh] overflow-y-auto py-2">
            {trimmed.length < MIN_QUERY && (
              <p className="px-4 py-3 text-sm text-ink-muted">Keep typing to search…</p>
            )}

            {trimmed.length >= MIN_QUERY &&
              groups.map((group) => {
                const groupItems = results.filter((result) => result.group === group);
                if (!groupItems.length) return null;
                return (
                  <div key={group} role="group" aria-label={group} className="py-1">
                    <p className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">{group}</p>
                    {groupItems.map((result) => {
                      const index = results.indexOf(result);
                      const Icon = group === "Patients" ? UserRound : group === "Providers" ? Stethoscope : FileSearch;
                      return (
                        <div
                          key={result.key}
                          id={`${listId}-${index}`}
                          role="option"
                          aria-selected={index === highlighted}
                          onPointerDown={(event) => event.preventDefault()}
                          onClick={() => go(result)}
                          onPointerEnter={() => setActiveIndex(index)}
                          className={`mx-2 flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 ${index === highlighted ? "bg-brand-blue/10" : ""}`}
                        >
                          <Icon aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-ink">{result.label}</span>
                            {result.detail && <span className="block truncate text-xs text-ink-muted">{result.detail}</span>}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              })}

            {trimmed.length >= MIN_QUERY && loading && (
              <p role="status" className="flex items-center gap-2 px-4 py-3 text-sm text-ink-muted">
                <Spinner size="sm" /> Searching records…
              </p>
            )}
            {trimmed.length >= MIN_QUERY && error && (
              <p role="alert" className="px-4 py-3 text-sm text-red-600">{error}</p>
            )}
            {trimmed.length >= MIN_QUERY && !loading && !error && results.length === 0 && (
              <p className="px-4 py-3 text-sm text-ink-muted">No matches for &ldquo;{trimmed}&rdquo;.</p>
            )}
          </div>
          {searchesRecords && (
            <p className="border-t border-line px-4 py-2 text-[11px] text-ink-muted">
              Results include only records your role can access. Patient searches are recorded in the audit log.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
