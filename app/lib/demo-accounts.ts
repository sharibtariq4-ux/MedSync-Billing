// Website › shared logic (lib)
// What it does: The public demo hospital's shared sign-in accounts, shown on sign-in pages only when demo login is turned on.
import type { ApiRole } from "./roles";

/**
 * The public demo hospital's shared accounts, made by `npm run seed:public-demo` in backend/:
 * a fictional hospital where emails and texts are off and sign-in details can't be changed.
 * The sign-in pages offer them only when NEXT_PUBLIC_DEMO_LOGIN=true at build time.
 * There is no demo administrator.
 */
/** hospital: what goes in the "Your hospital" box (the demo hospital's email, or NEXT_PUBLIC_DEMO_HOSPITAL_CODE). */
export type DemoAccount = { memberCode: string; password: string; hospital: string };
const DEMO_HOSPITAL = process.env.NEXT_PUBLIC_DEMO_HOSPITAL_CODE || "hospital.demo@medsync.test";

export const DEMO_PASSWORD = "Demo-Password-123";

/** npm run seed:public-demo gives these accounts the same IDs every time. */
const DEMO_ACCOUNTS: Partial<Record<ApiRole, string>> = {
  DOCTOR: "DOC-9900",
  RECEPTIONIST: "REC-9900",
  BILLING_SPECIALIST: "BILL-9900",
  PATIENT: "PAT-9900",
};

const DEMO_ORDER: ApiRole[] = ["DOCTOR", "RECEPTIONIST", "BILLING_SPECIALIST", "PATIENT"];

const demoOn = () => process.env.NEXT_PUBLIC_DEMO_LOGIN === "true";

/** The demo account for one portal; none for the Admin portal. */
export function demoAccountFor(role: ApiRole): DemoAccount | undefined {
  const memberCode = DEMO_ACCOUNTS[role];
  if (!demoOn() || !memberCode) return undefined;
  return { memberCode, password: DEMO_PASSWORD, hospital: DEMO_HOSPITAL };
}

/** Every demo account, for the general sign-in page; empty unless demo login is on. */
export function allDemoAccounts(): Array<DemoAccount & { role: ApiRole }> {
  if (!demoOn()) return [];
  return DEMO_ORDER.map((role) => ({ role, memberCode: DEMO_ACCOUNTS[role]!, password: DEMO_PASSWORD, hospital: DEMO_HOSPITAL }));
}
