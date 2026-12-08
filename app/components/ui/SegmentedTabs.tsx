// Website › shared component (components › ui)
// What it does: A row of tabs that switches between views on one page.
"use client";

import type { ReactNode } from "react";

/** Compact tab strip for switching a list between views (statuses, filters). */
export default function SegmentedTabs<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ key: T; label: string; count?: ReactNode }>;
  onChange: (value: T) => void;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1 rounded-xl bg-surface-muted p-1">
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          role="tab"
          aria-selected={value === option.key}
          onClick={() => onChange(option.key)}
          className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
            value === option.key ? "bg-surface text-ink shadow-sm" : "text-ink-muted hover:text-ink"
          }`}
        >
          {option.label}
          {option.count !== undefined && <span className="ml-1.5 text-xs font-normal text-ink-muted">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}
