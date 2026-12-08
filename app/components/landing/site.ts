// Website › shared component (public website)
// What it does: The public website's menus, footer columns and currency setting.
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
 * PRICES ARE PLACEHOLDERS: set your real prices in the Admin Panel (Packages) before launch. The
 * website shows those prices. These ones show only if the API can't be reached. If you change
 * a package's limits, change them here too.
 */
export const CURRENCY = "USD";

export type PlanId = "solo" | "small" | "hospital" | "agency";

export type Plan = {
  id: PlanId;
  name: string;
  tagline: string;
  /** Price for the whole account, not for each doctor. */
  monthly: number;
  yearly: number;
  highlight?: boolean;
  limits: string;
  includes: string[];
  /** The account type bought at checkout. The agency is arranged with us instead. */
  type?: "SOLO_DOCTOR" | "SMALL_PRACTICE" | "HOSPITAL";
};

export const PLANS: Plan[] = [
  {
    id: "solo",
    type: "SOLO_DOCTOR",
    name: "Single Doctor",
    tagline: "For one doctor with their own clinic. The doctor is the administrator.",
    monthly: 49,
    yearly: 490,
    limits: "1 doctor, who is also the account's administrator · 100 new patients a month",
    includes: [
      "Appointment booking",
      "Doctor-patient chat",
      "Payments and online fees",
      "QR codes for patients",
      "The doctor does the billing",
    ],
  },
  {
    id: "small",
    type: "SMALL_PRACTICE",
    name: "Clinic",
    tagline: "For a small clinic with a few doctors and a front desk.",
    monthly: 129,
    yearly: 1290,
    limits: "5 doctors · 2 receptionists · 1 biller · 1,000 new patients a month",
    includes: [
      "All the Single Doctor features",
      "One administrator who adds the staff",
      "Send IDs by email or WhatsApp",
      "A front desk that adds patients",
      "Admin Panel with staff IDs and approvals",
      "Reports",
    ],
  },
  {
    id: "hospital",
    type: "HOSPITAL",
    name: "Hospital",
    tagline: "For hospitals and clinics with a full team.",
    monthly: 299,
    yearly: 2990,
    highlight: true,
    limits: "20 doctors · 5 receptionists · 3 billers · 5,000 new patients a month",
    includes: [
      "All the Single Doctor features, with billing done by your billers",
      "Send IDs by email or WhatsApp",
      "Departments and staff management",
      "Chat for a team of doctors",
      "Doctors can work in several hospitals",
      "Admin Panel with all 8 tabs",
      "Reports",
    ],
  },
  {
    id: "agency",
    name: "Billing Agency",
    tagline: "For companies that bill for hospitals and doctors.",
    monthly: 149,
    yearly: 1490,
    limits: "5 billers · 10 connected hospitals or doctors",
    includes: [
      "Invoices and payment tracking",
      "Chat with patients about payments",
      "Billing reports",
      "Works with several hospitals and solo doctors",
      "No appointment booking or doctor-patient chat",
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
    category: "Limits",
    rows: [
      { label: "Doctors", values: { solo: "1", small: "5", hospital: "20", agency: false } },
      { label: "Receptionists", values: { solo: false, small: "2", hospital: "5", agency: false } },
      { label: "Billers", values: { solo: false, small: "1", hospital: "3", agency: "5" } },
      { label: "New patients each month", values: { solo: "100", small: "1,000", hospital: "5,000", agency: false } },
      { label: "Connected hospitals or doctors", values: { solo: false, small: false, hospital: false, agency: "10" } },
    ],
  },
  {
    category: "Appointments and chat",
    rows: [
      { label: "Appointment booking", values: { solo: true, small: true, hospital: true, agency: false } },
      { label: "Patient QR codes", values: { solo: true, small: true, hospital: true, agency: false } },
      { label: "Doctor-patient chat", values: { solo: true, small: true, hospital: true, agency: false } },
      { label: "Patient payment chat", values: { solo: "By the doctor", small: true, hospital: true, agency: true } },
    ],
  },
  {
    category: "Billing",
    rows: [
      { label: "Invoices and payments", values: { solo: "By the doctor", small: "By the biller", hospital: "By billers", agency: "For connected accounts" } },
      { label: "Billing reports", values: { solo: true, small: true, hospital: true, agency: true } },
    ],
  },
  {
    category: "Management",
    rows: [
      { label: "Sign-in notices and login activity", values: { solo: true, small: true, hospital: true, agency: true } },
      { label: "Send IDs by WhatsApp", values: { solo: false, small: true, hospital: true, agency: false } },
      { label: "Departments", values: { solo: false, small: false, hospital: true, agency: false } },
      { label: "Own administrator and Admin Panel", values: { solo: "The doctor", small: true, hospital: true, agency: false } },
      { label: "Role-based access and audit log", values: { solo: true, small: true, hospital: true, agency: true } },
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
    a: "The hospital gives each patient an ID and can make them a private QR code. Patients sign up with that ID. With their own QR code, they don't need to wait for approval.",
  },
];

export const PRICING_FAQS: Faq[] = [
  {
    q: "Can I pay every month or every year?",
    a: "Yes. Every package has a monthly price and a yearly price.",
  },
  {
    q: "What happens when I reach a limit?",
    a: "MedSync asks you to upgrade before you add more people. Everyone you already have keeps working.",
  },
  {
    q: "Can a solo doctor become a hospital later?",
    a: "Yes. Your MedSync administrator can upgrade the account. Its records stay, and a new term starts that day. Hospital accounts use billers or a billing agency instead of the doctor.",
  },
  {
    q: "Do patients pay anything?",
    a: "The patient portal is free, and new patients get the AI assistant free for 30 days. Patients pay their own medical bills, and any consultation fee the doctor charges.",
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
      "Sign up with your Patient ID, or scan the QR code from your hospital.",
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
