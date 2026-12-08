import {
  Activity,
  LogIn,
  TextQuote,
  BarChart3,
  ChartNoAxesColumn,
  Building2,
  CalendarClock,
  CalendarDays,
  Clock,
  ClipboardList,
  Database,
  CreditCard,
  FileCode2,
  FileText,
  FolderHeart,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  ListTodo,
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
  UserCheck,
  UserCog,
  UserRound,
  Workflow,
  Hospital,
  MessagesSquare,
  PanelsTopLeft,
  QrCode,
  Users,
  Wallet,
  type LucideIcon,
  BadgeCheck,
  MapPin,
  NotebookPen,
  Star,
  Target,
  Timer,
  Upload,
  ClipboardCheck,
  FileStack,
  Hourglass,
  CalendarRange,
  FileDown,
  Handshake,
  SearchCheck,
  ListChecks,
  Printer,
  Send,
  UsersRound,
  CalendarCog,
  MapPinned,
  ShoppingCart,
  Store,
  WalletCards,
  SlidersHorizontal,
  Tablet,
  SquareCheckBig,
  TableProperties,
  TrendingUp,
  ListOrdered,
  Video,
  CalendarX2,
  BookOpenText,
} from "lucide-react";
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

export type NavSection = { title: string; items: NavItem[] };

const MY_WORK: NavItem = { label: "My Work", href: "/dashboard/work", icon: ListTodo, status: "ready" };
const TASKS: NavItem = { label: "Tasks", href: "/dashboard/tasks", icon: SquareCheckBig, status: "ready" };
const CASES: NavItem = { label: "Cases", href: "/dashboard/cases", icon: FolderKanban, status: "ready" };
const CUSTOM_REPORTS: NavItem = { label: "Custom Reports", href: "/dashboard/custom-reports", icon: TableProperties, status: "ready" };
const CHAT: NavItem = { label: "Chat", href: "/dashboard/chat", icon: MessagesSquare, status: "ready" };
const DOCTORS: NavItem = { label: "Doctors", href: "/dashboard/doctors", icon: Stethoscope, status: "ready" };
const PATIENT_QR: NavItem = { label: "Patient QR Code", href: "/dashboard/patient-qr", icon: QrCode, status: "ready", feature: "QR_CODES" };
const ADMIN_PANEL: NavItem = { label: "Admin Panel", href: "/dashboard/admin/panel", icon: PanelsTopLeft, status: "ready" };
const AI_CHAT: NavItem = { label: "AI Chat", href: "/dashboard/ai-chat", icon: Sparkles, status: "ready" };
const LOGIN_ACTIVITY: NavItem = { label: "Login Activity", href: "/dashboard/admin/login-activity", icon: LogIn, status: "ready", feature: "LOGIN_ACTIVITY", badge: "login-activity" };
const QUEUE: NavItem = { label: "Waiting List (Queue)", href: "/dashboard/queue", icon: ListOrdered, status: "ready" };
const MEETINGS: NavItem = { label: "Online Meetings", href: "/dashboard/meetings", icon: Video, status: "ready" };
const TIME_OFF_REQUESTS: NavItem = { label: "Time-off Requests", href: "/dashboard/admin/time-off", icon: CalendarX2, status: "ready" };
const ICD10_LOOKUP: NavItem = { label: "ICD-10 Lookup", href: "/dashboard/coding/icd10", icon: BookOpenText, status: "ready" };

function navForRole(role: WorkspaceRole): NavSection[] {
  switch (role) {
    case "admin":
      return [
        {
          title: "Workspace",
          items: [
            ADMIN_PANEL,
            { label: "Overview", href: "/dashboard/admin", icon: LayoutDashboard, status: "ready" },
            CHAT,
            PATIENT_QR,
            MY_WORK,
            TASKS,
            CASES,
            { label: "Patients", href: "/dashboard/patients", icon: Users, status: "ready" },
            { label: "Appointments", href: "/dashboard/appointments", icon: CalendarDays, status: "ready" },
            { label: "Providers", href: "/dashboard/providers", icon: Stethoscope, status: "ready" },
            { label: "Follow-ups", href: "/dashboard/follow-ups", icon: CalendarClock, status: "ready" },
            QUEUE,
            MEETINGS,
            { label: "Waitlist", href: "/dashboard/waitlist", icon: Hourglass, status: "ready" },
            { label: "Classes", href: "/dashboard/classes", icon: UsersRound, status: "ready" },
            { label: "Forms", href: "/dashboard/forms", icon: ClipboardCheck, status: "ready" },
            { label: "Import Patients", href: "/dashboard/patients/import", icon: Upload, status: "ready" },
            { label: "Patient Ratings", href: "/dashboard/reviews", icon: Star, status: "ready" },
            { label: "Timesheet", href: "/dashboard/timesheet", icon: Timer, status: "ready" },
            { label: "Staff Schedule", href: "/dashboard/staff-schedule", icon: CalendarCog, status: "ready" },
            TIME_OFF_REQUESTS,
          ],
        },
        {
          title: "Revenue Cycle",
          items: [
            { label: "Reports", href: "/dashboard/admin/reports", icon: BarChart3, status: "ready" },
            CUSTOM_REPORTS,
            { label: "Practice Growth", href: "/dashboard/growth", icon: TrendingUp, status: "ready" },
            { label: "Point of Sale", href: "/dashboard/sales", icon: ShoppingCart, status: "ready" },
            { label: "Denial Insights", href: "/dashboard/billing/denials/insights", icon: ChartNoAxesColumn, status: "ready" },
            { label: "Location Report", href: "/dashboard/location-report", icon: MapPinned, status: "ready" },
          ],
        },
        { title: "Intelligence", items: [AI_CHAT] },
        {
          title: "Administration",
          items: [
            { label: "User Management", href: "/dashboard/admin/users", icon: UserCog, status: "ready" },
            { label: "Hospital Settings", href: "/dashboard/admin/organization", icon: Building2, status: "ready" },
            LOGIN_ACTIVITY,
            { label: "Locations & Rooms", href: "/dashboard/admin/locations", icon: MapPin, status: "ready" },
            { label: "Scheduling Rules", href: "/dashboard/admin/scheduling", icon: SlidersHorizontal, status: "ready" },
            { label: "Check-in Kiosks", href: "/dashboard/kiosks", icon: Tablet, status: "ready" },
            { label: "Products & Packages", href: "/dashboard/catalog", icon: Store, status: "ready" },
            { label: "Timesheets", href: "/dashboard/admin/timesheets", icon: Timer, status: "ready" },
            { label: "Audit Logs", href: "/dashboard/admin/audit-logs", icon: ScrollText, status: "ready" },
            { label: "Integrations", href: "/dashboard/admin/integrations", icon: Plug, status: "ready" },
            { label: "Automations", href: "/dashboard/admin/automations", icon: Workflow, status: "ready" },
            { label: "System Monitoring", href: "/dashboard/admin/system", icon: Activity, status: "ready" },
            { label: "Data Management", href: "/dashboard/admin/data", icon: Database, status: "ready" },
          ],
        },
      ];

    case "billing":
      return [
        {
          title: "Workspace",
          items: [
            { label: "Overview", href: "/dashboard/billing", icon: LayoutDashboard, status: "ready" },
            CHAT,
            { label: "Timesheet", href: "/dashboard/timesheet", icon: Timer, status: "ready" },
            { label: "Staff Schedule", href: "/dashboard/staff-schedule", icon: CalendarCog, status: "ready" },
            MY_WORK,
            TASKS,
            CASES,
            { label: "Patients", href: "/dashboard/patients", icon: Users, status: "ready" },
            { label: "Import Patients", href: "/dashboard/patients/import", icon: Upload, status: "ready" },
            { label: "Messages", href: "/dashboard/messages", icon: MessageSquare, status: "ready" },
          ],
        },
        {
          title: "Revenue Cycle",
          items: [
            { label: "Medical Coding", href: "/dashboard/coding", icon: FileCode2, status: "ready" },
            ICD10_LOOKUP,
            { label: "Charge Entry", href: "/dashboard/billing/charges", icon: ClipboardList, status: "ready" },
            { label: "Claims", href: "/dashboard/billing/claims", icon: FileText, status: "ready" },
            { label: "Electronic Claims (837P)", href: "/dashboard/billing/edi", icon: Send, status: "ready" },
            { label: "Prior Authorizations", href: "/dashboard/billing/prior-auths", icon: BadgeCheck, status: "ready" },
            { label: "Batch Eligibility (270)", href: "/dashboard/billing/eligibility-batch", icon: SearchCheck, status: "ready" },
            { label: "Rejections & Denials", href: "/dashboard/billing/denials", icon: ShieldAlert, status: "ready" },
            { label: "Denial Insights", href: "/dashboard/billing/denials/insights", icon: ChartNoAxesColumn, status: "ready" },
            { label: "Payments & Remittances", href: "/dashboard/billing/payments", icon: Wallet, status: "ready" },
            { label: "Clearinghouse Files", href: "/dashboard/billing/remittances", icon: FileDown, status: "ready" },
            { label: "Payment Plans", href: "/dashboard/billing/payment-plans", icon: CalendarRange, status: "ready" },
            { label: "Patient Invoices", href: "/dashboard/billing/invoices", icon: Receipt, status: "ready" },
            { label: "Point of Sale", href: "/dashboard/sales", icon: ShoppingCart, status: "ready" },
            { label: "Accounts Receivable", href: "/dashboard/billing/receivables", icon: Landmark, status: "ready" },
            { label: "Reconciliation", href: "/dashboard/billing/reconciliation", icon: Scale, status: "ready" },
            { label: "Reports", href: "/dashboard/billing/reports", icon: BarChart3, status: "ready" },
            CUSTOM_REPORTS,
          ],
        },
        {
          title: "Billing Tools",
          items: [
            { label: "Claim Rules", href: "/dashboard/billing/claim-rules", icon: ListChecks, status: "ready" },
            { label: "Payer Contracts", href: "/dashboard/billing/contracts", icon: Handshake, status: "ready" },
            { label: "Blank Superbill", href: "/dashboard/billing/superbill", icon: Printer, status: "ready" },
            { label: "Products & Packages", href: "/dashboard/catalog", icon: Store, status: "ready" },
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
            CHAT,
            MY_WORK,
            TASKS,
            CASES,
            { label: "Appointments", href: "/dashboard/appointments", icon: CalendarDays, status: "ready" },
            QUEUE,
            MEETINGS,
            { label: "My Schedule", href: "/dashboard/providers", icon: Clock, status: "ready" },
            { label: "Patients", href: "/dashboard/patients", icon: Users, status: "ready" },
            { label: "Encounters & Notes", href: "/dashboard/encounters", icon: ClipboardList, status: "ready" },
            { label: "Note Templates", href: "/dashboard/note-templates", icon: NotebookPen, status: "ready" },
            { label: "Saved Phrases", href: "/dashboard/phrases", icon: TextQuote, status: "ready" },
            { label: "Classes", href: "/dashboard/classes", icon: UsersRound, status: "ready" },
            { label: "Forms", href: "/dashboard/forms", icon: ClipboardCheck, status: "ready" },
            { label: "Timesheet", href: "/dashboard/timesheet", icon: Timer, status: "ready" },
            { label: "Staff Schedule", href: "/dashboard/staff-schedule", icon: CalendarCog, status: "ready" },
            { label: "Follow-ups", href: "/dashboard/follow-ups", icon: CalendarClock, status: "ready" },
            { label: "Messages", href: "/dashboard/messages", icon: MessageSquare, status: "ready" },
            { label: "Visit Reports", href: "/dashboard/doctor/reports", icon: BarChart3, status: "ready" },
            { label: "Practice Growth", href: "/dashboard/growth", icon: TrendingUp, status: "ready" },
            { label: "Location Report", href: "/dashboard/location-report", icon: MapPinned, status: "ready" },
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
            CHAT,
            PATIENT_QR,
            { label: "Patient Sign-ups", href: "/dashboard/patient-requests", icon: UserCheck, status: "ready" },
            DOCTORS,
            MY_WORK,
            TASKS,
            CASES,
            { label: "Patients", href: "/dashboard/patients", icon: Users, status: "ready" },
            { label: "Appointments", href: "/dashboard/appointments", icon: CalendarDays, status: "ready" },
            { label: "Provider Availability", href: "/dashboard/providers", icon: Stethoscope, status: "ready" },
            { label: "Follow-ups", href: "/dashboard/follow-ups", icon: CalendarClock, status: "ready" },
            { label: "Insurance & Eligibility", href: "/dashboard/eligibility", icon: ShieldCheck, status: "ready" },
            { label: "Point of Sale", href: "/dashboard/sales", icon: ShoppingCart, status: "ready" },
            { label: "Products & Packages", href: "/dashboard/catalog", icon: Store, status: "ready" },
            { label: "Check-in Kiosks", href: "/dashboard/kiosks", icon: Tablet, status: "ready" },
            QUEUE,
            MEETINGS,
            { label: "Waitlist", href: "/dashboard/waitlist", icon: Hourglass, status: "ready" },
            { label: "Classes", href: "/dashboard/classes", icon: UsersRound, status: "ready" },
            { label: "Forms", href: "/dashboard/forms", icon: ClipboardCheck, status: "ready" },
            { label: "Import Patients", href: "/dashboard/patients/import", icon: Upload, status: "ready" },
            { label: "Timesheet", href: "/dashboard/timesheet", icon: Timer, status: "ready" },
            { label: "Staff Schedule", href: "/dashboard/staff-schedule", icon: CalendarCog, status: "ready" },
            { label: "Messages", href: "/dashboard/messages", icon: MessageSquare, status: "ready" },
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
            DOCTORS,
            CHAT,
            { label: "Appointments", href: "/dashboard/appointments", icon: CalendarDays, status: "ready" },
            { label: "My Health Record", href: "/dashboard/patient/health-record", icon: FolderHeart, status: "ready" },
            { label: "Forms", href: "/dashboard/patient/forms", icon: ClipboardCheck, status: "ready" },
            { label: "Care Plan", href: "/dashboard/patient/care-plan", icon: Target, status: "ready" },
            { label: "Rate Visits", href: "/dashboard/patient/reviews", icon: Star, status: "ready" },
            { label: "Documents", href: "/dashboard/patient/documents", icon: FileStack, status: "ready" },
            { label: "Waitlist", href: "/dashboard/patient/waitlist", icon: Hourglass, status: "ready" },
            MEETINGS,
            { label: "Classes", href: "/dashboard/patient/classes", icon: UsersRound, status: "ready" },
            { label: "Messages", href: "/dashboard/messages", icon: MessageSquare, status: "ready" },
          ],
        },
        {
          title: "Billing",
          items: [
            { label: "My Bills", href: "/dashboard/patient/bills", icon: Receipt, status: "ready" },
            { label: "Statements & Payments", href: "/dashboard/patient/billing", icon: CreditCard, status: "ready" },
            { label: "My Account", href: "/dashboard/patient/wallet", icon: WalletCards, status: "ready" },
            { label: "Saved Card & Autopay", href: "/dashboard/patient/autopay", icon: CalendarRange, status: "ready" },
          ],
        },
        { title: "Intelligence", items: [AI_CHAT] },
      ];
  }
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
    const billing = navForRole(also).filter((section) => section.title === "Revenue Cycle" || section.title === "Billing Tools");
    const at = sections.findIndex((section) => section.title === "Revenue Cycle");
    sections.splice(at, 1, ...billing);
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
  { match: (p) => under(p, "/dashboard/meetings"), allow: ["admin", "receptionist", "doctor", "patient"] },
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
