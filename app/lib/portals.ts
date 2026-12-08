// Website › shared logic (lib)
// What it does: The five portals: their names and sign-in and sign-up addresses.
import {
  CalendarCheck,
  HeartPulse,
  Receipt,
  ShieldCheck,
  Stethoscope,
  type LucideIcon,
} from "lucide-react";
import type { ApiRole, WorkspaceRole } from "./roles";

/**
 * The five sign-in portals. A portal sets the page's identity and wording only:
 * after sign-in the server-confirmed role decides which workspace opens.
 */
export type Portal = {
  slug: WorkspaceRole;
  role: ApiRole;
  name: string;
  description: string;
  icon: LucideIcon;
  /** Short points shown on the portal card. */
  highlights: string[];
  /** Brand-panel copy on the portal's sign-in pages. */
  badge: string;
  headline: string;
  accent: string;
  intro: string;
  panel: Array<{ title: string; text: string }>;
  /** "self": the account opens after email verification. "approval": an administrator must also approve it. */
  signUp: "self" | "approval";
};

export const PORTALS: Portal[] = [
  {
    slug: "admin",
    role: "ADMIN",
    name: "Admin",
    description: "Manage users, roles and organization settings, and oversee operations.",
    icon: ShieldCheck,
    highlights: ["Users and role-based access", "Organization settings", "Audit logs and reports"],
    badge: "Administrator portal",
    headline: "Run your organization with",
    accent: "clarity and control.",
    intro: "Manage your team, permissions and organization settings from one secure administrative workspace.",
    panel: [
      { title: "People and permissions", text: "Invite staff, assign roles and deactivate access in one place." },
      { title: "Organization settings", text: "Practice details, time zone, billing defaults and patient registration." },
      { title: "Accountability", text: "Every sign-in and sensitive change is recorded in the audit log." },
    ],
    signUp: "approval",
  },
  {
    slug: "doctor",
    role: "DOCTOR",
    name: "Doctor",
    description: "See your schedule, your patients and their records in a focused clinical workspace.",
    icon: Stethoscope,
    highlights: ["Today's appointments", "Working hours and availability", "Authorized patient records"],
    badge: "Clinical portal",
    headline: "Spend less time on admin,",
    accent: "more time with patients.",
    intro: "Your schedule, patient records and availability in one clinical workspace built for the way you work.",
    panel: [
      { title: "Your day at a glance", text: "Upcoming visits, check-ins and status changes as they happen." },
      { title: "Your schedule, your hours", text: "Set working hours and exceptions that booking always respects." },
      { title: "Records you're authorized to see", text: "Access follows your role and care relationships." },
    ],
    signUp: "approval",
  },
  {
    slug: "billing",
    role: "BILLING_SPECIALIST",
    name: "Billing Specialist",
    description: "Work claims, payments, denials and receivables across the revenue cycle.",
    icon: Receipt,
    highlights: ["Claims and denials", "Payments and receivables", "Revenue reporting"],
    badge: "Billing & coding portal",
    headline: "A clearer view of",
    accent: "your revenue cycle.",
    intro: "Claims, payments, denials and receivables organized in one workspace for billing and coding teams.",
    panel: [
      { title: "Claims in one queue", text: "Track every claim from draft to payment with clear statuses." },
      { title: "Payments and balances", text: "Post payments and follow up on what's outstanding." },
      { title: "Denials that get resolved", text: "Keep appeals and follow-ups organized by due date." },
    ],
    signUp: "approval",
  },
  {
    slug: "receptionist",
    role: "RECEPTIONIST",
    name: "Receptionist",
    description: "Book appointments, register patients and keep the front desk running smoothly.",
    icon: CalendarCheck,
    highlights: ["Booking and check-in", "Doctor availability", "Patient registration"],
    badge: "Front desk portal",
    headline: "A front desk that",
    accent: "keeps the day moving.",
    intro: "Book visits, check patients in and keep schedules on track with live provider availability.",
    panel: [
      { title: "Book with confidence", text: "Availability respects each provider's hours and prevents double-booking." },
      { title: "Check-in to check-out", text: "Move each visit through its status as patients arrive and leave." },
      { title: "Register new patients", text: "Create charts with contact and insurance details in minutes." },
    ],
    signUp: "approval",
  },
  {
    slug: "patient",
    role: "PATIENT",
    name: "Patient",
    description: "Manage your appointments, view your health record and stay informed about your care.",
    icon: HeartPulse,
    highlights: ["Book and manage visits", "Your health record", "Your account and profile"],
    badge: "Patient portal",
    headline: "Your care, visits and bills",
    accent: "in one secure place.",
    intro: "Manage appointments, review your record and stay informed about your care, wherever you are.",
    panel: [
      { title: "Book online", text: "See open times and book or cancel visits yourself." },
      { title: "Your information stays yours", text: "Only you and your authorized care team can see your records." },
      { title: "Already a patient?", text: "Ask the front desk for your Patient ID and private QR code to link your existing record." },
    ],
    signUp: "self",
  },
];

export function findPortal(slug: string): Portal | undefined {
  return PORTALS.find((portal) => portal.slug === slug);
}

export function portalLoginPath(slug: WorkspaceRole): string {
  return `/portal/${slug}/login`;
}

export function portalRegisterPath(slug: WorkspaceRole): string {
  return `/portal/${slug}/register`;
}

/** The portal whose login page an account of this role should use. */
export function portalForRole(role: ApiRole): Portal {
  return PORTALS.find((portal) => portal.role === role) ?? PORTALS[PORTALS.length - 1];
}

export function verifyEmailPath(email: string, portal?: WorkspaceRole): string {
  const query = new URLSearchParams({ email });
  if (portal) query.set("portal", portal);
  return `/verify-email?${query}`;
}

export function forgotPasswordPath(portal?: WorkspaceRole): string {
  return portal ? `/forgot-password?portal=${portal}` : "/forgot-password";
}
