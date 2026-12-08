// Doctor portal: the main file that organizes this portal's tabs. It lists every tab in the
// sidebar menu of the Doctor portal, grouped into sections. Each tab's page lives in a folder next
// to this file (app/_portals/Doctor/<Tab>/), and its route file in app/dashboard re-exports it.
import { BarChart3, CalendarClock, CalendarCog, CalendarDays, ClipboardCheck, ClipboardList, Clock, FileCode2, LayoutDashboard, MapPinned, MessageSquare, NotebookPen, TextQuote, Timer, TrendingUp, Users, UsersRound } from "lucide-react";
import type { NavSection } from "@/app/lib/navigation";
import { MY_WORK, TASKS, CASES, CHAT, AI_CHAT, QUEUE } from "@/app/_portals/Shared/SharedNavItems";

export const DOCTOR_MENU: NavSection[] = [
  {
    title: "Workspace",
    items: [
      { label: "Overview", href: "/dashboard/doctor", icon: LayoutDashboard, status: "ready" },
      CHAT,
      { label: "Messages", href: "/dashboard/messages", icon: MessageSquare, status: "ready" },
      MY_WORK,
      TASKS,
      CASES,
    ],
  },
  {
    title: "Patients & Visits",
    items: [
      { label: "Appointments", href: "/dashboard/appointments", icon: CalendarDays, status: "ready" },
      QUEUE,
      { label: "Patients", href: "/dashboard/patients", icon: Users, status: "ready" },
      { label: "Follow-ups", href: "/dashboard/follow-ups", icon: CalendarClock, status: "ready" },
      { label: "Group Sessions", href: "/dashboard/classes", icon: UsersRound, status: "ready" },
      { label: "Forms", href: "/dashboard/forms", icon: ClipboardCheck, status: "ready" },
    ],
  },
  {
    title: "Clinical Notes",
    items: [
      { label: "Encounters & Notes", href: "/dashboard/encounters", icon: ClipboardList, status: "ready" },
      { label: "Note Templates", href: "/dashboard/note-templates", icon: NotebookPen, status: "ready" },
      { label: "Saved Phrases", href: "/dashboard/phrases", icon: TextQuote, status: "ready" },
    ],
  },
  {
    title: "Revenue Cycle",
    billing: true,
    items: [{ label: "Coding Review", href: "/dashboard/coding", icon: FileCode2, status: "ready" }],
  },
  {
    title: "Reports",
    items: [
      { label: "Visit Reports", href: "/dashboard/doctor/reports", icon: BarChart3, status: "ready" },
      { label: "Practice Growth", href: "/dashboard/growth", icon: TrendingUp, status: "ready" },
      { label: "Location Report", href: "/dashboard/location-report", icon: MapPinned, status: "ready" },
    ],
  },
  {
    title: "Staff",
    items: [
      { label: "My Schedule", href: "/dashboard/providers", icon: Clock, status: "ready" },
      { label: "Staff Schedule", href: "/dashboard/staff-schedule", icon: CalendarCog, status: "ready" },
      { label: "Timesheet", href: "/dashboard/timesheet", icon: Timer, status: "ready" },
    ],
  },
  { title: "Intelligence", items: [AI_CHAT] },
];
