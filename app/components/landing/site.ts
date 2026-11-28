import {
  BarChart3,
  BookOpen,
  Building2,
  CalendarCheck,
  ClipboardCheck,
  CreditCard,
  FileCode2,
  FileWarning,
  HeartHandshake,
  LifeBuoy,
  LockKeyhole,
  Mail,
  MessageSquare,
  Receipt,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserRound,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";

/* ---------------------------------------------------------------------------
 * Site-wide marketing content: navigation, footer, pricing, FAQs and guides.
 * Edit the copy and numbers here; the pages only lay it out.
 * ------------------------------------------------------------------------- */

export type NavLink = { label: string; href: string; description?: string; icon?: LucideIcon };
export type NavGroup = { heading: string; links: NavLink[] };
export type NavMenu =
  | { label: string; href: string; groups?: undefined; footer?: undefined }
  | { label: string; href?: undefined; groups: NavGroup[]; footer?: NavLink[] };

export const NAV_MENUS: NavMenu[] = [
  {
    label: "Features",
    groups: [
      {
        heading: "Manage patients",
        links: [
          { label: "Scheduling", href: "/features#scheduling", description: "Bookings, availability and check-in", icon: CalendarCheck },
          { label: "Patient portal", href: "/features#patients", description: "Visits, statements and secure access", icon: UserRound },
        ],
      },
      {
        heading: "Provide care",
        links: [
          { label: "Clinical encounters", href: "/features#care", description: "Documentation, diagnoses and follow-ups", icon: Stethoscope },
          { label: "Secure messaging", href: "/features#care", description: "Conversations inside the workspace", icon: MessageSquare },
        ],
      },
      {
        heading: "Get paid",
        links: [
          { label: "Medical billing", href: "/features#billing", description: "Charges, claims, payments and statements", icon: Receipt },
          { label: "Medical coding", href: "/features#coding", description: "ICD-10-CM, CPT and HCPCS with review", icon: FileCode2 },
          { label: "Denial management", href: "/features#billing", description: "Reason codes, appeals and recovery", icon: FileWarning },
        ],
      },
      {
        heading: "Run your practice",
        links: [
          { label: "Reports & analytics", href: "/features#admin", description: "Revenue, payers and scheduling", icon: BarChart3 },
          { label: "MedBot AI assistant", href: "/features#ai", description: "Role-aware help with your own data", icon: Sparkles },
          { label: "Automations", href: "/features#admin", description: "Scheduled work that runs itself", icon: Workflow },
        ],
      },
    ],
    footer: [
      { label: "View all features", href: "/features" },
      { label: "Security & reliability", href: "/security" },
    ],
  },
  {
    label: "Learn",
    groups: [
      {
        heading: "Resources",
        links: [
          { label: "Getting started guides", href: "/learn#guides", description: "Step-by-step for every role", icon: BookOpen },
          { label: "Frequently asked questions", href: "/learn#faq", description: "Answers about setup and use", icon: LifeBuoy },
        ],
      },
      {
        heading: "Support",
        links: [
          { label: "Contact us", href: "/contact", description: "Talk to the MedSync team", icon: Mail },
          { label: "Book a demo", href: "/demo", description: "A guided tour of the platform", icon: CalendarCheck },
        ],
      },
    ],
  },
  {
    label: "About us",
    groups: [
      {
        heading: "Company",
        links: [
          { label: "About MedSync", href: "/about", description: "Our purpose, vision and values", icon: Building2 },
          { label: "Our team", href: "/about#team", description: "The people behind the platform", icon: Users },
          { label: "Security & trust", href: "/security", description: "How we protect your data", icon: ShieldCheck },
        ],
      },
      {
        heading: "Get in touch",
        links: [
          { label: "Contact us", href: "/contact", description: "Questions, partnerships and support", icon: HeartHandshake },
        ],
      },
    ],
  },
  { label: "Pricing", href: "/pricing" },
];

export const FOOTER_COLUMNS: Array<{ heading: string; links: NavLink[] }> = [
  {
    heading: "Features",
    links: [
      { label: "Medical billing", href: "/features#billing" },
      { label: "Medical coding", href: "/features#coding" },
      { label: "Scheduling", href: "/features#scheduling" },
      { label: "Patient portal", href: "/features#patients" },
      { label: "MedBot AI", href: "/features#ai" },
      { label: "View all features", href: "/features" },
    ],
  },
  {
    heading: "Learn",
    links: [
      { label: "Guides", href: "/learn#guides" },
      { label: "FAQ", href: "/learn#faq" },
      { label: "Book a demo", href: "/demo" },
      { label: "Contact us", href: "/contact" },
    ],
  },
  {
    heading: "Company",
    links: [
      { label: "About MedSync", href: "/about" },
      { label: "Our team", href: "/about#team" },
      { label: "Pricing", href: "/pricing" },
      { label: "Security & trust", href: "/security" },
    ],
  },
  {
    heading: "Platform",
    links: [
      { label: "Sign in", href: "/login" },
      { label: "Choose a portal", href: "/portals" },
      { label: "Patient sign-up", href: "/portal/patient/register" },
    ],
  },
];

/* ------------------------------- Pricing --------------------------------- */

/**
 * PRICES ARE PLACEHOLDERS — set your real amounts and currency before launch.
 * `monthly` is the per-provider price billed monthly; annual billing applies
 * ANNUAL_DISCOUNT to it.
 */
export const CURRENCY = "USD";
export const ANNUAL_DISCOUNT = 0.15;

export type PlanId = "starter" | "practice" | "enterprise";

export type Plan = {
  id: PlanId;
  name: string;
  tagline: string;
  /** Per provider per month. null = custom quote. */
  monthly: number | null;
  /** Flat platform fee per month, on top of providers. */
  base: number;
  highlight?: boolean;
  limits: string;
  includes: string[];
};

export const PLANS: Plan[] = [
  {
    id: "starter",
    name: "Starter",
    tagline: "For solo practitioners getting organized.",
    monthly: 49,
    base: 0,
    limits: "1 provider · up to 3 staff accounts",
    includes: [
      "Scheduling, check-in and check-out",
      "Patient records and patient portal",
      "Charge capture, invoices and statements",
      "ICD-10-CM, CPT and HCPCS coding support",
      "Standard reports with CSV export",
      "Email support",
    ],
  },
  {
    id: "practice",
    name: "Practice",
    tagline: "For growing clinics with a billing team.",
    monthly: 89,
    base: 49,
    highlight: true,
    limits: "Unlimited providers and staff",
    includes: [
      "Everything in Starter",
      "Claim validation, tracking and readiness scores",
      "Denial management and appeal tracking",
      "Payment posting and reconciliation",
      "Work queues and claim assignment",
      "MedBot AI assistant for every role",
      "Priority support",
    ],
  },
  {
    id: "enterprise",
    name: "Enterprise",
    tagline: "For groups and billing companies.",
    monthly: null,
    base: 0,
    limits: "Multiple locations and organizations",
    includes: [
      "Everything in Practice",
      "Scheduled automations and custom reports",
      "Data import and guided onboarding",
      "Audit log exports and access reviews",
      "Dedicated account manager",
      "Agreements for regulated data on request",
    ],
  },
];

export type AddOn = { name: string; price: string; description: string; icon: LucideIcon };

export const ADD_ONS: AddOn[] = [
  { name: "Insurance eligibility checks", price: "$15 / provider / mo", description: "Verify coverage before the visit to prevent avoidable denials.", icon: ClipboardCheck },
  { name: "Clearinghouse submission", price: "$25 / provider / mo", description: "Send claims electronically and receive remittances back. Requires a clearinghouse agreement.", icon: CreditCard },
  { name: "Data migration", price: "One-time, quoted", description: "We move patients, balances and history from your current system.", icon: Workflow },
];

/** Comparison table rows. true = included, false = not included, string = detail. */
export const PLAN_COMPARISON: Array<{
  category: string;
  rows: Array<{ label: string; values: Record<PlanId, boolean | string> }>;
}> = [
  {
    category: "Scheduling & front desk",
    rows: [
      { label: "Appointment booking", values: { starter: true, practice: true, enterprise: true } },
      { label: "Check-in and check-out", values: { starter: true, practice: true, enterprise: true } },
      { label: "Multiple locations", values: { starter: false, practice: false, enterprise: true } },
    ],
  },
  {
    category: "Clinical",
    rows: [
      { label: "Clinical encounters", values: { starter: true, practice: true, enterprise: true } },
      { label: "Follow-up management", values: { starter: true, practice: true, enterprise: true } },
      { label: "Secure messaging", values: { starter: true, practice: true, enterprise: true } },
    ],
  },
  {
    category: "Billing & coding",
    rows: [
      { label: "Charges, invoices and statements", values: { starter: true, practice: true, enterprise: true } },
      { label: "Coding support and review", values: { starter: true, practice: true, enterprise: true } },
      { label: "Claim validation and readiness", values: { starter: false, practice: true, enterprise: true } },
      { label: "Denial management and appeals", values: { starter: false, practice: true, enterprise: true } },
      { label: "Reconciliation", values: { starter: false, practice: true, enterprise: true } },
    ],
  },
  {
    category: "Insights & automation",
    rows: [
      { label: "Reports with CSV export", values: { starter: "Standard", practice: "Full", enterprise: "Full + custom" } },
      { label: "MedBot AI assistant", values: { starter: false, practice: true, enterprise: true } },
      { label: "Scheduled automations", values: { starter: false, practice: false, enterprise: true } },
    ],
  },
  {
    category: "Security & support",
    rows: [
      { label: "Role-based access control", values: { starter: true, practice: true, enterprise: true } },
      { label: "Audit log", values: { starter: true, practice: true, enterprise: "With exports" } },
      { label: "Support", values: { starter: "Email", practice: "Priority", enterprise: "Dedicated manager" } },
    ],
  },
];

/* --------------------------------- FAQs ---------------------------------- */

export type Faq = { q: string; a: string };

export const GENERAL_FAQS: Faq[] = [
  {
    q: "Who is MedSync Billing for?",
    a: "Clinics and practices that want scheduling, clinical documentation, coding and billing in one place, and billing teams that work claims for those practices.",
  },
  {
    q: "Which roles does it support?",
    a: "Administrators, doctors, billing specialists, receptionists and patients. Each has its own portal and only sees what their role allows.",
  },
  {
    q: "Is my data secure?",
    a: "Sessions use HttpOnly cookies, accounts lock after repeated failed sign-ins, every request is checked against the user's role and organization, and important actions are written to an audit log. See the Security page for details.",
  },
  {
    q: "Does the AI assistant see all of my data?",
    a: "No. MedBot only works with the records the signed-in user is already allowed to see, and it supports people's decisions rather than making them.",
  },
  {
    q: "Can I try it before I commit?",
    a: "Yes. Book a demo and we'll walk you through the platform with sample data, then help you set up your own organization.",
  },
  {
    q: "How do patients get access?",
    a: "Patients can sign up through the patient portal with your practice code, or your staff can send them an invitation linked to their existing chart.",
  },
];

export const PRICING_FAQS: Faq[] = [
  {
    q: "What counts as a provider?",
    a: "Any clinician who sees patients and has appointments or encounters in MedSync. Receptionists, billing staff and administrators don't count as providers.",
  },
  {
    q: "Is there a discount for paying yearly?",
    a: `Yes. Annual billing saves ${Math.round(ANNUAL_DISCOUNT * 100)}% compared with paying monthly.`,
  },
  {
    q: "Can I change plans later?",
    a: "Yes. You can move up or down at any time; changes apply from your next billing period.",
  },
  {
    q: "Do you help move our existing data?",
    a: "Yes. Data migration is available as a one-time service and is included with Enterprise.",
  },
  {
    q: "Do patients pay anything?",
    a: "No. The patient portal is free for your patients.",
  },
  {
    q: "What happens if we cancel?",
    a: "You can export your reports and records as CSV before your account closes. There are no cancellation fees on monthly plans.",
  },
];

export const DEMO_FAQS: Faq[] = [
  { q: "What happens in a demo?", a: "A short call where we learn how your practice works, then show the parts of MedSync that matter most to you, using sample data." },
  { q: "How long does it take?", a: "About 30 minutes, with time for questions." },
  { q: "Who should join?", a: "Anyone involved in the decision: a practice manager, a lead provider, and someone from billing is a good mix." },
  { q: "Is there a cost?", a: "No. Demos are free and there's no obligation." },
];

/* -------------------------------- Guides --------------------------------- */

export type Guide = { role: string; icon: LucideIcon; steps: string[]; portal: string };

export const GUIDES: Guide[] = [
  {
    role: "Administrators",
    icon: ShieldCheck,
    portal: "/portal/admin/login",
    steps: [
      "Create your organization and first administrator on the setup page.",
      "Invite staff from Users, or approve staff who signed up themselves.",
      "Add providers, their working hours and your practice details.",
      "Review reports, the audit log and automations from the admin workspace.",
    ],
  },
  {
    role: "Doctors",
    icon: Stethoscope,
    portal: "/portal/doctor/login",
    steps: [
      "Open today's schedule to see who's coming in.",
      "Start an encounter and document the visit.",
      "Add diagnoses and procedures; coding support suggests and validates codes.",
      "Set follow-ups and sign the encounter so billing can pick it up.",
    ],
  },
  {
    role: "Billing specialists",
    icon: Receipt,
    portal: "/portal/billing/login",
    steps: [
      "Work your queue from My work, sorted by readiness and priority.",
      "Review charges and codes, then validate and submit claims.",
      "Post payments and reconcile remittances.",
      "Work denials with reason codes and track appeals to recovery.",
    ],
  },
  {
    role: "Receptionists",
    icon: CalendarCheck,
    portal: "/portal/receptionist/login",
    steps: [
      "Register new patients and capture insurance details.",
      "Book appointments against each provider's availability.",
      "Check patients in when they arrive and out when they leave.",
      "Keep the day moving from the front-desk view.",
    ],
  },
  {
    role: "Patients",
    icon: UserRound,
    portal: "/portal/patient/login",
    steps: [
      "Sign up with your practice code, or accept your clinic's invitation.",
      "Verify your email address to open your account.",
      "See your visits, statements and balances in one place.",
      "Ask MedBot questions about your visits and bills.",
    ],
  },
];

export const WHY_MEDSYNC: Array<{ title: string; text: string; icon: LucideIcon }> = [
  { title: "Less admin, fewer hand-offs", text: "The front desk, clinic and billing office work from the same record, so nothing is typed twice.", icon: Workflow },
  { title: "Cleaner claims, faster payment", text: "Validation and readiness checks catch problems before a claim leaves the building.", icon: ClipboardCheck },
  { title: "A clear view of revenue", text: "Reports on revenue, payers, denials and scheduling, each exportable to CSV.", icon: BarChart3 },
  { title: "Secure by design", text: "Role-based access, organization-scoped data and an audit trail on every important action.", icon: LockKeyhole },
];
