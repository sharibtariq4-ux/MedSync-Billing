// API › Platform › common · helper · used by: all portals
// What it does: A hospital's plan and trial: whether it is active and what to say when it has ended.
import { AccountType, UserRole } from "@prisma/client";
import type { AuthenticatedUser } from "../../access/auth/auth.types";
import type { PrismaService } from "../prisma/prisma.service";

/** Every new hospital, solo doctor or agency. Patients get 30 days, set by a database trigger. */
export const ACCOUNT_TRIAL_DAYS = 7;
const DAY = 86_400_000;

export const addDaysTo = (from: Date, days: number) => new Date(from.getTime() + days * DAY);

export type Plan = { kind: "PATIENT" | "ACCOUNT"; trial: boolean; endsAt: Date; ended: boolean; daysLeft: number };

function plan(kind: Plan["kind"], trial: boolean, endsAt: Date): Plan {
  const left = endsAt.getTime() - Date.now();
  return { kind, trial, endsAt, ended: left <= 0, daysLeft: Math.max(0, Math.ceil(left / DAY)) };
}

/** The patient's own plan, or the account's package for everyone else. Null when there's no end date. */
export async function planOf(prisma: PrismaService, user: AuthenticatedUser): Promise<Plan | null> {
  if (user.role === UserRole.PATIENT) {
    const main = await prisma.user.findUnique({ where: { id: user.accountId }, select: { planUntil: true, planTrial: true } });
    return main?.planUntil ? plan("PATIENT", main.planTrial, main.planUntil) : null;
  }
  if (user.accountType === AccountType.PLATFORM) return null;
  const row = await prisma.subscription.findUnique({ where: { organizationId: user.organizationId }, select: { trial: true, expiresAt: true } });
  return row ? plan("ACCOUNT", row.trial, row.expiresAt) : null;
}

export function presentPatientPlan(main: { planUntil: Date | null; planTrial: boolean } | null | undefined) {
  return main?.planUntil ? { endsAt: main.planUntil, trial: main.planTrial, ended: main.planUntil <= new Date() } : null;
}

/** What to tell someone whose plan ended. Records, visits and bills stay open. */
export function planEndedMessage(ended: Plan): string {
  const what = ended.trial ? "free trial" : ended.kind === "PATIENT" ? "plan" : "package";
  return ended.kind === "PATIENT"
    ? `Your ${what} has ended, so the AI assistant is off. Ask MedSync to extend it. Your records, appointments and bills still work.`
    : `This account's ${what} has ended, so the AI assistant is off and nobody new can be added. Ask the Super Admin to renew it. Everything else still works.`;
}
