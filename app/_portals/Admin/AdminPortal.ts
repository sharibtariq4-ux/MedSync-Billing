// Admin portal: the main file that organizes this portal's tabs. It lists every tab in the
// sidebar menu of the Administrator portal, grouped into sections. Each tab's page lives in a folder next
// to this file (app/_portals/Admin/<Tab>/), and its route file in app/dashboard re-exports it.
import { Activity, BarChart3, Building2, CalendarClock, CalendarCog, CalendarDays, ChartNoAxesColumn, ClipboardCheck, Database, LayoutDashboard, MapPin, MapPinned, Plug, ScrollText, ShoppingCart, SlidersHorizontal, Star, Stethoscope, Store, Tablet, Timer, TrendingUp, Upload, UserCog, Users, UsersRound, Workflow } from "lucide-react";
import type { NavSection } from "@/app/lib/navigation";
import { MY_WORK, TASKS, CASES, CUSTOM_REPORTS, CHAT, PATIENT_QR, ADMIN_PANEL, AI_CHAT, LOGIN_ACTIVITY, QUEUE, TIME_OFF_REQUESTS } from "@/app/_portals/Shared/SharedNavItems";

export const ADMIN_MENU: NavSection[] = [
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
    ],
  },
  {
    title: "Patients & Scheduling",
    items: [
      { label: "Patients", href: "/dashboard/patients", icon: Users, status: "ready" },
      { label: "Appointments", href: "/dashboard/appointments", icon: CalendarDays, status: "ready" },
      { label: "Providers", href: "/dashboard/providers", icon: Stethoscope, status: "ready" },
      { label: "Follow-ups", href: "/dashboard/follow-ups", icon: CalendarClock, status: "ready" },
      QUEUE,
      { label: "Group Sessions", href: "/dashboard/classes", icon: UsersRound, status: "ready" },
      { label: "Forms", href: "/dashboard/forms", icon: ClipboardCheck, status: "ready" },
      { label: "Import Patients", href: "/dashboard/patients/import", icon: Upload, status: "ready" },
      { label: "Patient Ratings", href: "/dashboard/reviews", icon: Star, status: "ready" },
    ],
  },
  {
    title: "Staff",
    items: [
      { label: "Staff Schedule", href: "/dashboard/staff-schedule", icon: CalendarCog, status: "ready" },
      TIME_OFF_REQUESTS,
      { label: "Staff Timesheets", href: "/dashboard/admin/timesheets", icon: Timer, status: "ready" },
      { label: "My Timesheet", href: "/dashboard/timesheet", icon: Timer, status: "ready" },
    ],
  },
  {
    title: "Reports & Sales",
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
      { label: "Audit Logs", href: "/dashboard/admin/audit-logs", icon: ScrollText, status: "ready" },
      { label: "Integrations", href: "/dashboard/admin/integrations", icon: Plug, status: "ready" },
      { label: "Automations", href: "/dashboard/admin/automations", icon: Workflow, status: "ready" },
      { label: "System Monitoring", href: "/dashboard/admin/system", icon: Activity, status: "ready" },
      { label: "Data Management", href: "/dashboard/admin/data", icon: Database, status: "ready" },
    ],
  },
];
