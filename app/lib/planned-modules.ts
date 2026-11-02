import type { WorkspaceRole } from "./roles";

/**
 * Modules that appear in navigation before they are built. Each opens an honest
 * "planned" page instead of a dead link: what it will do, what it depends on,
 * and where to go today.
 */
export type PlannedModule = {
  slug: string;
  title: string;
  summary: string;
  includes: string[];
  /** Outside services the module needs before it can work for real. */
  dependsOn?: string;
  /** Working pages to use in the meantime, filtered by the viewer's workspace. */
  related: Array<{ label: string; href: string; roles: WorkspaceRole[] }>;
};

const ALL: WorkspaceRole[] = ["admin", "billing", "doctor", "receptionist", "patient"];
const STAFF: WorkspaceRole[] = ["admin", "billing", "doctor", "receptionist"];

const PATIENTS = { label: "Patients", href: "/dashboard/patients", roles: STAFF };
const APPOINTMENTS = { label: "Appointments", href: "/dashboard/appointments", roles: ["admin", "doctor", "receptionist", "patient"] as WorkspaceRole[] };
const CLAIMS = { label: "Claims (preview)", href: "/dashboard/billing/claims", roles: ["billing"] as WorkspaceRole[] };
const PAYMENTS = { label: "Payments & Remittances (preview)", href: "/dashboard/billing/payments", roles: ["billing"] as WorkspaceRole[] };
const ORGANIZATION = { label: "Organization Settings", href: "/dashboard/admin/organization", roles: ["admin"] as WorkspaceRole[] };
const AUDIT = { label: "Audit Logs", href: "/dashboard/admin/audit-logs", roles: ["admin"] as WorkspaceRole[] };
const PROFILE = { label: "My Profile", href: "/dashboard/profile", roles: ALL };

export const PLANNED_MODULES: PlannedModule[] = [
  {
    slug: "encounters",
    title: "Encounters & Charges",
    summary: "Document each visit and turn it into accurate, billable charges.",
    includes: [
      "Clinical encounter notes linked to the appointment",
      "Diagnosis and procedure documentation",
      "Charge capture from completed encounters",
      "Signing and amendment history",
      "Follow-up planning",
    ],
    related: [APPOINTMENTS, PATIENTS],
  },
  {
    slug: "medical-coding",
    title: "Medical Coding",
    summary: "Code diagnoses and procedures with validation and a review step before claims go out.",
    includes: [
      "ICD-10-CM diagnosis coding",
      "CPT and HCPCS procedure coding",
      "Coding validation and missing-documentation alerts",
      "Coding review and approval workflow",
    ],
    dependsOn: "Licensed code sets (CPT is licensed by the AMA) before production use.",
    related: [CLAIMS, PATIENTS],
  },
  {
    slug: "patient-invoices",
    title: "Patient Invoices & Statements",
    summary: "Clear statements for the balance patients owe after insurance.",
    includes: ["Patient statements", "Outstanding balance tracking", "Payment history", "Statement delivery"],
    dependsOn: "A payment processor and email delivery for online payment and e-statements.",
    related: [PAYMENTS, PATIENTS],
  },
  {
    slug: "reconciliation",
    title: "Reconciliation",
    summary: "Match deposits and remittances to posted payments so nothing slips through.",
    includes: ["Deposit-to-remittance matching", "Unapplied payment queue", "Exception handling", "Period close reports"],
    dependsOn: "Electronic remittance (ERA/835) from a clearinghouse.",
    related: [PAYMENTS, CLAIMS],
  },
  {
    slug: "insurance-eligibility",
    title: "Insurance & Eligibility",
    summary: "Check coverage before the visit so claims start out clean.",
    includes: ["Real-time eligibility checks", "Coverage and copay details", "Verification history on the patient record"],
    dependsOn: "A clearinghouse or payer eligibility (270/271) integration.",
    related: [PATIENTS, APPOINTMENTS],
  },
  {
    slug: "integrations",
    title: "Integrations",
    summary: "Connect MedSync to clearinghouses, payers, payments, messaging and AI providers.",
    includes: ["Connection status for each service", "Test and production environments", "Credential management through server-side secrets"],
    related: [ORGANIZATION, AUDIT],
  },
  {
    slug: "system-monitoring",
    title: "System Monitoring",
    summary: "See the health of the platform and its integrations at a glance.",
    includes: ["Service and database health", "Integration error tracking", "Usage and activity trends"],
    related: [AUDIT, { label: "User Management", href: "/dashboard/admin/users", roles: ["admin"] }],
  },
  {
    slug: "messages",
    title: "Secure Messages",
    summary: "Message your care team securely from the patient portal.",
    includes: ["Conversations with your clinic", "Notifications when someone replies", "Attachments for documents"],
    related: [APPOINTMENTS, PROFILE],
  },
  {
    slug: "statements",
    title: "Statements & Payments",
    summary: "See what you owe and pay your bill online.",
    includes: ["Your statements and balances", "Payment history", "Online payment"],
    dependsOn: "A payment processor before online payment can be offered.",
    related: [APPOINTMENTS, PROFILE],
  },
  {
    slug: "health-record",
    title: "My Health Record",
    summary: "Your record appears here once your portal account is linked to your chart at the clinic.",
    includes: ["Your contact and insurance details", "Medical history, allergies and medications", "Visit history"],
    related: [APPOINTMENTS, PROFILE],
  },
  {
    slug: "billing-configuration",
    title: "Billing Configuration",
    summary: "Organization-wide billing defaults: fee schedules, payers and claim rules.",
    includes: ["Fee schedules", "Payer list and settings", "Claim validation rules"],
    related: [ORGANIZATION, CLAIMS],
  },
  {
    slug: "ai-assistant-settings",
    title: "AI Assistant Settings",
    summary: "Control how MedBot works for you and your organization.",
    includes: ["Turn MedBot on or off", "Choose what it can help with", "Review conversation history"],
    related: [{ label: "AI Chat", href: "/dashboard/ai-chat", roles: ALL }, PROFILE],
  },
  {
    slug: "data-management",
    title: "Data Management",
    summary: "Export, retention and data-quality tools for administrators.",
    includes: ["Data exports", "Retention policies", "Duplicate patient review"],
    related: [AUDIT, PATIENTS],
  },
];

export function findPlannedModule(slug: string): PlannedModule | undefined {
  return PLANNED_MODULES.find((module) => module.slug === slug);
}

export function plannedPath(slug: string): string {
  return `/dashboard/roadmap/${slug}`;
}
