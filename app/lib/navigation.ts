import {
  Activity,
  BarChart3,
  Building2,
  CalendarClock,
  CalendarDays,
  Clock,
  ClipboardList,
  CreditCard,
  FileCode2,
  FileText,
  FolderHeart,
  Landmark,
  LayoutDashboard,
  MessageSquare,
  Plug,
  Receipt,
  Scale,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Settings,
  UserCog,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { CurrentUser } from "./api-client";
import { plannedPath } from "./planned-modules";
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
};

export type NavSection = { title: string; items: NavItem[] };

const AI_CHAT: NavItem = { label: "AI Chat", href: "/dashboard/ai-chat", icon: Sparkles, status: "planned", plannedStage: 7 };

function navForRole(role: WorkspaceRole, user: CurrentUser): NavSection[] {
  switch (role) {
    case "admin":
      return [
        {
          title: "Workspace",
          items: [
            { label: "Overview", href: "/dashboard/admin", icon: LayoutDashboard, status: "ready" },
            { label: "Patients", href: "/dashboard/patients", icon: Users, status: "ready" },
            { label: "Appointments", href: "/dashboard/appointments", icon: CalendarDays, status: "ready" },
            { label: "Providers", href: "/dashboard/providers", icon: Stethoscope, status: "ready" },
            { label: "Follow-ups", href: "/dashboard/follow-ups", icon: CalendarClock, status: "ready" },
          ],
        },
        {
          title: "Revenue Cycle",
          items: [
            { label: "Financial Reports", href: "/dashboard/admin/reports", icon: BarChart3, status: "preview" },
          ],
        },
        { title: "Intelligence", items: [AI_CHAT] },
        {
          title: "Administration",
          items: [
            { label: "User Management", href: "/dashboard/admin/users", icon: UserCog, status: "ready" },
            { label: "Organization Settings", href: "/dashboard/admin/organization", icon: Building2, status: "ready" },
            { label: "Audit Logs", href: "/dashboard/admin/audit-logs", icon: ScrollText, status: "ready" },
            { label: "Integrations", href: plannedPath("integrations"), icon: Plug, status: "planned", plannedStage: 8 },
            { label: "System Monitoring", href: plannedPath("system-monitoring"), icon: Activity, status: "planned", plannedStage: 8 },
          ],
        },
      ];

    case "billing":
      return [
        {
          title: "Workspace",
          items: [
            { label: "Overview", href: "/dashboard/billing", icon: LayoutDashboard, status: "ready" },
            { label: "Patients", href: "/dashboard/patients", icon: Users, status: "ready" },
          ],
        },
        {
          title: "Revenue Cycle",
          items: [
            { label: "Medical Coding", href: "/dashboard/coding", icon: FileCode2, status: "ready" },
            { label: "Charge Entry", href: "/dashboard/billing/charges", icon: ClipboardList, status: "ready" },
            { label: "Claims", href: "/dashboard/billing/claims", icon: FileText, status: "ready" },
            { label: "Rejections & Denials", href: "/dashboard/billing/denials", icon: ShieldAlert, status: "ready" },
            { label: "Payments & Remittances", href: "/dashboard/billing/payments", icon: Wallet, status: "ready" },
            { label: "Patient Invoices", href: plannedPath("patient-invoices"), icon: Receipt, status: "planned", plannedStage: 6 },
            { label: "Accounts Receivable", href: "/dashboard/billing/receivables", icon: Landmark, status: "ready" },
            { label: "Reconciliation", href: plannedPath("reconciliation"), icon: Scale, status: "planned", plannedStage: 6 },
            { label: "Reports", href: "/dashboard/billing/reports", icon: BarChart3, status: "planned", plannedStage: 6 },
          ],
        },
        { title: "Intelligence", items: [AI_CHAT] },
      ];

    case "doctor":
      return [
        {
          title: "Workspace",
          items: [
            { label: "Overview", href: "/dashboard/doctor", icon: LayoutDashboard, status: "ready" },
            { label: "Appointments", href: "/dashboard/appointments", icon: CalendarDays, status: "ready" },
            { label: "My Schedule", href: "/dashboard/providers", icon: Clock, status: "ready" },
            { label: "Patients", href: "/dashboard/patients", icon: Users, status: "ready" },
            { label: "Encounters & Notes", href: "/dashboard/encounters", icon: ClipboardList, status: "ready" },
            { label: "Follow-ups", href: "/dashboard/follow-ups", icon: CalendarClock, status: "ready" },
          ],
        },
        {
          title: "Revenue Cycle",
          items: [{ label: "Coding Review", href: "/dashboard/coding", icon: FileCode2, status: "ready" }],
        },
        { title: "Intelligence", items: [AI_CHAT] },
      ];

    case "receptionist":
      return [
        {
          title: "Workspace",
          items: [
            { label: "Overview", href: "/dashboard/receptionist", icon: LayoutDashboard, status: "ready" },
            { label: "Patients", href: "/dashboard/patients", icon: Users, status: "ready" },
            { label: "Appointments", href: "/dashboard/appointments", icon: CalendarDays, status: "ready" },
            { label: "Provider Availability", href: "/dashboard/providers", icon: Stethoscope, status: "ready" },
            { label: "Follow-ups", href: "/dashboard/follow-ups", icon: CalendarClock, status: "ready" },
            { label: "Insurance & Eligibility", href: plannedPath("insurance-eligibility"), icon: ShieldCheck, status: "planned", plannedStage: 8 },
          ],
        },
        { title: "Intelligence", items: [AI_CHAT] },
      ];

    case "patient":
      return [
        {
          title: "My Care",
          items: [
            { label: "Overview", href: "/dashboard/patient", icon: LayoutDashboard, status: "ready" },
            { label: "Appointments", href: "/dashboard/appointments", icon: CalendarDays, status: "ready" },
            user.patientId
              ? { label: "My Health Record", href: `/dashboard/patients/${user.patientId}`, icon: FolderHeart, status: "ready" }
              : { label: "My Health Record", href: plannedPath("health-record"), icon: FolderHeart, status: "planned", plannedStage: 5 },
            { label: "Messages", href: plannedPath("messages"), icon: MessageSquare, status: "planned", plannedStage: 7 },
          ],
        },
        {
          title: "Billing",
          items: [{ label: "Statements & Payments", href: plannedPath("statements"), icon: CreditCard, status: "planned", plannedStage: 6 }],
        },
        { title: "Intelligence", items: [AI_CHAT] },
      ];
  }
}

const ACCOUNT_SECTION: NavSection = {
  title: "Account",
  items: [
    { label: "My Profile", href: "/dashboard/profile", icon: UserRound, status: "ready" },
    { label: "Settings", href: "/dashboard/settings", icon: Settings, status: "ready" },
  ],
};

export function navigationFor(user: CurrentUser): NavSection[] {
  return [...navForRole(workspaceForRole(user.role), user), ACCOUNT_SECTION];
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
  { match: (p) => p.startsWith("/dashboard/patients/"), allow: [...STAFF, "patient"] },
  { match: (p) => p === "/dashboard/patients", allow: STAFF },
  { match: (p) => under(p, "/dashboard/admin"), allow: ["admin"] },
  { match: (p) => under(p, "/dashboard/billing"), allow: ["billing"] },
  { match: (p) => under(p, "/dashboard/doctor"), allow: ["doctor"] },
  { match: (p) => under(p, "/dashboard/receptionist"), allow: ["receptionist"] },
  { match: (p) => under(p, "/dashboard/patient"), allow: ["patient"] },
  { match: (p) => under(p, "/dashboard/providers"), allow: ["admin", "receptionist", "doctor"] },
  { match: (p) => under(p, "/dashboard/encounters"), allow: ["doctor", "billing"] },
  { match: (p) => under(p, "/dashboard/settings/billing"), allow: ["admin", "billing"] },
  { match: (p) => under(p, "/dashboard/coding"), allow: ["doctor", "billing"] },
  { match: (p) => under(p, "/dashboard/follow-ups"), allow: ["admin", "receptionist", "doctor"] },
  { match: (p) => under(p, "/dashboard/appointments"), allow: ["admin", "receptionist", "doctor", "patient"] },
];

export function canAccessRoute(pathname: string, user: CurrentUser): boolean {
  const rule = ROUTE_RULES.find((candidate) => candidate.match(pathname));
  return !rule || rule.allow.includes(workspaceForRole(user.role));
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
