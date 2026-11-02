"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import PreviewNotice, { previewKindFor } from "./PreviewNotice";

/** Page title area used inside the dashboard shell. */
export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
}: {
  title: string;
  description?: ReactNode;
  eyebrow?: string;
  actions?: ReactNode;
}) {
  const pathname = usePathname();
  const previewKind = previewKindFor(pathname);

  return (
    <header className="mb-6 sm:mb-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          {eyebrow && (
            <p className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-brand-blue">{eyebrow}</p>
          )}
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-[28px]">{title}</h1>
          {description && <p className="mt-1.5 max-w-3xl text-sm leading-6 text-ink-muted">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
      </div>
      {previewKind && (
        <div className="mt-4">
          <PreviewNotice kind={previewKind} />
        </div>
      )}
    </header>
  );
}

export default function WorkspacePage({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <PageHeader title={title} description={description} actions={actions} />
      {children}
    </>
  );
}
