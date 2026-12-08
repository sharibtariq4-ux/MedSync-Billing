// Website › shared component (components › ui)
// What it does: The message shown when a list has nothing in it.
import type { ReactNode } from "react";
import Companion from "../companions/Companion";

export default function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-surface-muted px-6 py-10 text-center">
      <Companion size={72} className="mb-2 flex justify-center" />
      <p className="font-semibold text-ink">{title}</p>
      {description && <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-ink-muted">{description}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
