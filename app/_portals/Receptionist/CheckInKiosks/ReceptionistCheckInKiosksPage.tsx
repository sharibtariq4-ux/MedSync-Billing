// Receptionist portal › Check In Kiosks · route /dashboard/kiosks
// Page: Set up waiting-room tablets where patients check themselves in.
"use client";

import { useEffect, useState } from "react";
import { Copy, Tablet } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import EmptyState from "@/app/components/ui/EmptyState";
import TextField from "@/app/components/ui/TextField";
import { formatDateTime } from "@/app/lib/labels";
import { createKiosk, listKiosks, revokeKiosk, type KioskDevice } from "@/app/lib/scheduling-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/** Set up waiting-room tablets where patients check themselves in. */
export default function KiosksPage() {
  const [kiosks, setKiosks] = useState<KioskDevice[] | null>(null);
  const [name, setName] = useState("Waiting room tablet");
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listKiosks()
      .then((rows) => !cancelled && setKiosks(rows))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Kiosks could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function create() {
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      const created = await createKiosk(name.trim());
      setLink(`${window.location.origin}/kiosk#t=${created.token}`);
      setReload((value) => value + 1);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "The kiosk could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Front desk"
        title="Self check-in kiosks"
        description="Patients check in on a tablet in the waiting room with their last name and date of birth. The tablet only shows their first name, and the provider is told they've arrived."
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-[380px_minmax(0,1fr)]">
        <Card title="Set up a tablet">
          <div className="space-y-3 text-sm">
            <TextField label="Name" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
            <Button loading={busy} disabled={name.trim().length < 2} onClick={() => void create()}>Create kiosk link</Button>
            {link && (
              <Alert tone="warning" title="Open this link on the tablet now">
                <p className="break-all font-mono text-xs">{link}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => void copy()} icon={<Copy className="size-4" aria-hidden="true" />}>{copied ? "Copied" : "Copy"}</Button>
                </div>
                <p className="mt-2">It&apos;s shown only once. Anyone with the link can check patients in, so don&apos;t email it; remove the kiosk below if a tablet goes missing.</p>
              </Alert>
            )}
          </div>
        </Card>
        <Card title="Kiosks">
          {!kiosks ? <p className="text-sm text-ink-muted">Loading…</p> : !kiosks.length ? <EmptyState title="No kiosks yet" description="Create a link and open it on a tablet in kiosk or guided-access mode." /> : (
            <ul className="divide-y divide-line text-sm">
              {kiosks.map((kiosk) => (
                <li key={kiosk.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <span className="flex items-center gap-2 text-ink">
                    <Tablet className="size-4 text-ink-muted" aria-hidden="true" />
                    <span>
                      <span className="font-semibold">{kiosk.name}</span>
                      <span className="block text-xs text-ink-muted">Created {formatDateTime(kiosk.createdAt)} · {kiosk.lastUsedAt ? `last check-in ${formatDateTime(kiosk.lastUsedAt)}` : "not used yet"}</span>
                    </span>
                  </span>
                  <Button size="sm" variant="ghost" onClick={async () => { await revokeKiosk(kiosk.id).catch(() => undefined); setReload((value) => value + 1); }}>Remove</Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
