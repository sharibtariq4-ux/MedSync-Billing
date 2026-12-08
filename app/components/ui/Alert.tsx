// Website › shared component (components › ui)
// What it does: A coloured message box (info, success, warning or error).
import type { ReactNode } from "react";

type Tone = "info" | "success" | "warning" | "error";

const tones: Record<Tone, string> = {
  info: "border-brand-blue/25 bg-brand-blue/8 text-ink",
  success: "border-emerald-500/30 bg-emerald-500/10 text-ink",
  warning: "border-amber-500/35 bg-amber-500/10 text-ink",
  error: "border-red-500/30 bg-red-500/10 text-ink",
};

const marks: Record<Tone, string> = {
  info: "bg-brand-blue",
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  error: "bg-red-500",
};

export default function Alert({
  tone = "info",
  title,
  children,
  action,
}: {
  tone?: Tone;
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`flex gap-3 rounded-xl border px-4 py-3 text-sm leading-6 ${tones[tone]}`}
    >
      <span aria-hidden="true" className={`mt-2 size-2 shrink-0 rounded-full ${marks[tone]}`} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? "text-ink-muted" : ""}>{children}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  );
}
