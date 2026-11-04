import type { ApiRole } from "./roles";

/**
 * Local demo accounts, one per portal, created by `npm run seed:demo` in backend/.
 * They exist only in a development database. The login pages offer them only when
 * NEXT_PUBLIC_DEMO_LOGIN=true at build time, so production builds never show them.
 */
export type DemoAccount = { email: string; password: string };

export const DEMO_PASSWORD = "Demo-Password-123";

const DEMO_EMAILS: Record<ApiRole, string> = {
  ADMIN: "demo.admin@medsync.test",
  DOCTOR: "demo.doctor@medsync.test",
  BILLING_SPECIALIST: "demo.billing@medsync.test",
  RECEPTIONIST: "demo.reception@medsync.test",
  PATIENT: "demo.patient@medsync.test",
};

export function demoAccountFor(role: ApiRole): DemoAccount | undefined {
  if (process.env.NEXT_PUBLIC_DEMO_LOGIN !== "true") return undefined;
  return { email: DEMO_EMAILS[role], password: DEMO_PASSWORD };
}

const DEMO_ORDER: ApiRole[] = ["ADMIN", "DOCTOR", "BILLING_SPECIALIST", "RECEPTIONIST", "PATIENT"];

/** Every demo account, for the general sign-in page; empty unless demo login is on. */
export function allDemoAccounts(): Array<DemoAccount & { role: ApiRole }> {
  if (process.env.NEXT_PUBLIC_DEMO_LOGIN !== "true") return [];
  return DEMO_ORDER.map((role) => ({ role, email: DEMO_EMAILS[role], password: DEMO_PASSWORD }));
}
