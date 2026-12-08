// Biller portal: the main file that organizes this portal's tabs. It lists every tab in the
// sidebar menu of the Billing specialist portal, grouped into sections. Each tab's page lives in a folder next
// to this file (app/_portals/Biller/<Tab>/), and its route file in app/dashboard re-exports it.
// Sections marked `billing: true` are the billing work itself; a solo doctor who also bills gets exactly those.
import { BadgeCheck, BarChart3, CalendarCog, CalendarRange, ChartNoAxesColumn, ClipboardList, FileCode2, FileDown, FileText, Handshake, Landmark, LayoutDashboard, ListChecks, MessageSquare, Printer, Receipt, Scale, SearchCheck, Send, ShieldAlert, ShoppingCart, Store, Timer, Upload, Users, Wallet } from "lucide-react";
import type { NavSection } from "@/app/lib/navigation";
import { MY_WORK, TASKS, CASES, CUSTOM_REPORTS, CHAT, AI_CHAT, ICD10_LOOKUP } from "@/app/_portals/Shared/SharedNavItems";

export const BILLER_MENU: NavSection[] = [
  {
    title: "Workspace",
    items: [
      { label: "Overview", href: "/dashboard/billing", icon: LayoutDashboard, status: "ready" },
      MY_WORK,
      TASKS,
      CASES,
      { label: "Patients", href: "/dashboard/patients", icon: Users, status: "ready" },
      { label: "Import Patients", href: "/dashboard/patients/import", icon: Upload, status: "ready" },
      { label: "Messages", href: "/dashboard/messages", icon: MessageSquare, status: "ready" },
      CHAT,
      { label: "Timesheet", href: "/dashboard/timesheet", icon: Timer, status: "ready" },
      { label: "Staff Schedule", href: "/dashboard/staff-schedule", icon: CalendarCog, status: "ready" },
    ],
  },
  {
    // Step 1: turn signed visits into coded charges.
    title: "Coding & Charges",
    billing: true,
    items: [
      { label: "Medical Coding", href: "/dashboard/coding", icon: FileCode2, status: "ready" },
      ICD10_LOOKUP,
      { label: "Charge Entry", href: "/dashboard/billing/charges", icon: ClipboardList, status: "ready" },
      { label: "Blank Superbill", href: "/dashboard/billing/superbill", icon: Printer, status: "ready" },
    ],
  },
  {
    // Step 2: send claims to insurance and work what comes back rejected or denied.
    title: "Claims & Denials",
    billing: true,
    items: [
      { label: "Claims", href: "/dashboard/billing/claims", icon: FileText, status: "ready" },
      { label: "Electronic Claims (837P)", href: "/dashboard/billing/edi", icon: Send, status: "ready" },
      { label: "Prior Authorizations", href: "/dashboard/billing/prior-auths", icon: BadgeCheck, status: "ready" },
      { label: "Batch Eligibility (270)", href: "/dashboard/billing/eligibility-batch", icon: SearchCheck, status: "ready" },
      { label: "Rejections & Denials", href: "/dashboard/billing/denials", icon: ShieldAlert, status: "ready" },
      { label: "Claim Rules", href: "/dashboard/billing/claim-rules", icon: ListChecks, status: "ready" },
    ],
  },
  {
    // Step 3: record insurance money and match it to claims.
    title: "Insurance Payments",
    billing: true,
    items: [
      { label: "Payments & Remittances", href: "/dashboard/billing/payments", icon: Wallet, status: "ready" },
      { label: "Clearinghouse Files", href: "/dashboard/billing/remittances", icon: FileDown, status: "ready" },
      { label: "Reconciliation", href: "/dashboard/billing/reconciliation", icon: Scale, status: "ready" },
      { label: "Payer Contracts", href: "/dashboard/billing/contracts", icon: Handshake, status: "ready" },
    ],
  },
  {
    // Step 4: what patients owe after insurance.
    title: "Patient Billing",
    billing: true,
    items: [
      { label: "Patient Invoices", href: "/dashboard/billing/invoices", icon: Receipt, status: "ready" },
      { label: "Payment Plans", href: "/dashboard/billing/payment-plans", icon: CalendarRange, status: "ready" },
      { label: "Point of Sale", href: "/dashboard/sales", icon: ShoppingCart, status: "ready" },
      { label: "Products & Packages", href: "/dashboard/catalog", icon: Store, status: "ready" },
    ],
  },
  {
    title: "Reports",
    billing: true,
    items: [
      { label: "Accounts Receivable", href: "/dashboard/billing/receivables", icon: Landmark, status: "ready" },
      { label: "Billing Reports", href: "/dashboard/billing/reports", icon: BarChart3, status: "ready" },
      { label: "Denial Insights", href: "/dashboard/billing/denials/insights", icon: ChartNoAxesColumn, status: "ready" },
      CUSTOM_REPORTS,
    ],
  },
  { title: "Intelligence", items: [AI_CHAT] },
];
