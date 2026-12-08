// Patient portal: the main file that organizes this portal's tabs. It lists every tab in the
// sidebar menu of the Patient portal, grouped into sections. Each tab's page lives in a folder next
// to this file (app/_portals/Patient/<Tab>/), and its route file in app/dashboard re-exports it.
import { CalendarDays, CalendarRange, ClipboardCheck, CreditCard, FileStack, FolderHeart, Hourglass, LayoutDashboard, MessageSquare, Receipt, Star, Target, UsersRound, WalletCards } from "lucide-react";
import type { NavSection } from "@/app/lib/navigation";
import { CHAT, DOCTORS, AI_CHAT } from "@/app/_portals/Shared/SharedNavItems";

export const PATIENT_MENU: NavSection[] = [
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
      { label: "Group Sessions", href: "/dashboard/patient/classes", icon: UsersRound, status: "ready" },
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
