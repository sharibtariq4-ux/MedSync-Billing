// Website › shared component (components › ui)
// What it does: A small coloured status label (paid, denied, overdue and so on).
import type { ReactNode } from "react";

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger" | "pending";

const tones: Record<StatusTone, string> = {
  neutral: "bg-slate-500/10 text-slate-700 ring-slate-500/20 dark:text-slate-300",
  info: "bg-brand-blue/10 text-blue-700 ring-brand-blue/25 dark:text-blue-300",
  success: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/25 dark:text-emerald-300",
  warning: "bg-amber-500/12 text-amber-800 ring-amber-500/30 dark:text-amber-300",
  danger: "bg-red-500/10 text-red-700 ring-red-500/25 dark:text-red-300",
  pending: "bg-violet-500/10 text-violet-700 ring-violet-500/25 dark:text-violet-300",
};

/**
 * Status chip for claims, payments, appointments and verification. Always pass a
 * text label; color is never the only signal.
 */
export default function StatusBadge({ tone = "neutral", children }: { tone?: StatusTone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${tones[tone]}`}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}
