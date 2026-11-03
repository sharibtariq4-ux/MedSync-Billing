import type { WorkspaceRole } from "./roles";

/**
 * Modules that appear in navigation before they are built. Each opens an honest
 * "planned" page instead of a dead link: what it will do, what it depends on,
 * and where to go today.
 */
export type PlannedModule = {
  slug: string;
  title: string;
  summary: string;
  includes: string[];
  /** Outside services the module needs before it can work for real. */
  dependsOn?: string;
  /** Working pages to use in the meantime, filtered by the viewer's workspace. */
  related: Array<{ label: string; href: string; roles: WorkspaceRole[] }>;
};

const ALL: WorkspaceRole[] = ["admin", "billing", "doctor", "receptionist", "patient"];

const APPOINTMENTS = { label: "Appointments", href: "/dashboard/appointments", roles: ["admin", "doctor", "receptionist", "patient"] as WorkspaceRole[] };
const PROFILE = { label: "My Profile", href: "/dashboard/profile", roles: ALL };

export const PLANNED_MODULES: PlannedModule[] = [
  {
    slug: "health-record",
    title: "My Health Record",
    summary: "Your record appears here once your portal account is linked to your chart at the clinic.",
    includes: ["Your contact and insurance details", "Medical history, allergies and medications", "Visit history"],
    related: [APPOINTMENTS, PROFILE],
  },
  {
    slug: "ai-assistant-settings",
    title: "AI Assistant Settings",
    summary: "Control how MedBot works for you and your organization.",
    includes: ["Turn MedBot on or off", "Choose what it can help with", "Review conversation history"],
    related: [{ label: "AI Chat", href: "/dashboard/ai-chat", roles: ALL }, PROFILE],
  },
];

export function findPlannedModule(slug: string): PlannedModule | undefined {
  return PLANNED_MODULES.find((module) => module.slug === slug);
}

export function plannedPath(slug: string): string {
  return `/dashboard/roadmap/${slug}`;
}
