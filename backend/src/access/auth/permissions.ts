// API › Access › auth · helper · used by: all portals (sign-in)
// What it does: The list of permissions and which role has which: the main role-based access table for the API.
import { AccountType, UserRole } from "@prisma/client";

/**
 * Fine-grained permissions. Roles map to permissions here, on the server only;
 * the frontend receives the resolved list from GET /auth/me and uses it for
 * navigation, but every endpoint enforces it independently.
 */
export const Permission = {
  PatientsRead: "patients.read",
  PatientsWrite: "patients.write",
  PatientsInvite: "patients.invite",
  ClinicalRead: "clinical.read",
  ClinicalWrite: "clinical.write",
  ProvidersRead: "providers.read",
  ProvidersManage: "providers.manage",
  ScheduleManageOwn: "schedule.manage_own",
  AppointmentsRead: "appointments.read",
  AppointmentsWrite: "appointments.write",
  EncountersRead: "encounters.read",
  EncountersWrite: "encounters.write",
  EncountersSign: "encounters.sign",
  CodingRead: "coding.read",
  CodingWrite: "coding.write",
  CodingApprove: "coding.approve",
  ChargesWrite: "charges.write",
  ClaimsRead: "claims.read",
  ClaimsWrite: "claims.write",
  ClaimsSubmit: "claims.submit",
  PaymentsRead: "payments.read",
  PaymentsPost: "payments.post",
  RefundsIssue: "refunds.issue",
  DenialsManage: "denials.manage",
  InvoicesRead: "invoices.read",
  /** Ring up desk sales, sell gift cards and packages, take payment for them. */
  SalesWrite: "sales.write",
  /** Set prices, products, stock, packages and memberships. */
  CatalogManage: "catalog.manage",
  ReportsFinancial: "reports.financial",
  ReportsOperational: "reports.operational",
  UsersManage: "users.manage",
  OrganizationManage: "organization.manage",
  AuditRead: "audit.read",
  IntegrationsManage: "integrations.manage",
  SystemMonitor: "system.monitor",
  SelfPortal: "self.portal",
  AiUse: "ai.use",
} as const;

export type Permission = (typeof Permission)[keyof typeof Permission];

const P = Permission;

/**
 * Administrators manage the organization but do not receive clinical-record
 * access by default; clinical access must be granted explicitly and is audited.
 */
export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  ADMIN: [
    P.PatientsRead, P.PatientsWrite, P.PatientsInvite,
    P.ProvidersRead, P.ProvidersManage,
    P.AppointmentsRead, P.AppointmentsWrite,
    P.ClaimsRead, P.PaymentsRead, P.InvoicesRead,
    P.ReportsFinancial, P.ReportsOperational,
    P.UsersManage, P.OrganizationManage, P.AuditRead,
    P.IntegrationsManage, P.SystemMonitor, P.AiUse,
    P.SalesWrite, P.CatalogManage,
  ],
  DOCTOR: [
    P.PatientsRead, P.ClinicalRead, P.ClinicalWrite,
    P.ProvidersRead, P.ScheduleManageOwn,
    P.AppointmentsRead, P.AppointmentsWrite,
    P.EncountersRead, P.EncountersWrite, P.EncountersSign,
    P.CodingRead, P.CodingWrite,
    P.ReportsOperational, P.AiUse,
  ],
  RECEPTIONIST: [
    P.PatientsRead, P.PatientsWrite, P.PatientsInvite,
    P.ProvidersRead,
    P.AppointmentsRead, P.AppointmentsWrite,
    P.InvoicesRead, P.SalesWrite, P.AiUse,
  ],
  BILLING_SPECIALIST: [
    P.PatientsRead, P.ProvidersRead, P.AppointmentsRead,
    P.EncountersRead,
    P.CodingRead, P.CodingWrite, P.CodingApprove,
    P.ChargesWrite, P.ClaimsRead, P.ClaimsWrite, P.ClaimsSubmit,
    P.PaymentsRead, P.PaymentsPost, P.RefundsIssue, P.DenialsManage,
    P.InvoicesRead, P.ReportsFinancial, P.SalesWrite, P.CatalogManage, P.AiUse,
  ],
  PATIENT: [P.SelfPortal, P.AiUse],
};

/**
 * A solo doctor runs the account alone: one account that is the doctor, the biller and the
 * account's administrator.
 */
export function permissionsForRole(role: UserRole, accountType: AccountType = AccountType.HOSPITAL): Permission[] {
  if (role === UserRole.DOCTOR && accountType === AccountType.SOLO_DOCTOR) {
    return [...new Set([...ROLE_PERMISSIONS.DOCTOR, ...ROLE_PERMISSIONS.BILLING_SPECIALIST, ...ROLE_PERMISSIONS.ADMIN])];
  }
  return [...ROLE_PERMISSIONS[role]];
}
