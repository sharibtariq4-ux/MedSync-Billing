// Website › shared component (components › ui)
// What it does: The standard card with a title, description and actions.
import type { HTMLAttributes, ReactNode } from "react";

export default function Card({
  title,
  description,
  actions,
  children,
  className = "",
  ...props
}: Omit<HTMLAttributes<HTMLElement>, "title"> & {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className={`medsync-card rounded-2xl border border-line bg-surface p-5 shadow-(--medsync-shadow) sm:p-6 ${className}`} {...props}>
      {(title || actions) && (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {title && <h2 className="text-base font-semibold text-ink">{title}</h2>}
            {description && <p className="mt-1 text-sm text-ink-muted">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}
