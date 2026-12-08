// Shared by several portals › shared parts
// Part of this tab: Loads the next page of a history list.
"use client";

import { useEffect, useRef, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";

/** Must match PAGE_SIZE in the API's common/paging.ts. */
const PAGE_SIZE = 200;

/**
 * Loads the next page of a history list. `rows` is everything loaded so far, in the
 * server's order. Give it a `key` made of the list's filters, so it starts again (and
 * ignores a late answer) when they change.
 */
export default function LoadOlder<T extends { id: string }>({ rows, load, onLoaded }: { rows: T[]; load: (after: string) => Promise<T[]>; onLoaded: (rows: T[]) => void }) {
  const [ended, setEnded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const last = rows.at(-1);
  if (ended || !last || rows.length < PAGE_SIZE) return null;

  async function more(after: string) {
    setBusy(true);
    setError("");
    try {
      const page = await load(after);
      if (!active.current) return;
      // A row that changed while paging can come back again; keep it once.
      const seen = new Set(rows.map((row) => row.id));
      onLoaded([...rows, ...page.filter((row) => !seen.has(row.id))]);
      setEnded(page.length < PAGE_SIZE);
    } catch (loadError) {
      if (active.current) setError(loadError instanceof Error ? loadError.message : "Older entries couldn't be loaded.");
    } finally {
      if (active.current) setBusy(false);
    }
  }

  return (
    <div className="mt-4 space-y-3 text-center">
      {error && <Alert tone="error">{error}</Alert>}
      <Button size="sm" variant="secondary" loading={busy} onClick={() => void more(last.id)}>Load older</Button>
      <p className="text-xs text-ink-muted">Showing {rows.length.toLocaleString("en-US")}</p>
    </div>
  );
}
