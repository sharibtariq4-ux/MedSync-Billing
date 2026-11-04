/**
 * Creates (or resets) one ready-to-use demo account per portal in the development
 * organization named by DEFAULT_PRACTICE_CODE, so every workspace can be tried
 * without email verification or administrator approval.
 *
 *   npm run seed:demo
 *
 * Refuses to run when NODE_ENV=production. The accounts match app/lib/demo-accounts.ts.
 */
const { PrismaClient, UserRole, UserStatus } = require("@prisma/client");
const { hash } = require("bcryptjs");

const DEMO_PASSWORD = "Demo-Password-123";
const WEEKDAY_HOURS = [{ start: "09:00", end: "17:00" }];

const ACCOUNTS = [
  { role: UserRole.ADMIN, email: "demo.admin@medsync.test", firstName: "Avery", lastName: "Admin", jobTitle: "Practice Administrator" },
  { role: UserRole.DOCTOR, email: "demo.doctor@medsync.test", firstName: "Dana", lastName: "Doctor", jobTitle: "Family Physician" },
  { role: UserRole.BILLING_SPECIALIST, email: "demo.billing@medsync.test", firstName: "Blake", lastName: "Biller", jobTitle: "Billing Specialist" },
  { role: UserRole.RECEPTIONIST, email: "demo.reception@medsync.test", firstName: "Riley", lastName: "Reception", jobTitle: "Front Desk" },
  { role: UserRole.PATIENT, email: "demo.patient@medsync.test", firstName: "Pat", lastName: "Patient", jobTitle: null },
];

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Demo accounts are for development databases only (NODE_ENV=production).");
  }
  const slug = process.env.DEFAULT_PRACTICE_CODE;
  if (!slug) throw new Error("Set DEFAULT_PRACTICE_CODE in backend/.env to the development organization's code.");

  const prisma = new PrismaClient();
  try {
    const organization = await prisma.organization.findUnique({ where: { slug } });
    if (!organization) throw new Error(`No organization with code "${slug}". Run the organization setup first.`);
    // Demo accounts live in a development organization: mark it as sandbox (demo data only),
    // which is what lets MedBot read its records without a business associate agreement.
    if (!organization.isSandbox) await prisma.organization.update({ where: { id: organization.id }, data: { isSandbox: true } });

    const passwordHash = await hash(DEMO_PASSWORD, 12);
    const now = new Date();

    for (const account of ACCOUNTS) {
      await prisma.$transaction(async (tx) => {
        const existing = await tx.user.findUnique({ where: { email: account.email } });
        if (existing && existing.organizationId !== organization.id) {
          throw new Error(`${account.email} belongs to another organization; remove it first.`);
        }
        if (existing && existing.role !== account.role) {
          throw new Error(`${account.email} exists with role ${existing.role}; remove it first.`);
        }

        // Reset to a known, signed-in-able state on every run.
        const state = {
          passwordHash,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: existing?.emailVerifiedAt ?? now,
          passwordChangedAt: now,
          failedLoginCount: 0,
          lockedUntil: null,
        };
        const user = existing
          ? await tx.user.update({ where: { id: existing.id }, data: state })
          : await tx.user.create({
              data: {
                ...state,
                organizationId: organization.id,
                email: account.email,
                role: account.role,
                firstName: account.firstName,
                lastName: account.lastName,
                jobTitle: account.jobTitle,
              },
            });

        if (account.role === UserRole.DOCTOR) {
          const linked = await tx.provider.findFirst({ where: { userId: user.id } });
          if (!linked) {
            await tx.provider.create({
              data: {
                organizationId: organization.id,
                userId: user.id,
                fullName: `Dr. ${account.firstName} ${account.lastName}`,
                specialty: "Family Medicine",
                email: account.email,
                weeklySchedule: {
                  monday: WEEKDAY_HOURS,
                  tuesday: WEEKDAY_HOURS,
                  wednesday: WEEKDAY_HOURS,
                  thursday: WEEKDAY_HOURS,
                  friday: WEEKDAY_HOURS,
                },
              },
            });
          }
        }

        if (account.role === UserRole.PATIENT) {
          const linked = await tx.patient.findFirst({ where: { userId: user.id } });
          if (!linked) {
            await tx.patient.create({
              data: {
                organizationId: organization.id,
                userId: user.id,
                firstName: account.firstName,
                lastName: account.lastName,
                email: account.email,
              },
            });
          }
        }

        await tx.auditEvent.create({
          data: {
            organizationId: organization.id,
            actorUserId: user.id,
            action: existing ? "DEMO_ACCOUNT_RESET" : "DEMO_ACCOUNT_CREATED",
            entityType: "User",
            entityId: user.id,
            details: { role: account.role, source: "seed-demo" },
          },
        });
      });
      console.log(`  ${account.role.padEnd(18)} ${account.email}`);
    }

    console.log(`\nDemo accounts ready in "${organization.name}". Password for all: ${DEMO_PASSWORD}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
