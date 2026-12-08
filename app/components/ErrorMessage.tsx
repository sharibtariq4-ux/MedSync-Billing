// Website › shared component (components)
// What it does: A short error line under a form.
"use client";

import Link from "next/link";
import { useEffect } from "react";
import Button from "./ui/Button";

/** Shown by error.tsx files when a page fails. Never shows the technical message. */
export default function ErrorMessage({ error, retry, home }: { error: unknown; retry: () => void; home: string }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  // Matches the server's log entry, so support can find the cause.
  const reference = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;

  return (
    <div role="alert" className="mx-auto my-16 max-w-lg rounded-2xl border border-line bg-surface p-8 text-center shadow-sm">
      <h1 className="text-xl font-bold text-ink">Something went wrong</h1>
      <p className="mt-2 text-sm leading-6 text-ink-muted">This page couldn&apos;t be shown. If you were saving something, check whether it was saved before trying again.</p>
      {reference && <p className="mt-2 text-xs text-ink-muted">Reference: {reference}</p>}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Button onClick={() => retry()}>Try again</Button>
        <Link href={home} className="text-sm font-semibold text-brand-blue hover:text-teal">Go to the main page</Link>
      </div>
    </div>
  );
}
