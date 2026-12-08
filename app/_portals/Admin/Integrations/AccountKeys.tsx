// Admin portal › Integrations
// Part of this tab: Enter, replace or remove the practice's own Stripe or Twilio keys.
"use client";

import { useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import TextField from "@/app/components/ui/TextField";
import type { IntegrationStatus } from "@/app/lib/api-client";
import { removeKeys, saveStripeKeys, saveTwilioKeys } from "@/app/lib/health-client";

type Provider = "stripe" | "twilio";
type Field = { key: string; label: string; secret?: boolean; optional?: boolean; hint?: string };
const FIELDS: Record<Provider, Field[]> = {
  stripe: [
    { key: "secretKey", label: "Secret or restricted key", secret: true, hint: "Starts with sk_test_, sk_live_, rk_test_ or rk_live_. Use test keys first." },
    { key: "webhookSecret", label: "Webhook signing secret", secret: true, hint: "Starts with whsec_. Stripe shows it after you add the webhook." },
  ],
  twilio: [
    { key: "accountSid", label: "Account SID" },
    { key: "authToken", label: "Auth token", secret: true },
    { key: "messagingServiceSid", label: "Messaging service SID", optional: true, hint: "Recommended. Starts with MG." },
    { key: "fromNumber", label: "From number", optional: true, hint: "Only if you don't use a messaging service, like +15185550142." },
  ],
};

/** Enter, replace or remove the practice's own Stripe or Twilio keys. Saved keys are never shown. */
export default function AccountKeys({ provider, keys, onChanged }: { provider: Provider; keys: NonNullable<IntegrationStatus["keys"]>; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = provider === "stripe" ? "Stripe" : "Twilio";
  const own = keys.source === "PRACTICE" || keys.unreadable;

  function close() {
    setEditing(false);
    setConfirming(false);
    setForm({});
    setError("");
  }

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
      close();
      await onChanged();
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "The keys couldn't be saved.");
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const value = (key: string) => (form[key] ?? "").trim();
    return provider === "stripe"
      ? saveStripeKeys({ secretKey: value("secretKey"), webhookSecret: value("webhookSecret") })
      : saveTwilioKeys({ accountSid: value("accountSid"), authToken: value("authToken"), messagingServiceSid: value("messagingServiceSid"), fromNumber: value("fromNumber") });
  }

  return (
    <div className="mt-4 space-y-3 text-sm">
      <p className="text-ink">
        {keys.source === "PRACTICE" ? "Using this practice's own keys." : keys.source === "SERVER" ? "Using the server's keys." : "No keys are in use."}
      </p>
      <div>
        <p className="text-xs font-semibold text-ink-muted">Webhook address for this practice&apos;s own {name} account</p>
        <p className="mt-1 break-all rounded-lg bg-surface-muted px-3 py-2 font-mono text-xs text-ink">{keys.webhookUrl}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>{own ? "Replace keys" : "Add this practice's keys"}</Button>
        {own && <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>Remove keys</Button>}
      </div>
      {editing && (
        <Dialog
          open
          title={`${name} keys`}
          description="They're stored encrypted on the server and can't be viewed again."
          onClose={close}
          footer={
            <>
              <Button variant="ghost" onClick={close}>Cancel</Button>
              <Button loading={busy} disabled={FIELDS[provider].some((field) => !field.optional && !form[field.key]?.trim())} onClick={() => void run(save)}>Save keys</Button>
            </>
          }
        >
          <div className="space-y-4">
            {error && <Alert tone="error">{error}</Alert>}
            {FIELDS[provider].map((field) => (
              <TextField
                key={field.key}
                label={field.label}
                hint={field.hint}
                required={!field.optional}
                type={field.secret ? "password" : "text"}
                autoComplete={field.secret ? "new-password" : "off"}
                maxLength={300}
                value={form[field.key] ?? ""}
                onChange={(event) => setForm({ ...form, [field.key]: event.target.value })}
              />
            ))}
          </div>
        </Dialog>
      )}
      {confirming && (
        <Dialog
          open
          size="sm"
          title={`Remove ${name} keys?`}
          description={provider === "stripe"
            ? "Stripe can no longer tell MedSync about payments, refunds or chargebacks in that account. Remove the keys only when none are still expected."
            : "MedSync can no longer send texts from that account or record STOP replies to it."}
          onClose={close}
          footer={
            <>
              <Button variant="ghost" onClick={close}>Keep keys</Button>
              <Button variant="danger" loading={busy} onClick={() => void run(() => removeKeys(provider))}>Remove keys</Button>
            </>
          }
        >
          {error && <Alert tone="error">{error}</Alert>}
        </Dialog>
      )}
    </div>
  );
}
