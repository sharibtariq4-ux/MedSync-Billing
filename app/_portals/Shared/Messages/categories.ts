// Shared by several portals › Messages
// Part of this tab: Message categories: their labels and which staff roles handle each one.
import type { MessageCategory } from "@/app/lib/api-client";
import type { ApiRole } from "@/app/lib/roles";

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
