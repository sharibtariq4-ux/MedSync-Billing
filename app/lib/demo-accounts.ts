import type { ApiRole } from "./roles";

/**
 * Local demo accounts, one per portal, created by `npm run seed:demo` in backend/.
 * They exist only in a development database. The login pages offer them only when
 * NEXT_PUBLIC_DEMO_LOGIN=true at build time, so production builds never show them.
 */
/** hospital: the demo hospital's code (NEXT_PUBLIC_DEMO_HOSPITAL_CODE), for the "Your hospital" box. */
export type DemoAccount = { memberCode: string; email: string; password: string; hospital?: string };
const DEMO_HOSPITAL = process.env.NEXT_PUBLIC_DEMO_HOSPITAL_CODE || undefined;

export const DEMO_PASSWORD = "Demo-Password-123";

/** npm run seed:demo gives these accounts the same IDs every time. */
const DEMO_ACCOUNTS: Record<ApiRole, { memberCode: string; email: string }> = {
  ADMIN: { memberCode: "ADM-9001", email: "demo.admin@medsync.test" },
  DOCTOR: { memberCode: "DOC-9001", email: "demo.doctor@medsync.test" },
  BILLING_SPECIALIST: { memberCode: "BILL-9001", email: "demo.billing@medsync.test" },
  RECEPTIONIST: { memberCode: "REC-9001", email: "demo.reception@medsync.test" },
  PATIENT: { memberCode: "PAT-9001", email: "demo.patient@medsync.test" },
};

export function demoAccountFor(role: ApiRole): DemoAccount | undefined {
  if (process.env.NEXT_PUBLIC_DEMO_LOGIN !== "true") return undefined;
  return { ...DEMO_ACCOUNTS[role], password: DEMO_PASSWORD, hospital: DEMO_HOSPITAL };
}

const DEMO_ORDER: ApiRole[] = ["ADMIN", "DOCTOR", "BILLING_SPECIALIST", "RECEPTIONIST", "PATIENT"];

/** Every demo account, for the general sign-in page; empty unless demo login is on. */
export function allDemoAccounts(): Array<DemoAccount & { role: ApiRole }> {
  if (process.env.NEXT_PUBLIC_DEMO_LOGIN !== "true") return [];
  return DEMO_ORDER.map((role) => ({ role, ...DEMO_ACCOUNTS[role], password: DEMO_PASSWORD, hospital: DEMO_HOSPITAL }));
}
