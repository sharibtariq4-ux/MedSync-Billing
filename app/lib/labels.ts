// Website › shared logic (lib)
// What it does: Display labels and date formatting shared by many pages.
import type { StatusTone } from "../components/ui/StatusBadge";
import type {
  AppealStatus,
  AppointmentStatus,
  ClaimStatus,
  CodingStatus,
  DenialCategory,
  PayerType,
  BuiltInPaymentMethod, PaymentMethod,
  PaymentStatus,
  EligibilityStatus,
  EncounterStatus,
  FollowUpStatus,
  LicenseVerification,
  ProviderAvailability,
  VisitType,
} from "./api-client";

/** Human-readable permissions, grouped for the profile's access summary. */
export const PERMISSION_GROUPS: Array<{ title: string; items: Array<[string, string]> }> = [
  {
    title: "Patients & scheduling",
    items: [
      ["patients.read", "View patient demographics"],
      ["patients.write", "Register and update patients"],
      ["patients.invite", "Invite patients to the portal"],
      ["clinical.read", "View clinical history"],
      ["clinical.write", "Record clinical information"],
      ["appointments.read", "View appointments"],
      ["appointments.write", "Book and change appointments"],
      ["providers.read", "View providers"],
      ["providers.manage", "Manage providers"],
      ["schedule.manage_own", "Manage own schedule"],
    ],
  },
  {
    title: "Clinical documentation & coding",
    items: [
      ["encounters.read", "View encounters"],
      ["encounters.write", "Document encounters"],
      ["encounters.sign", "Sign encounters"],
      ["coding.read", "View coding"],
      ["coding.write", "Enter or suggest codes"],
      ["coding.approve", "Approve coding"],
    ],
  },
  {
    title: "Revenue cycle",
    items: [
      ["charges.write", "Enter charges"],
      ["claims.read", "View claims"],
      ["claims.write", "Prepare claims"],
      ["claims.submit", "Submit claims"],
      ["payments.read", "View payments"],
      ["payments.post", "Post payments"],
      ["refunds.issue", "Issue refunds"],
      ["denials.manage", "Manage denials"],
      ["invoices.read", "View patient invoices"],
      ["sales.write", "Ring up desk sales"],
      ["catalog.manage", "Manage products, packages and prices"],
      ["reports.financial", "Financial reports"],
      ["reports.operational", "Operational reports"],
    ],
  },
  {
    title: "Administration",
    items: [
      ["users.manage", "Manage users and roles"],
      ["organization.manage", "Organization settings"],
      ["audit.read", "View audit logs"],
      ["integrations.manage", "Manage integrations"],
      ["system.monitor", "System monitoring"],
    ],
  },
  {
    title: "Personal",
    items: [
      ["self.portal", "Your own records, visits and bills"],
      ["ai.use", "MedBot AI assistant"],
    ],
  },
];

/**
 * "Verified" is only ever shown for an actual verification result; anything
 * else is shown as what it is (not checked, pending, failed...).
 */
export const ELIGIBILITY: Record<EligibilityStatus, { label: string; tone: StatusTone }> = {
  NOT_CHECKED: { label: "Not verified", tone: "neutral" },
  PENDING: { label: "Verification pending", tone: "pending" },
  VERIFIED_ACTIVE: { label: "Verified · active", tone: "success" },
  INACTIVE: { label: "Coverage inactive", tone: "danger" },
  INFORMATION_REQUIRED: { label: "Information required", tone: "warning" },
  FAILED: { label: "Verification failed", tone: "danger" },
  MANUAL_REVIEW: { label: "Under manual review", tone: "pending" },
};

export const LICENSE: Record<LicenseVerification, { label: string; tone: StatusTone }> = {
  NOT_VERIFIED: { label: "Not verified", tone: "neutral" },
  PENDING: { label: "Verification pending", tone: "pending" },
  VERIFIED: { label: "Verified", tone: "success" },
  EXPIRED: { label: "Expired", tone: "danger" },
  FAILED: { label: "Verification failed", tone: "danger" },
};

export function formatDate(iso: string | null | undefined, { utc = false } = {}): string {
  if (!iso) return "—";
  // Birth and coverage dates are calendar dates stored at UTC midnight.
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium", ...(utc ? { timeZone: "UTC" } : {}) });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** "Chrome on Windows" from a user-agent string, for the sessions list. */
export function describeDevice(userAgent: string | null): string {
  if (!userAgent) return "Unknown device";
  const browser =
    /Edg\//.test(userAgent) ? "Edge"
      : /OPR\//.test(userAgent) ? "Opera"
        : /Firefox\//.test(userAgent) ? "Firefox"
          : /Chrome\//.test(userAgent) ? "Chrome"
            : /Safari\//.test(userAgent) ? "Safari"
              : /node|undici/i.test(userAgent) ? "Script or API client"
                : "Browser";
  const os =
    /Windows/.test(userAgent) ? "Windows"
      : /iPhone|iPad/.test(userAgent) ? "iOS"
        : /Mac OS X/.test(userAgent) ? "macOS"
          : /Android/.test(userAgent) ? "Android"
            : /Linux/.test(userAgent) ? "Linux"
              : null;
  return os ? `${browser} on ${os}` : browser;
}

/* ---------- Encounters & coding ---------- */

export const ENCOUNTER_STATUS: Record<EncounterStatus, { label: string; tone: StatusTone }> = {
  OPEN: { label: "Draft", tone: "warning" },
  IN_PROGRESS: { label: "Draft", tone: "warning" },
  COMPLETED: { label: "Completed", tone: "neutral" },
  SIGNED: { label: "Signed", tone: "success" },
  AMENDED: { label: "Signed · amended", tone: "success" },
};

export const CODING_STATUS: Record<CodingStatus, { label: string; tone: StatusTone }> = {
  NOT_READY: { label: "Not signed yet", tone: "neutral" },
  READY_FOR_CODING: { label: "Ready for coding", tone: "info" },
  IN_REVIEW: { label: "Coding in review", tone: "pending" },
  QUERY_OPEN: { label: "Question to clinician", tone: "warning" },
  CODED: { label: "Coded", tone: "success" },
};

export const FOLLOW_UP_STATUS: Record<FollowUpStatus, { label: string; tone: StatusTone }> = {
  OPEN: { label: "To book", tone: "warning" },
  SCHEDULED: { label: "Booked", tone: "info" },
  COMPLETED: { label: "Done", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

/* ---------- Billing ---------- */

/** The hospital's own currency, with the other one beside it: "PKR 2,500.00 (≈ $9.03)". */
export { formatMoney } from "./money";

export const CLAIM_STATUS: Record<ClaimStatus, { label: string; tone: StatusTone }> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  VALIDATION_FAILED: { label: "Needs fixes", tone: "danger" },
  READY_FOR_REVIEW: { label: "Ready for review", tone: "info" },
  APPROVED: { label: "Approved · not submitted", tone: "pending" },
  SUBMITTED: { label: "Submitted", tone: "info" },
  ACKNOWLEDGED: { label: "Received by payer", tone: "info" },
  REJECTED: { label: "Rejected", tone: "danger" },
  IN_ADJUDICATION: { label: "In adjudication", tone: "pending" },
  DENIED: { label: "Denied", tone: "danger" },
  PARTIALLY_PAID: { label: "Partially paid", tone: "warning" },
  PAID: { label: "Paid", tone: "success" },
  CORRECTED: { label: "Being corrected", tone: "warning" },
  CLOSED: { label: "Closed", tone: "neutral" },
};

/**
 * What each claim status means and what the biller does next, in plain words. The next steps match the
 * actions the API allows in that status (see backend claim.service `can`).
 */
export const CLAIM_STATUS_GUIDE: Record<ClaimStatus, { meaning: string; next: string }> = {
  DRAFT: { meaning: "Made from a coded visit. Not checked yet.", next: "Run the claim check." },
  VALIDATION_FAILED: { meaning: "The claim check found errors.", next: "Fix the errors, then run the claim check again." },
  READY_FOR_REVIEW: { meaning: "Passed the claim check.", next: "Review it and approve it." },
  APPROVED: { meaning: "Approved, but not sent to the payer yet.", next: "Send it in an electronic claims file, or record a manual submission." },
  CORRECTED: { meaning: "Reopened to fix after a rejection or denial.", next: "Run the claim check, approve it and send it again." },
  SUBMITTED: { meaning: "Sent to the payer.", next: "Wait for the payer to confirm receipt, or record their response." },
  ACKNOWLEDGED: { meaning: "The payer confirmed they received it.", next: "Wait for the payer's decision." },
  IN_ADJUDICATION: { meaning: "The payer is deciding what to pay.", next: "Wait for payment, or record a denial." },
  PARTIALLY_PAID: { meaning: "Part of the payment is posted. The payer still owes the rest.", next: "Post the rest when it arrives, or record a denial." },
  REJECTED: { meaning: "Refused before processing, usually because of a data error.", next: "Correct and resubmit." },
  DENIED: { meaning: "The payer processed it and refused to pay.", next: "Correct and resubmit, appeal it in Rejections & Denials, or close it." },
  PAID: { meaning: "The payer has paid in full.", next: "Nothing more from the payer. Any patient share shows on the patient's bill." },
  CLOSED: { meaning: "Closed with a reason.", next: "No more work." },
};

export const PAYMENT_STATUS: Record<PaymentStatus, { label: string; tone: StatusTone }> = {
  RECEIVED: { label: "Not posted", tone: "warning" },
  POSTED: { label: "Posted", tone: "success" },
  RECONCILED: { label: "Reconciled", tone: "success" },
  EXCEPTION: { label: "Exception", tone: "danger" },
  REVERSED: { label: "Reversed", tone: "neutral" },
};

/** Built-in methods staff can pick when recording any payment. */
export const PAYMENT_METHOD_LABEL: Record<BuiltInPaymentMethod, string> = {
  EFT: "EFT / ACH",
  CHECK: "Check",
  VIRTUAL_CARD: "Virtual card",
  CARD: "Card",
  CASH: "Cash",
  OTHER: "Other",
};

const EXTRA_METHOD_LABEL: Record<string, string> = {
  GIFT_CARD: "Gift card",
  ACCOUNT_CREDIT: "Account credit",
  WRITE_OFF: "Write-off",
};

/** Label for any payment method, including the practice's own (shown as typed). */
export function paymentMethodLabel(method: PaymentMethod | string): string {
  return (PAYMENT_METHOD_LABEL as Record<string, string>)[method] ?? EXTRA_METHOD_LABEL[method] ?? method;
}

export const DENIAL_CATEGORY: Record<DenialCategory, string> = {
  ELIGIBILITY: "Eligibility",
  AUTHORIZATION: "Authorization",
  CODING: "Coding",
  MEDICAL_NECESSITY: "Medical necessity",
  MISSING_INFO: "Missing information",
  TIMELY_FILING: "Timely filing",
  DUPLICATE: "Duplicate",
  BUNDLING: "Bundling",
  OTHER: "Other",
};

export const APPEAL_STATUS: Record<AppealStatus, { label: string; tone: StatusTone }> = {
  NOT_STARTED: { label: "Not started", tone: "warning" },
  IN_PROGRESS: { label: "Appeal in progress", tone: "pending" },
  SUBMITTED: { label: "Appeal submitted", tone: "info" },
  WON: { label: "Won", tone: "success" },
  PARTIALLY_WON: { label: "Partly won", tone: "success" },
  LOST: { label: "Upheld by payer", tone: "danger" },
  WRITTEN_OFF: { label: "Written off", tone: "neutral" },
};

export const PAYER_TYPE_LABEL: Record<PayerType, string> = {
  COMMERCIAL: "Commercial",
  MEDICARE: "Medicare",
  MEDICAID: "Medicaid",
  OTHER_GOVERNMENT: "Other government",
  WORKERS_COMP: "Workers' comp",
  OTHER: "Other",
};

/** Where a claim status change came from, as shown in its history. */
export const CLAIM_EVENT_SOURCE: Record<string, string> = {
  SYSTEM: "MedSync",
  VALIDATION: "Validation",
  USER: "Staff",
  MANUAL: "Recorded by staff",
  PAYMENT: "Payment posting",
  CLEARINGHOUSE: "Clearinghouse",
  EDI_837: "837P claim file",
  EDI_835: "835 remittance",
};

/* ---------- Scheduling ---------- */

export const APPOINTMENT_STATUS: Record<AppointmentStatus, { label: string; tone: StatusTone }> = {
  SCHEDULED: { label: "Scheduled", tone: "info" },
  CONFIRMED: { label: "Confirmed", tone: "success" },
  CHECKED_IN: { label: "Checked in", tone: "warning" },
  IN_PROGRESS: { label: "In progress", tone: "pending" },
  COMPLETED: { label: "Completed", tone: "neutral" },
  CANCELLED: { label: "Cancelled", tone: "danger" },
  NO_SHOW: { label: "No-show", tone: "danger" },
};

/** Button label for moving an appointment into a status. */
export const TRANSITION_ACTION: Record<AppointmentStatus, string> = {
  SCHEDULED: "Schedule",
  CONFIRMED: "Confirm",
  CHECKED_IN: "Check in",
  IN_PROGRESS: "Start visit",
  COMPLETED: "Complete",
  CANCELLED: "Cancel",
  NO_SHOW: "No-show",
};

export const VISIT_TYPE_LABEL: Record<VisitType, string> = {
  NEW_PATIENT: "New patient",
  FOLLOW_UP: "Follow-up",
  ANNUAL_WELLNESS: "Annual wellness",
  SICK_VISIT: "Sick visit",
  PROCEDURE: "Procedure",
  TELEHEALTH: "Telehealth",
};

export const PROVIDER_AVAILABILITY_LABEL: Record<ProviderAvailability, { label: string; tone: StatusTone }> = {
  AVAILABLE: { label: "Accepting appointments", tone: "success" },
  UNAVAILABLE: { label: "Not accepting", tone: "neutral" },
  ON_LEAVE: { label: "On leave", tone: "warning" },
};

export function personName(person: { firstName?: string | null; lastName?: string | null; email?: string }): string {
  return [person.firstName, person.lastName].filter(Boolean).join(" ") || person.email || "Unknown";
}

/** "CLAIM_STATUS_CHANGED" -> "Claim status changed" */
export function humanizeAction(action: string): string {
  const text = action.toLowerCase().replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
