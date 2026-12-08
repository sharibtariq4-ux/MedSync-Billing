// Website › shared component (public website)
// What it does: The text of the public website: feature groups, roles and AI features.
import {
  CalendarCheck,
  FileCode2,
  Receipt,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Users,
  type LucideIcon,
} from "lucide-react";

/**
 * available: live in the app, backed by the API.
 * preview:   the screen exists but works with sample data kept in the browser.
 * planned:   on the roadmap; not usable yet. Some also depend on an outside
 *            integration (clearinghouse, payer, email/SMS or AI provider).
 */
export type FeatureStatus = "available" | "preview" | "planned";

export const STATUS_LABELS: Record<FeatureStatus, string> = {
  available: "Available",
  preview: "Preview",
  planned: "Planned",
};

export type FeatureGroup = {
  title: string;
  summary: string;
  icon: LucideIcon;
  items: Array<{ label: string; status: FeatureStatus }>;
};

export const FEATURE_GROUPS: FeatureGroup[] = [
  {
    title: "Medical Billing",
    summary: "Follow every charge from capture to payment, with balances and revenue in view.",
    icon: Receipt,
    items: [
      { label: "Charge capture and billing management", status: "available" },
      { label: "Claim generation and validation", status: "available" },
      { label: "Insurance claim tracking", status: "available" },
      { label: "Payment posting", status: "available" },
      { label: "Patient invoices and statements", status: "available" },
      { label: "Outstanding balance management", status: "available" },
      { label: "Revenue cycle reporting", status: "available" },
    ],
  },
  {
    title: "Medical Coding",
    summary: "Structured coding support with review steps before anything reaches a claim.",
    icon: FileCode2,
    items: [
      { label: "ICD-10-CM coding support", status: "available" },
      { label: "CPT and HCPCS coding support", status: "available" },
      { label: "Diagnosis and procedure coding", status: "available" },
      { label: "Coding validation", status: "available" },
      { label: "Missing documentation alerts", status: "available" },
      { label: "Coding review and approval workflows", status: "available" },
    ],
  },
  {
    title: "Patient Management",
    summary: "One secure record per patient, shared only with the people who need it.",
    icon: Users,
    items: [
      { label: "Patient registration", status: "available" },
      { label: "Personal healthcare profiles", status: "available" },
      { label: "Insurance information", status: "available" },
      { label: "Medical history and authorized records", status: "available" },
      { label: "Appointment history", status: "available" },
      { label: "Billing and payment information", status: "available" },
    ],
  },
  {
    title: "Doctor Management",
    summary: "Provider profiles, working hours and the day's patients in one clinical workspace.",
    icon: Stethoscope,
    items: [
      { label: "Doctor profiles", status: "available" },
      { label: "Appointment schedules", status: "available" },
      { label: "Patient management", status: "available" },
      { label: "Clinical encounters", status: "available" },
      { label: "Diagnosis and procedure documentation", status: "available" },
      { label: "Follow-up management", status: "available" },
    ],
  },
  {
    title: "Reception Management",
    summary: "A front desk that books, checks in and keeps the day moving.",
    icon: CalendarCheck,
    items: [
      { label: "Appointment booking", status: "available" },
      { label: "Doctor availability", status: "available" },
      { label: "Patient registration", status: "available" },
      { label: "Check-in and check-out", status: "available" },
      { label: "Appointment reminders", status: "planned" },
      { label: "Front-desk management", status: "available" },
    ],
  },
  {
    title: "Admin Management",
    summary: "Control who can do what, and see how the organization is running.",
    icon: ShieldCheck,
    items: [
      { label: "User management", status: "available" },
      { label: "Role-based access control", status: "available" },
      { label: "Organization management", status: "available" },
      { label: "Operational monitoring", status: "available" },
      { label: "Reports and analytics", status: "available" },
      { label: "System and integration management", status: "available" },
    ],
  },
];

export const AI_GROUP: FeatureGroup = {
  title: "AI-Powered Assistance",
  summary:
    "MedBot, a role-aware assistant that works only with the data each user is authorized to see.",
  icon: Sparkles,
  items: [
    { label: "Role-specific AI assistants", status: "available" },
    { label: "Billing and coding review assistance", status: "available" },
    { label: "Claim validation support", status: "available" },
    { label: "Appointment assistance", status: "available" },
    { label: "Patient portal assistance", status: "available" },
    { label: "Intelligent reporting and operational insights", status: "available" },
  ],
};

export const ROLES = ["Administrators", "Doctors", "Billing specialists", "Receptionists", "Patients"];

export const VALUES = [
  { title: "Accuracy", text: "Validation at each step, so errors are caught before they cost time or revenue." },
  { title: "Efficiency", text: "Fewer hand-offs and less re-entry between the front desk, clinic and billing office." },
  { title: "Transparency", text: "Clear statuses, audit trails and balances everyone can understand." },
  { title: "Intelligent automation", text: "AI assistance that supports people's decisions, never replaces their review." },
];

export const TEAM = [
  { name: "Muhammad Sharib", title: "Chief Executive Officer" },
  { name: "Mohsin Akram", title: "Co-Founder" },
  { name: "Syed Rahat Ali", title: "Co-Founder" },
];

export type SocialChannel = "instagram" | "facebook" | "whatsapp";

export const CONTACT_CHANNELS: Array<{
  channel: SocialChannel;
  label: string;
  handle: string;
  /** Omitted until the exact profile address is confirmed. */
  href?: string;
}> = [
  {
    channel: "instagram",
    label: "Instagram",
    handle: "@curly_by_nature",
    href: "https://www.instagram.com/curly_by_nature/",
  },
  { channel: "facebook", label: "Facebook", handle: "Sharib rajpwt" },
];

/** The "Connect on Instagram" button in the landing page's Contact section. */
export const INSTAGRAM_CONTACT = {
  handle: "@itz_shary_rajpwt",
  href: "https://www.instagram.com/itz_shary_rajpwt/",
};
