// Shared by several portals › Account › Settings › AI · route /dashboard/settings/ai
// Page: The AI settings page. MedBot status, who in the organization can use it, and the user's conversation history.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import Toggle from "@/app/components/ui/Toggle";
import {
  deleteAllAiConversations,
  getAiSettings,
  getAiStatus,
  listAiConversations,
  updateAiSettings,
  type AiSettings,
  type AiStatus,
} from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDate } from "@/app/lib/labels";
import { useSaveState } from "@/app/lib/hooks/useSaveState";
import { ROLE_LABELS, type ApiRole } from "@/app/lib/roles";

const ROLES: ApiRole[] = ["ADMIN", "DOCTOR", "RECEPTIONIST", "BILLING_SPECIALIST", "PATIENT"];

const DATA_MODE: Record<AiStatus["dataMode"], { tone: "info" | "success" | "warning"; title: string; body: string }> = {
  LOCAL: {
    tone: "success",
    title: "Free, on your own server",
    body: "Chat answers are made on MedSync's own server. Questions and records aren't sent to an AI company, and messages cost nothing.",
  },
  SANDBOX: {
    tone: "info",
    title: "Demo data only",
    body: "This is a demo organization with sample records, so MedBot may read them. Real patient records stay off-limits until a business associate agreement (BAA) with the AI provider is in place.",
  },
  BAA: {
    tone: "success",
    title: "Real records allowed under an agreement",
    body: "The server is configured as having a business associate agreement with the AI provider, so MedBot may read this organization's records within each person's permissions.",
  },
  BLOCKED: {
    tone: "warning",
    title: "Off for real records",
    body: "This organization holds real records and no business associate agreement is configured, so MedBot is switched off. Nothing is sent to the AI provider.",
  },
};

export default function AiSettingsPage() {
  const { user } = useAuth();
  const isAdmin = user.role === "ADMIN";
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [conversationCount, setConversationCount] = useState<number | null>(null);
  const [error, setError] = useState("");
  const save = useSaveState("MedBot settings saved.");
  const clear = useSaveState();

  useEffect(() => {
    getAiStatus().then(setStatus).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "MedBot's status could not be loaded."));
    listAiConversations().then((list) => setConversationCount(list.length)).catch(() => setConversationCount(null));
    if (isAdmin) getAiSettings().then(setSettings).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "MedBot's settings could not be loaded."));
  }, [isAdmin]);

  const apply = async (change: { enabled?: boolean; roles?: ApiRole[] }) => {
    const updated = await save.run(() => updateAiSettings(change));
    if (updated) {
      setSettings(updated);
      getAiStatus().then(setStatus).catch(() => undefined);
    }
  };

  const clearHistory = async () => {
    if (!window.confirm("Delete all of your MedBot conversations? This can't be undone.")) return;
    const result = await clear.run(() => deleteAllAiConversations(), "Your conversations were deleted.");
    if (result) setConversationCount(0);
  };

  const mode = status ? DATA_MODE[status.dataMode] : null;

  return (
    <>
      {error && <Alert tone="error">{error}</Alert>}

      <Card title="MedBot status" description="MedBot is the assistant on the AI Chat page. It uses only what your role can open, and nothing changes until you confirm it.">
        {!status ? (
          <Spinner label="Loading status" />
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-ink">
              {status.available ? <span className="font-semibold text-emerald-600">Available to you.</span> : <span className="font-semibold text-amber-600">Unavailable.</span>}{" "}
              <span className="text-ink-muted">{status.message}</span>
            </p>
            {status.tools.length > 0 && (
              <div>
                <p className="text-sm font-semibold text-ink">What MedBot can look up for you</p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-muted">
                  {/* Some lookups share a label, such as two ways of reading the schedule. */}
                  {[...new Set(status.tools)].map((tool) => <li key={tool}>{tool}</li>)}
                </ul>
              </div>
            )}
            {mode && <Alert tone={mode.tone} title={mode.title}>{mode.body}</Alert>}
            <Link href="/dashboard/ai-chat" className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-blue hover:underline">
              Open AI Chat <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        )}
      </Card>

      {isAdmin && (
        <Card title="Organization" description="Who in your organization can use MedBot. Changes are recorded in the audit log.">
          {!settings ? (
            <Spinner label="Loading settings" />
          ) : (
            <div className="space-y-5">
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-ink-muted">AI provider connection</dt>
                  <dd className="font-semibold text-ink">{settings.engine === "free" ? "Not needed for chat" : settings.configured ? "Connected (API key set on the server)" : "Not configured"}</dd>
                </div>
                <div>
                  <dt className="text-ink-muted">Model</dt>
                  <dd className="font-semibold text-ink">{settings.model}</dd>
                </div>
              </dl>
              <div className="text-sm">
                <p className="font-semibold text-ink">Saved health information</p>
                {settings.knowledge.sources.length ? (
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink-muted">
                    {settings.knowledge.sources.map((row) => <li key={row.source}>{row.source}: {row.articles.toLocaleString("en-US")}{row.updatedAt ? `, saved ${formatDate(row.updatedAt)}` : ""}</li>)}
                  </ul>
                ) : (
                  <p className="mt-1 text-ink-muted">None yet. Run <code>npm run knowledge:import</code> in the backend folder.</p>
                )}
                <p className="mt-3 font-semibold text-ink">Live official sources</p>
                {settings.knowledge.live.length ? (
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink-muted">
                    {settings.knowledge.live.map((row) => <li key={row.source}>{row.publisher}: {row.resting ? "not answering, so skipped for a few minutes" : "on"}</li>)}
                  </ul>
                ) : (
                  <p className="mt-1 text-ink-muted">Off. Only the saved copy is used.</p>
                )}
                <p className="mt-1 text-xs text-ink-muted">Only a medical term such as &quot;asthma&quot; is sent to them, never a question, name or record.</p>
              </div>
              {settings.engine === "claude" && !settings.configured && (
                <Alert tone="info">Add ANTHROPIC_API_KEY to the API server&apos;s environment and restart it. The key stays on the server and never reaches browsers.</Alert>
              )}
              <Toggle
                label="Turn MedBot on for this organization"
                description="When off, nobody can start or continue a conversation. Existing conversations stay visible to their owners."
                checked={settings.enabled}
                disabled={save.saving}
                onChange={(enabled) => void apply({ enabled })}
              />
              <fieldset className="space-y-3" disabled={!settings.enabled || save.saving}>
                <legend className="mb-1 text-sm font-semibold text-ink">Roles that can use MedBot</legend>
                {ROLES.map((role) => (
                  <Toggle
                    key={role}
                    label={ROLE_LABELS[role]}
                    checked={settings.roles.includes(role)}
                    disabled={!settings.enabled || save.saving}
                    onChange={(checked) => void apply({ roles: checked ? [...settings.roles, role] : settings.roles.filter((value) => value !== role) })}
                  />
                ))}
              </fieldset>
              <p role={save.status === "error" ? "alert" : "status"} className="min-h-5 text-sm font-medium">
                {save.status === "saved" && <span className="text-emerald-600">{save.message}</span>}
                {save.status === "error" && <span className="text-red-600">{save.message}</span>}
              </p>
            </div>
          )}
        </Card>
      )}

      <Card title="Your conversation history" description="Your MedBot conversations are private to you. Administrators can see that MedBot was used (in the audit log), never what was said.">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink">
            {conversationCount === null ? "Loading…" : conversationCount === 0 ? "You have no saved conversations." : `You have ${conversationCount} saved conversation${conversationCount === 1 ? "" : "s"}.`}
          </p>
          <Button variant="danger" size="sm" onClick={() => void clearHistory()} disabled={!conversationCount} loading={clear.saving}>
            Delete all conversations
          </Button>
        </div>
        <p role={clear.status === "error" ? "alert" : "status"} className="mt-3 min-h-5 text-sm font-medium">
          {clear.status === "saved" && <span className="text-emerald-600">{clear.message}</span>}
          {clear.status === "error" && <span className="text-red-600">{clear.message}</span>}
        </p>
      </Card>
    </>
  );
}
