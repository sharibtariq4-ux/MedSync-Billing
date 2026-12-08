// Website › shared logic (lib)
// What it does: The user roles, their labels and each role's home page.
export type ApiRole =
  | "ADMIN"
  | "DOCTOR"
  | "PATIENT"
  | "RECEPTIONIST"
  | "BILLING_SPECIALIST";

/** Workspace keys used by routes and the dashboard shell. */
export type WorkspaceRole = "admin" | "doctor" | "patient" | "receptionist" | "billing";

const WORKSPACE_BY_ROLE: Record<ApiRole, WorkspaceRole> = {
  ADMIN: "admin",
  DOCTOR: "doctor",
  PATIENT: "patient",
  RECEPTIONIST: "receptionist",
  BILLING_SPECIALIST: "billing",
};

const HOME_BY_WORKSPACE: Record<WorkspaceRole, string> = {
  admin: "/dashboard/admin",
  doctor: "/dashboard/doctor",
  patient: "/dashboard/patient",
  receptionist: "/dashboard/receptionist",
  billing: "/dashboard/billing",
};

export const ROLE_LABELS: Record<ApiRole, string> = {
  ADMIN: "Administrator",
  DOCTOR: "Doctor",
  PATIENT: "Patient",
  RECEPTIONIST: "Receptionist",
  BILLING_SPECIALIST: "Billing Specialist",
};

export function workspaceForRole(role: ApiRole): WorkspaceRole {
  return WORKSPACE_BY_ROLE[role];
}

export function workspaceHome(role: ApiRole): string {
  return HOME_BY_WORKSPACE[workspaceForRole(role)];
}

/**
 * Accept only same-site dashboard paths from ?next= so the login page cannot be
 * used as an open redirect.
 */
export function safeNextPath(value: string | null): string | null {
  if (!value || !value.startsWith("/dashboard") || value.startsWith("//") || value.includes("\\")) {
    return null;
  }
  return value;
}
