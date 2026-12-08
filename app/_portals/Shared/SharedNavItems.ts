// Menu items that appear in more than one portal's sidebar. Each portal's main file (for example
// app/_portals/Biller/BillerPortal.ts) builds its menu from these and from its own items.
import { BookOpenText, CalendarX2, FolderKanban, ListOrdered, ListTodo, LogIn, MessagesSquare, PanelsTopLeft, QrCode, Sparkles, SquareCheckBig, Stethoscope, TableProperties } from "lucide-react";
import type { NavItem } from "@/app/lib/navigation";

export const MY_WORK: NavItem = { label: "My Work", href: "/dashboard/work", icon: ListTodo, status: "ready" };
export const TASKS: NavItem = { label: "Tasks", href: "/dashboard/tasks", icon: SquareCheckBig, status: "ready" };
export const CASES: NavItem = { label: "Cases", href: "/dashboard/cases", icon: FolderKanban, status: "ready" };
export const CUSTOM_REPORTS: NavItem = { label: "Custom Reports", href: "/dashboard/custom-reports", icon: TableProperties, status: "ready" };
export const CHAT: NavItem = { label: "Chat", href: "/dashboard/chat", icon: MessagesSquare, status: "ready" };
export const DOCTORS: NavItem = { label: "Doctors", href: "/dashboard/doctors", icon: Stethoscope, status: "ready" };
export const PATIENT_QR: NavItem = { label: "Patient QR Code", href: "/dashboard/patient-qr", icon: QrCode, status: "ready", feature: "QR_CODES" };
export const ADMIN_PANEL: NavItem = { label: "Admin Panel", href: "/dashboard/admin/panel", icon: PanelsTopLeft, status: "ready" };
export const AI_CHAT: NavItem = { label: "AI Chat", href: "/dashboard/ai-chat", icon: Sparkles, status: "ready" };
export const LOGIN_ACTIVITY: NavItem = { label: "Login Activity", href: "/dashboard/admin/login-activity", icon: LogIn, status: "ready", feature: "LOGIN_ACTIVITY", badge: "login-activity" };
export const QUEUE: NavItem = { label: "Waiting List (Queue)", href: "/dashboard/queue", icon: ListOrdered, status: "ready" };
export const TIME_OFF_REQUESTS: NavItem = { label: "Time-off Requests", href: "/dashboard/admin/time-off", icon: CalendarX2, status: "ready" };
export const ICD10_LOOKUP: NavItem = { label: "ICD-10 Lookup", href: "/dashboard/coding/icd10", icon: BookOpenText, status: "ready" };
