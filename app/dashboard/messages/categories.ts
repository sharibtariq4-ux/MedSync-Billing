import type { MessageCategory } from "../../lib/api-client";
import type { ApiRole } from "../../lib/roles";

export const CATEGORY_LABEL: Record<MessageCategory, string> = {
  GENERAL: "General question",
  APPOINTMENTS: "Appointments",
  CLINICAL: "Health question for my care team",
  BILLING: "Billing and insurance",
};

/** Short names for staff lists and routing. */
export const TEAM_LABEL: Record<MessageCategory, string> = {
  GENERAL: "Front desk",
  APPOINTMENTS: "Front desk · scheduling",
  CLINICAL: "Clinicians",
  BILLING: "Billing",
};

/** Mirrors the server's routing: which categories each staff role works. */
export const STAFF_CATEGORIES: Partial<Record<ApiRole, MessageCategory[]>> = {
  RECEPTIONIST: ["APPOINTMENTS", "GENERAL"],
  DOCTOR: ["CLINICAL"],
  BILLING_SPECIALIST: ["BILLING"],
};
