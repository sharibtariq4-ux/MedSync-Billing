// API › AI assistant › ai · helper · used by: all portals (MedBot)
// What it does: MedBot settings: who may use it, and why it may be unavailable.
import { UserRole } from "@prisma/client";

/** Organization-level MedBot settings, stored in Organization.aiSettings. */
export type AiSettings = { enabled: boolean; roles: UserRole[] };

export const DEFAULT_AI_SETTINGS: AiSettings = { enabled: true, roles: Object.values(UserRole) };

/** Reads stored settings, falling back to defaults for anything missing or malformed. */
export function parseAiSettings(value: unknown): AiSettings {
  const stored = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const roles = Array.isArray(stored.roles)
    ? Object.values(UserRole).filter((role) => (stored.roles as unknown[]).includes(role))
    : DEFAULT_AI_SETTINGS.roles;
  return { enabled: typeof stored.enabled === "boolean" ? stored.enabled : DEFAULT_AI_SETTINGS.enabled, roles };
}

/** Why MedBot can't answer right now; null when it can. */
export type AiUnavailableReason = "NOT_CONFIGURED" | "NOT_SANDBOX" | "DISABLED" | "ROLE_DISABLED" | "PLAN_ENDED";

export const AI_UNAVAILABLE_MESSAGES: Record<AiUnavailableReason, string> = {
  NOT_CONFIGURED: "MedBot isn't connected to an AI provider yet. An administrator needs to add the server's API key.",
  NOT_SANDBOX:
    "MedBot only works with demo data until the practice has a business associate agreement with the AI provider. This organization holds real records, so MedBot is off.",
  DISABLED: "An administrator has turned MedBot off for this organization.",
  ROLE_DISABLED: "An administrator has turned MedBot off for your role.",
  PLAN_ENDED: "The free trial or plan has ended, so MedBot is off. Everything else still works.",
};

/** Server-side AI configuration. The API key never leaves the server. */
export function aiEnvironment() {
  return {
    /**
     * "free" answers on this server: no cost, and nothing is sent anywhere. Claude chat runs
     * only with AI_ENGINE=claude, so a saved key alone never sends chats outside or costs money.
     */
    engine: process.env.AI_ENGINE?.trim().toLowerCase() === "claude" ? ("claude" as const) : ("free" as const),
    apiKey: process.env.ANTHROPIC_API_KEY?.trim() || null,
    model: process.env.AI_MODEL?.trim() || "claude-opus-5-5",
    /** Set only once a business associate agreement with the AI provider is signed. */
    baaInPlace: process.env.AI_BAA_IN_PLACE === "true",
  };
}
