// Admin portal › User Management
// Part of this tab: One shared key that lets people with a new ID sign in the first time.
"use client";

import { useEffect, useState, type SubmitEvent } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { createStarterKey, listStarterKeys, revokeStarterKey, type StarterKey } from "@/app/lib/api-client";
import { copyText } from "@/app/lib/clipboard";
import { formatDate, formatDateTime } from "@/app/lib/labels";

/**
 * One shared key that lets people with a new ID sign in the first time. They must choose their
 * own password straight away, after which the key no longer opens their account.
 */
export default function StarterKeysCard() {
  const [keys, setKeys] = useState<StarterKey[] | null>(null);
  const [firstSignIns, setFirstSignIns] = useState(0);
  const [error, setError] = useState("");
  const [making, setMaking] = useState(false);
  const [shown, setShown] = useState<{ label: string; key: string } | null>(null);
  const [turningOff, setTurningOff] = useState<StarterKey | null>(null);

  async function load() {
    try {
      const result = await listStarterKeys();
      setKeys(result.keys);
      setFirstSignIns(result.firstSignIns);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Starter keys could not be loaded.");
    }
  }

  useEffect(() => {
    let cancelled = false;
    listStarterKeys()
      .then((result) => {
        if (cancelled) return;
        setKeys(result.keys);
        setFirstSignIns(result.firstSignIns);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Starter keys could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const active = keys?.filter((key) => !key.revokedAt) ?? [];

  return (
    <section className="mb-6 rounded-2xl border border-line bg-surface p-5 shadow-(--medsync-shadow)" aria-labelledby="starter-keys-title">
      <div className="flex flex-wrap items-start gap-4">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-blue/10 text-brand-blue">
          <KeyRound className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="starter-keys-title" className="text-base font-semibold text-ink">Starter keys</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-ink-muted">
            Make one key and share it with everyone you gave a new ID to (staff IDs from the Admin Panel, or a patient&apos;s
            PAT- number). They sign in once with <strong className="text-ink">their ID + this key</strong>, then must choose their own
            password. After that the key no longer opens their account.
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {active.length} active · {firstSignIns} first sign-in{firstSignIns === 1 ? "" : "s"} so far
          </p>
        </div>
        <Button icon={<KeyRound className="size-4" aria-hidden="true" />} onClick={() => setMaking(true)} disabled={!keys || active.length >= 5}>
          {active.length ? "Make another key" : "Make a key"}
        </Button>
      </div>

      {error && <div className="mt-4"><Alert tone="error">{error}</Alert></div>}

      {keys && keys.length > 0 && (
        <ul className="mt-4 divide-y divide-line rounded-xl border border-line">
          {keys.map((key) => (
            <li key={key.id} className={`flex flex-wrap items-center gap-3 px-4 py-3 text-sm ${key.revokedAt ? "opacity-60" : ""}`}>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">{key.label}</p>
                <p className="text-xs text-ink-muted">
                  Made {formatDate(key.createdAt)} · {key.lastUsedAt ? `last used ${formatDateTime(key.lastUsedAt)}` : "not used yet"}
                  {key.revokedAt ? ` · turned off ${formatDate(key.revokedAt)}` : ""}
                </p>
              </div>
              {key.revokedAt ? <StatusBadge tone="neutral">Off</StatusBadge> : <StatusBadge tone="success">Working</StatusBadge>}
              {!key.revokedAt && (
                <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setTurningOff(key)}>Turn off</Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {keys && !keys.length && (
        <p className="mt-4 rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-ink-muted">
          No key yet. Make one to let people with new IDs sign in the first time.
        </p>
      )}

      {making && (
        <MakeKeyDialog
          onClose={() => setMaking(false)}
          onMade={(made) => {
            setMaking(false);
            setShown(made);
            void load();
          }}
        />
      )}
      {shown && <ShowKeyDialog label={shown.label} value={shown.key} onClose={() => setShown(null)} />}
      {turningOff && (
        <Dialog
          open
          size="sm"
          title={`Turn off “${turningOff.label}”?`}
          onClose={() => setTurningOff(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setTurningOff(null)}>Cancel</Button>
              <Button
                variant="danger"
                onClick={() => {
                  const key = turningOff;
                  setTurningOff(null);
                  void revokeStarterKey(key.id)
                    .then(load)
                    .catch((revokeError: unknown) => setError(revokeError instanceof Error ? revokeError.message : "The key could not be turned off."));
                }}
              >
                Turn off
              </Button>
            </>
          }
        >
          <p className="text-sm leading-6 text-ink-muted">
            Nobody can use it for a first sign-in any more. People who already chose their own password are not affected.
          </p>
        </Dialog>
      )}
    </section>
  );
}

function MakeKeyDialog({ onClose, onMade }: { onClose: () => void; onMade: (made: { label: string; key: string }) => void }) {
  const [label, setLabel] = useState("");
  const [mode, setMode] = useState<"auto" | "own">("auto");
  const [own, setOwn] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const key = own.trim();
    if (mode === "own" && (key.length < 10 || !/[A-Za-z]/.test(key) || !/\d/.test(key))) {
      return setError("Your key needs at least 10 characters, with letters and numbers.");
    }
    setSaving(true);
    try {
      const made = await createStarterKey({ label: label.trim() || undefined, key: mode === "own" ? key : undefined });
      onMade({ label: made.label, key: made.key });
    } catch (makeError) {
      setError(makeError instanceof Error ? makeError.message : "The key could not be made.");
      setSaving(false);
    }
  }

  return (
    <Dialog open title="Make a starter key" description="One key is enough for everyone. Make another only if you need one." onClose={onClose}>
      <form noValidate onSubmit={submit} className="space-y-4">
        <TextField label="Name (optional)" placeholder="e.g. December patients" maxLength={60} value={label} onChange={(event) => setLabel(event.target.value)} />
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold text-ink">Key</legend>
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="radio" name="key-mode" checked={mode === "auto"} onChange={() => setMode("auto")} /> Make a strong key for me
          </label>
          <label className="mt-1 flex items-center gap-2 text-sm text-ink">
            <input type="radio" name="key-mode" checked={mode === "own"} onChange={() => setMode("own")} /> I&apos;ll type my own
          </label>
        </fieldset>
        {mode === "own" && (
          <input
            aria-label="Your key"
            className={`${fieldControlClass} font-mono`}
            dir="ltr"
            autoComplete="off"
            maxLength={64}
            value={own}
            onChange={(event) => setOwn(event.target.value)}
            placeholder="At least 10 letters and numbers"
          />
        )}
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" loading={saving} loadingLabel="Making…">Make key</Button>
        </div>
      </form>
    </Dialog>
  );
}

function ShowKeyDialog({ label, value, onClose }: { label: string; value: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog open title={`${label} is ready`} description="Copy it now. For safety it is shown only this once." onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}>
      <div className="flex gap-2">
        <input readOnly aria-label="Starter key" className={`${fieldControlClass} font-mono text-base`} dir="ltr" value={value} onFocus={(event) => event.target.select()} />
        <Button
          variant="secondary"
          icon={copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          onClick={() => void copyText(value).then(setCopied)}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <div className="mt-4">
        <Alert tone="info" title="How people use it">
          On the login page they type their ID (for example PAT-1001 or DOC-2001) and this key as the password. Then they
          choose their own password. Share the key only with people you gave an ID to, and turn it off when you no longer need it.
        </Alert>
      </div>
    </Dialog>
  );
}
