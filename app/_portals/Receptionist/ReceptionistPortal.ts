// Receptionist portal: the main file that organizes this portal's tabs. It lists every tab in the
// sidebar menu of the Receptionist (front desk) portal, grouped into sections. Each tab's page lives in a folder next
// to this file (app/_portals/Receptionist/<Tab>/), and its route file in app/dashboard re-exports it.
import { CalendarClock, CalendarCog, CalendarDays, ClipboardCheck, Hourglass, LayoutDashboard, MessageSquare, ShieldCheck, ShoppingCart, Stethoscope, Store, Tablet, Timer, Upload, UserCheck, Users, UsersRound } from "lucide-react";
import type { NavSection } from "@/app/lib/navigation";
import { MY_WORK, TASKS, CASES, CHAT, DOCTORS, PATIENT_QR, AI_CHAT, QUEUE } from "@/app/_portals/Shared/SharedNavItems";

export const RECEPTIONIST_MENU: NavSection[] = [
  {
    title: "Workspace",
    items: [
      { label: "Overview", href: "/dashboard/receptionist", icon: LayoutDashboard, status: "ready" },
      CHAT,
      { label: "Messages", href: "/dashboard/messages", icon: MessageSquare, status: "ready" },
      MY_WORK,
      TASKS,
      CASES,
    ],
  },
  {
    title: "Front Desk",
    items: [
      { label: "Appointments", href: "/dashboard/appointments", icon: CalendarDays, status: "ready" },
      QUEUE,
      { label: "Waitlist", href: "/dashboard/waitlist", icon: Hourglass, status: "ready" },
      { label: "Check-in Kiosks", href: "/dashboard/kiosks", icon: Tablet, status: "ready" },
      { label: "Follow-ups", href: "/dashboard/follow-ups", icon: CalendarClock, status: "ready" },
      { label: "Group Sessions", href: "/dashboard/classes", icon: UsersRound, status: "ready" },
      { label: "Provider Availability", href: "/dashboard/providers", icon: Stethoscope, status: "ready" },
      DOCTORS,
    ],
  },
  {
    title: "Patients",
    items: [
      { label: "Patients", href: "/dashboard/patients", icon: Users, status: "ready" },
      { label: "Patient Sign-ups", href: "/dashboard/patient-requests", icon: UserCheck, status: "ready" },
      PATIENT_QR,
      { label: "Insurance & Eligibility", href: "/dashboard/eligibility", icon: ShieldCheck, status: "ready" },
      { label: "Forms", href: "/dashboard/forms", icon: ClipboardCheck, status: "ready" },
      { label: "Import Patients", href: "/dashboard/patients/import", icon: Upload, status: "ready" },
    ],
  },
  {
    title: "Sales",
    items: [
      { label: "Point of Sale", href: "/dashboard/sales", icon: ShoppingCart, status: "ready" },
      { label: "Products & Packages", href: "/dashboard/catalog", icon: Store, status: "ready" },
    ],
  },
  {
    title: "Staff",
    items: [
      { label: "Staff Schedule", href: "/dashboard/staff-schedule", icon: CalendarCog, status: "ready" },
      { label: "Timesheet", href: "/dashboard/timesheet", icon: Timer, status: "ready" },
    ],
  },
  { title: "Intelligence", items: [AI_CHAT] },
];
