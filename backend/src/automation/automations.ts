/**
 * MedSync's built-in automations. They are fixed rules an administrator can turn
 * on or off, never arbitrary scripts. None of them sends anything outside
 * MedSync: they re-check records, create in-app notifications and, when enabled,
 * assign denials. Statements, submissions and appeals are never sent automatically.
 */
export type Cadence = { type: "daily"; hour: number } | { type: "hourly" };

export type AutomationDefinition = {
  key: AutomationKey;
  name: string;
  description: string;
  /** Who is told, or what changes. */
  effect: string;
  cadence: Cadence;
  defaultEnabled: boolean;
};

export const AUTOMATION_KEYS = [
  "CLAIM_RECHECK",
  "FILING_DEADLINE_ALERTS",
  "APPEAL_DEADLINE_REMINDERS",
  "ELIGIBILITY_REMINDERS",
  "UNSIGNED_NOTE_REMINDERS",
  "DENIAL_AUTO_ASSIGN",
  "APPOINTMENT_REMINDERS",
  "REVIEW_REQUESTS",
  "MEMBERSHIP_DUES",
  "BALANCE_REMINDERS",
] as const;
export type AutomationKey = (typeof AUTOMATION_KEYS)[number];

export const AUTOMATIONS: AutomationDefinition[] = [
  {
    key: "CLAIM_RECHECK",
    name: "Nightly claim re-check",
    description: "Re-runs the claim checks on every claim that hasn't been submitted, so filing deadlines, coverage dates and new denial patterns show up without anyone opening the claim.",
    effect: "Updates each claim's check results and readiness; a claim can move between \"Fix\" and \"Ready for review\".",
    cadence: { type: "daily", hour: 2 },
    defaultEnabled: true,
  },
  {
    key: "FILING_DEADLINE_ALERTS",
    name: "Filing deadline alerts",
    description: "Warns when an unsubmitted claim is 30, 14 and 7 days from the payer's filing deadline.",
    effect: "In-app notification to the claim's assignee, or to billing staff when it's unassigned. Once per threshold.",
    cadence: { type: "daily", hour: 7 },
    defaultEnabled: true,
  },
  {
    key: "APPEAL_DEADLINE_REMINDERS",
    name: "Appeal deadline reminders",
    description: "Reminds about open denials 14, 7 and 3 days before the appeal deadline.",
    effect: "In-app notification to the denial's assignee, or to billing staff when it's unassigned. Once per threshold.",
    cadence: { type: "daily", hour: 7 },
    defaultEnabled: true,
  },
  {
    key: "ELIGIBILITY_REMINDERS",
    name: "Insurance verification reminders",
    description: "Each morning, counts visits in the next two days whose insurance isn't verified or was last verified more than 30 days ago.",
    effect: "One in-app notification a day to the front desk, linking to My work. Nothing is checked with payers automatically.",
    cadence: { type: "daily", hour: 7 },
    defaultEnabled: true,
  },
  {
    key: "UNSIGNED_NOTE_REMINDERS",
    name: "Unsigned note reminders",
    description: "Reminds clinicians about draft visit notes still unsigned after 72 hours, and again after 7 days.",
    effect: "In-app notification to the note's clinician.",
    cadence: { type: "daily", hour: 8 },
    defaultEnabled: true,
  },
  {
    key: "DENIAL_AUTO_ASSIGN",
    name: "Spread new denials across billing staff",
    description: "Assigns each unassigned open denial to the active billing specialist with the fewest open denials.",
    effect: "Sets the denial's assignee and notifies them in-app. Recorded in the audit log.",
    cadence: { type: "hourly" },
    defaultEnabled: false,
  },
  {
    key: "APPOINTMENT_REMINDERS",
    name: "Appointment reminders for patients",
    description: "Reminds patients about visits in the next 24 hours, including any forms still to complete.",
    effect: "In-app notification for patients with a portal account, an email when email delivery (Resend) is configured, and a text for patients who agreed to texts when text messaging (Twilio) is configured.",
    cadence: { type: "hourly" },
    defaultEnabled: false,
  },
  {
    key: "REVIEW_REQUESTS",
    name: "Ask patients to rate their visit",
    description: "After a completed visit, asks patients with a portal account to rate it (once per visit).",
    effect: "In-app request in the patient portal. Turn on review requests in Organization Settings first. Low ratings notify administrators.",
    cadence: { type: "hourly" },
    defaultEnabled: false,
  },
  {
    key: "MEMBERSHIP_DUES",
    name: "Membership dues and package expiry",
    description: "Raises an invoice for each membership when its next period starts, and marks packages past their expiry date as expired.",
    effect: "Creates an unpaid dues sale on the patient's account and notifies patients with a portal account. Nothing is charged automatically: take payment at the desk.",
    cadence: { type: "daily", hour: 6 },
    defaultEnabled: false,
  },
  {
    key: "BALANCE_REMINDERS",
    name: "Balance reminders for patients",
    description: "Reminds patients who owe money after insurance or for desk sales: a week before a statement is due, on the due date, and two weeks after.",
    effect: "In-app notification for patients with a portal account, and an email when email delivery (Resend) is configured. Patients in collections or on an active payment plan are skipped.",
    cadence: { type: "daily", hour: 10 },
    defaultEnabled: false,
  },
];

export function automationDefinition(key: string): AutomationDefinition | undefined {
  return AUTOMATIONS.find((automation) => automation.key === key);
}

export function describeCadence(cadence: Cadence): string {
  if (cadence.type === "hourly") return "Every hour";
  const hour = cadence.hour % 12 === 0 ? 12 : cadence.hour % 12;
  return `Daily at ${hour}:00 ${cadence.hour < 12 ? "AM" : "PM"} (practice time)`;
}
