// Website › shared logic (lib)
// What it does: Builds each portal's left menu from the portal menu files and decides which pages a role may open.
import { Building2, Hospital, ScrollText, Settings, UserRound, type LucideIcon } from "lucide-react";
import { ADMIN_MENU } from "@/app/_portals/Admin/AdminPortal";
import { BILLER_MENU } from "@/app/_portals/Biller/BillerPortal";
import { DOCTOR_MENU } from "@/app/_portals/Doctor/DoctorPortal";
import { PATIENT_MENU } from "@/app/_portals/Patient/PatientPortal";
import { RECEPTIONIST_MENU } from "@/app/_portals/Receptionist/ReceptionistPortal";
import { ADMIN_PANEL, AI_CHAT, CHAT, LOGIN_ACTIVITY, PATIENT_QR } from "@/app/_portals/Shared/SharedNavItems";
import type { CurrentUser, Feature } from "./api-client";
import { workspaceForRole, type WorkspaceRole } from "./roles";

/**
 * ready:   connected to the API.
 * preview: page exists but keeps its data in this browser only.
 * planned: not built yet. Opens a roadmap page describing it; never presented as working.
 */
export type ModuleStatus = "ready" | "preview" | "planned";

export type NavItem = {
  label: string;
  href?: string;
  icon: LucideIcon;
  status: ModuleStatus;
  /** Stage in which a planned module is scheduled. */
  plannedStage?: number;
  /** A plan feature this page needs. Without it the item shows a lock and "Upgrade your plan". */
  feature?: Feature;
  /** Shows a count of new items, e.g. unread sign-ins. */
  badge?: "login-activity";
};

export type NavSection = {
  title: string;
  items: NavItem[];
  /** Part of the billing work. A solo doctor who also bills gets every billing section of the Biller menu in place of their own. */
  billing?: boolean;
};

function navForRole(role: WorkspaceRole): NavSection[] {
  // Each portal's menu is defined in its main file: app/_portals/<Portal>/<Portal>Portal.ts.
  const menus: Record<WorkspaceRole, NavSection[]> = { admin: ADMIN_MENU, billing: BILLER_MENU, doctor: DOCTOR_MENU, receptionist: RECEPTIONIST_MENU, patient: PATIENT_MENU };
  // A fresh copy, because navigationFor() rearranges the sections for a solo doctor.
  return menus[role].map((section) => ({ ...section, items: [...section.items] }));
}

const ACCOUNT_SECTION: NavSection = {
  title: "Account",
  items: [
    { label: "My Hospitals", href: "/dashboard/hospitals", icon: Hospital, status: "ready" },
    { label: "My Profile", href: "/dashboard/profile", icon: UserRound, status: "ready" },
    { label: "Settings", href: "/dashboard/settings", icon: Settings, status: "ready" },
  ],
};

/**
 * A solo doctor is the whole practice: they do the billing too, and they are the account's
 * administrator, so they can also open the billing and admin pages. (The API gives them the
 * same permissions.)
 */
function workspacesFor(user: CurrentUser): WorkspaceRole[] {
  const own = workspaceForRole(user.role);
  return own === "doctor" && user.organization.accountType === "SOLO_DOCTOR" ? [own, "billing", "admin"] : [own];
}

/** The admin pages a solo doctor needs: their account, its people and its records. */
const SOLO_ADMIN_SECTION: NavSection = {
  title: "Administration",
  items: [
    ADMIN_PANEL,
    PATIENT_QR,
    { label: "Hospital Settings", href: "/dashboard/admin/organization", icon: Building2, status: "ready" },
    LOGIN_ACTIVITY,
    { label: "Audit Logs", href: "/dashboard/admin/audit-logs", icon: ScrollText, status: "ready" },
  ],
};

export function navigationFor(user: CurrentUser): NavSection[] {
  // The Super Admin's own workspace has no patients. They open a hospital to work inside it.
  // (Sign-in opens their hospital first, with the full admin menu.)
  if (user.organization.accountType === "PLATFORM") return [{ title: "Workspace", items: [ADMIN_PANEL, LOGIN_ACTIVITY, CHAT, AI_CHAT] }, ACCOUNT_SECTION];
  const [own, also, admin] = workspacesFor(user);
  const sections = navForRole(own);
  if (also) {
    // The doctor menu already has Coding. The rest of the billing menu replaces that section.
    const billing = navForRole(also).filter((section) => section.billing);
    const at = sections.findIndex((section) => section.billing);
    sections.splice(at < 0 ? sections.length : at, at < 0 ? 0 : 1, ...billing);
  }
  if (admin) sections.push(SOLO_ADMIN_SECTION);
  return [...sections, ACCOUNT_SECTION];
}

export const WORKSPACE_LABELS: Record<WorkspaceRole, string> = {
  admin: "Administration",
  billing: "Billing & Coding",
  doctor: "Clinical",
  receptionist: "Front Desk",
  patient: "Patient Portal",
};

/* ---------- Route access ---------- */

function under(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

const STAFF: WorkspaceRole[] = ["admin", "billing", "doctor", "receptionist"];

/**
 * Which workspaces may open a route. Navigation only: the API enforces the
 * same boundaries (and record-level rules) on every request.
 */
const ROUTE_RULES: Array<{ match: (pathname: string) => boolean; allow: WorkspaceRole[] }> = [
  { match: (p) => under(p, "/dashboard/patients/import"), allow: ["admin", "receptionist", "billing"] },
  { match: (p) => /^\/dashboard\/patients\/[^/]+\/chart(\/|$)/.test(p), allow: ["doctor", "billing"] },
  { match: (p) => /^\/dashboard\/patients\/[^/]+\/print(\/|$)/.test(p), allow: STAFF },
  { match: (p) => under(p, "/dashboard/queue"), allow: ["admin", "receptionist", "doctor"] },
  { match: (p) => /^\/dashboard\/patients\/[^/]+\/photos(\/|$)/.test(p), allow: ["doctor"] },
  { match: (p) => /^\/dashboard\/patients\/[^/]+\/letters(\/|$)/.test(p), allow: ["doctor"] },
  { match: (p) => /^\/dashboard\/patients\/[^/]+\/record(\/|$)/.test(p), allow: ["doctor"] },
  { match: (p) => /^\/dashboard\/patients\/[^/]+\/disclosures(\/|$)/.test(p), allow: STAFF },
  { match: (p) => under(p, "/dashboard/letters"), allow: ["doctor"] },
  // A patient may open only their own summary page (the API checks it is theirs).
  // The tabs under it (care plan, documents, ledger, wallet...) are staff tools.
  { match: (p) => /^\/dashboard\/patients\/[^/]+\/?$/.test(p), allow: [...STAFF, "patient"] },
  { match: (p) => p.startsWith("/dashboard/patients/"), allow: STAFF },
  { match: (p) => p === "/dashboard/patients", allow: STAFF },
  { match: (p) => under(p, "/dashboard/work"), allow: STAFF },
  { match: (p) => under(p, "/dashboard/billing/denials/insights"), allow: ["billing", "admin"] },
  { match: (p) => under(p, "/dashboard/admin"), allow: ["admin"] },
  { match: (p) => under(p, "/dashboard/billing"), allow: ["billing"] },
  { match: (p) => under(p, "/dashboard/doctor"), allow: ["doctor"] },
  { match: (p) => under(p, "/dashboard/receptionist"), allow: ["receptionist"] },
  { match: (p) => under(p, "/dashboard/patient"), allow: ["patient"] },
  { match: (p) => under(p, "/dashboard/patient-qr"), allow: ["admin", "receptionist"] },
  { match: (p) => under(p, "/dashboard/patient-requests"), allow: ["admin", "receptionist"] },
  { match: (p) => under(p, "/dashboard/providers"), allow: ["admin", "receptionist", "doctor"] },
  { match: (p) => under(p, "/dashboard/encounters"), allow: ["doctor", "billing"] },
  { match: (p) => under(p, "/dashboard/settings/billing"), allow: ["admin", "billing"] },
  { match: (p) => under(p, "/dashboard/messages"), allow: ["patient", "receptionist", "doctor", "billing"] },
  { match: (p) => under(p, "/dashboard/eligibility"), allow: ["admin", "receptionist", "billing"] },
  { match: (p) => under(p, "/dashboard/coding"), allow: ["doctor", "billing"] },
  { match: (p) => under(p, "/dashboard/follow-ups"), allow: ["admin", "receptionist", "doctor"] },
  { match: (p) => under(p, "/dashboard/appointments"), allow: ["admin", "receptionist", "doctor", "patient"] },
  { match: (p) => under(p, "/dashboard/forms"), allow: ["admin", "receptionist", "doctor"] },
  { match: (p) => under(p, "/dashboard/waitlist"), allow: ["admin", "receptionist", "doctor"] },
  { match: (p) => under(p, "/dashboard/reviews"), allow: ["admin"] },
  { match: (p) => under(p, "/dashboard/note-templates"), allow: ["doctor"] },
  { match: (p) => under(p, "/dashboard/phrases"), allow: ["doctor"] },
  { match: (p) => under(p, "/dashboard/timesheet"), allow: STAFF },
  { match: (p) => under(p, "/dashboard/staff-schedule"), allow: STAFF },
  { match: (p) => under(p, "/dashboard/sales"), allow: ["admin", "receptionist", "billing"] },
  { match: (p) => under(p, "/dashboard/catalog"), allow: ["admin", "receptionist", "billing"] },
  { match: (p) => under(p, "/dashboard/receipts"), allow: ["admin", "receptionist", "billing"] },
  { match: (p) => under(p, "/dashboard/kiosks"), allow: ["admin", "receptionist"] },
  { match: (p) => under(p, "/dashboard/classes"), allow: ["admin", "receptionist", "doctor"] },
  { match: (p) => under(p, "/dashboard/location-report"), allow: ["admin", "doctor"] },
  { match: (p) => under(p, "/dashboard/tasks"), allow: STAFF },
  { match: (p) => under(p, "/dashboard/cases"), allow: STAFF },
  { match: (p) => under(p, "/dashboard/custom-reports"), allow: ["admin", "billing"] },
  { match: (p) => under(p, "/dashboard/growth"), allow: ["admin", "doctor"] },
];

export function canAccessRoute(pathname: string, user: CurrentUser): boolean {
  const rule = ROUTE_RULES.find((candidate) => candidate.match(pathname));
  return !rule || workspacesFor(user).some((workspace) => rule.allow.includes(workspace));
}

/** The nav item for the current page (longest matching href), for breadcrumbs. */
export function findActiveItem(
  sections: NavSection[],
  pathname: string,
): { section: NavSection; item: NavItem } | null {
  let best: { section: NavSection; item: NavItem } | null = null;
  for (const section of sections) {
    for (const item of section.items) {
      if (!item.href || !under(pathname, item.href)) continue;
      if (!best || item.href.length > (best.item.href?.length ?? 0)) best = { section, item };
    }
  }
  return best;
}
