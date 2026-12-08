// API › Platform › common · helper · used by: all portals
// What it does: Which features and portals each plan includes.
import { AccountType, PackagePlan, Prisma, Subscription, UserRole } from "@prisma/client";

/** Extra features a package can include. The Super Admin turns them on or off per package. */
export const FEATURES = ["EMAIL_SHARING", "WHATSAPP_SHARING", "QR_CODES", "LOGIN_ACTIVITY"] as const;
export type Feature = (typeof FEATURES)[number];

export const FEATURE_NAMES: Record<Feature, string> = {
  EMAIL_SHARING: "Send IDs by email",
  WHATSAPP_SHARING: "Send IDs by WhatsApp",
  QR_CODES: "Patient QR codes",
  LOGIN_ACTIVITY: "Login activity",
};

export const ROLE_PORTAL_NAMES: Record<UserRole, string> = {
  ADMIN: "Admin",
  DOCTOR: "Doctor",
  RECEPTIONIST: "Receptionist",
  BILLING_SPECIALIST: "Biller",
  PATIENT: "Patient",
};

type Limits = { doctors: number | null; receptionists: number | null; billers: number | null; patientsPerMonth: number | null; admins: number | null };

/** What one account may use: its package, with any limits the Super Admin set for it. null = no limit. */
export type Entitlements = {
  type: AccountType;
  planName: string;
  limits: Limits;
  /** Each limit says whether it is the account's own (set by the Super Admin) rather than the package's. */
  custom: Record<keyof Omit<Limits, "admins">, boolean>;
  portals: UserRole[];
  features: Feature[];
};

type Own = Pick<Subscription, "maxDoctors" | "maxReceptionists" | "maxBillers" | "maxPatientsPerMonth"> | null | undefined;

export function entitlementsFrom(plan: PackagePlan, own: Own): Entitlements {
  const pick = (mine: number | null | undefined, theirs: number | null) => (mine === null || mine === undefined ? theirs : mine);
  const limits: Limits = {
    doctors: pick(own?.maxDoctors, plan.maxDoctors),
    receptionists: pick(own?.maxReceptionists, plan.maxReceptionists),
    billers: pick(own?.maxBillers, plan.maxBillers),
    patientsPerMonth: pick(own?.maxPatientsPerMonth, plan.maxPatientsPerMonth),
    admins: plan.maxAdmins,
  };
  // A role with no places has no portal, even if the package has one.
  const seats: Partial<Record<UserRole, number | null>> = {
    DOCTOR: limits.doctors,
    RECEPTIONIST: limits.receptionists,
    BILLING_SPECIALIST: limits.billers,
    PATIENT: limits.patientsPerMonth,
  };
  return {
    type: plan.type,
    planName: plan.name,
    limits,
    custom: {
      doctors: own?.maxDoctors != null,
      receptionists: own?.maxReceptionists != null,
      billers: own?.maxBillers != null,
      patientsPerMonth: own?.maxPatientsPerMonth != null,
    },
    portals: plan.portals.filter((role) => seats[role] !== 0),
    features: plan.features.filter((name): name is Feature => (FEATURES as readonly string[]).includes(name)),
  };
}

type Client = Prisma.TransactionClient | { organization: Prisma.TransactionClient["organization"] };

/** The account's entitlements, or null for the Super Admin's own workspace (which has no package). */
export async function entitlementsOf(client: Client, organizationId: string): Promise<Entitlements | null> {
  const org = await client.organization.findUnique({
    where: { id: organizationId },
    select: { accountType: true, subscription: true },
  });
  if (!org || org.accountType === AccountType.PLATFORM) return null;
  const plan = await (client as Prisma.TransactionClient).packagePlan.findUnique({ where: { type: org.accountType } });
  return plan ? entitlementsFrom(plan, org.subscription) : null;
}

/** How many people of a role the account may have. undefined: that role has no limit to count (patients, admins). */
export function seatLimit(entitlements: Entitlements, role: UserRole): number | null | undefined {
  if (role === UserRole.DOCTOR) return entitlements.limits.doctors;
  if (role === UserRole.RECEPTIONIST) return entitlements.limits.receptionists;
  if (role === UserRole.BILLING_SPECIALIST) return entitlements.limits.billers;
  return undefined;
}

export function upgradeMessage(what: string) {
  return `${what} isn't in this hospital's plan. Upgrade your plan to use it.`;
}
