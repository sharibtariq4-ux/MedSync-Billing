/**
 * Makes (or resets) the public demo hospital: a fictional hospital whose doctor, front desk,
 * biller and patient accounts appear as one-click buttons on the sign-in pages. There is no
 * demo administrator.
 *
 *   npm run seed:public-demo                 make it, or reset the four accounts
 *   npm run seed:public-demo -- --reset-data also remove the sample patients and add them again,
 *                                            with dates around today
 *
 * To use it on a server's database, run it with that DATABASE_URL. Then build the website with
 * NEXT_PUBLIC_DEMO_LOGIN=true so the sign-in pages show the buttons.
 *
 * Everyone shares these accounts, so the hospital is marked isPublicDemo: its people can't change
 * how they sign in, failed tries never pause the accounts, and nothing in it sends an email or a
 * text (see src/common/demo-mode.ts). Every person and record in it is made up. Only this
 * hospital is ever changed. The Super Admin isn't added to it, so no real name appears there.
 * The accounts match app/lib/demo-accounts.ts.
 */
const { PrismaClient, AccountType, UserRole, UserStatus } = require("@prisma/client");
const { hash } = require("bcryptjs");
const { loadSample } = require("./seed-sample.cjs");

const DEMO_PASSWORD = "Demo-Password-123";
const HOSPITAL = {
  name: "MedSync Demo Hospital (fictional)",
  slug: "medsync-public-demo",
  hospitalEmail: "hospital.demo@medsync.test",
  timezone: "America/Chicago",
};
const HOURS = [{ start: "09:00", end: "17:00" }];
const ACCOUNTS = [
  { role: UserRole.DOCTOR, code: "DOC-9900", email: "doctor.demo@medsync.test", firstName: "Dana", lastName: "Doctor", jobTitle: "Family Physician" },
  { role: UserRole.RECEPTIONIST, code: "REC-9900", email: "frontdesk.demo@medsync.test", firstName: "Riley", lastName: "Reception", jobTitle: "Front Desk" },
  { role: UserRole.BILLING_SPECIALIST, code: "BILL-9900", email: "biller.demo@medsync.test", firstName: "Blake", lastName: "Biller", jobTitle: "Billing Specialist" },
  { role: UserRole.PATIENT, code: "PAT-9900", email: "patient.demo@medsync.test", firstName: "Pat", lastName: "Patient", jobTitle: null },
];

async function main() {
  const prisma = new PrismaClient();
  try {
    const org = await hospital(prisma);
    const passwordHash = await hash(DEMO_PASSWORD, 12);
    const now = new Date();
    for (const account of ACCOUNTS) await resetAccount(prisma, org.id, account, passwordHash, now);

    await loadSample(prisma, org, {
      reset: process.argv.includes("--reset-data"),
      staff: { doctor: "DOC-9900", frontDesk: "REC-9900", biller: "BILL-9900" },
      currentDates: true,
    });
    await patientVisit(prisma, org);

    const { joinCode } = await prisma.organization.findUniqueOrThrow({ where: { id: org.id }, select: { joinCode: true } });
    console.log(`\n${HOSPITAL.name} is ready. Hospital code: ${joinCode ?? "(none)"}`);
    for (const account of ACCOUNTS) console.log(`  ${account.role.padEnd(18)} ${account.code}`);
    console.log(`Password for all (shown on the sign-in pages): ${DEMO_PASSWORD}`);
  } finally {
    await prisma.$disconnect();
  }
}

/** The demo hospital: found by its flag, or made with a free package that doesn't run out. */
async function hospital(prisma) {
  const found = await prisma.organization.findMany({ where: { isPublicDemo: true } });
  if (found.length > 1) throw new Error("More than one hospital is marked as the public demo. Fix that first.");
  if (found[0]) {
    console.log(`Using ${found[0].name}.`);
    return prisma.organization.update({ where: { id: found[0].id }, data: { isSandbox: true, status: "ACTIVE", requireTwoFactor: false } });
  }
  if (await prisma.organization.count({ where: { slug: HOSPITAL.slug } })) {
    throw new Error(`A hospital "${HOSPITAL.slug}" exists but isn't marked as the public demo. Check it before going on.`);
  }
  const plan = await prisma.packagePlan.findUniqueOrThrow({ where: { type: AccountType.HOSPITAL } });
  const now = new Date();
  const org = await prisma.organization.create({
    data: {
      name: HOSPITAL.name,
      slug: HOSPITAL.slug,
      accountType: AccountType.HOSPITAL,
      hospitalEmail: HOSPITAL.hospitalEmail,
      timezone: HOSPITAL.timezone,
      currency: "USD",
      isSandbox: true,
      isPublicDemo: true,
      allowPatientSelfRegistration: false,
      // Made up: a test EIN and NPI, and the 555 phone range.
      taxId: "12-3456789",
      billingNpi: "1234567893",
      streetAddress: "100 Main St",
      city: "Springfield",
      region: "IL",
      postalCode: "62701",
      phone: "+12175550100",
      subscription: {
        create: { cycle: "MONTHLY", price: 0, currency: plan.currency, startsAt: now, expiresAt: new Date(now.getTime() + 10 * 365 * 86_400_000), trial: false },
      },
    },
  });
  await prisma.auditEvent.create({ data: { organizationId: org.id, action: "ACCOUNT_CREATED", entityType: "Organization", entityId: org.id, details: { type: "HOSPITAL", by: "seed-public-demo", publicDemo: true } } });
  console.log(`Made ${org.name}.`);
  return org;
}

/** Makes the account, or puts it back to a known state that signs in with the demo password. */
async function resetAccount(prisma, organizationId, account, passwordHash, now) {
  const elsewhere = await prisma.user.findFirst({
    where: { OR: [{ memberCode: account.code }, { loginEmail: account.email }], NOT: { organizationId } },
    select: { id: true },
  });
  if (elsewhere) throw new Error(`${account.code} or ${account.email} is already used by another hospital. Nothing was changed for it.`);

  await prisma.$transaction(async (tx) => {
    const existing = await tx.user.findFirst({ where: { organizationId, memberCode: account.code } });
    if (existing && existing.role !== account.role) throw new Error(`${account.code} has the role ${existing.role}.`);
    const state = {
      passwordHash,
      status: UserStatus.ACTIVE,
      email: account.email,
      firstName: account.firstName,
      lastName: account.lastName,
      jobTitle: account.jobTitle,
      phone: null,
      emailVerifiedAt: existing?.emailVerifiedAt ?? now,
      passwordChangedAt: now,
      mustChangePassword: false,
      tempPasswordExpiresAt: null,
      failedLoginCount: 0,
      lockedUntil: null,
      blockedAt: null,
      accessOffBy: null,
      rejectedAt: null,
      chatEnabled: true,
      totpSecret: null,
      totpPendingSecret: null,
      totpEnabledAt: null,
      totpLastStep: null,
      totpRecoveryHashes: [],
      memberCode: account.code,
    };
    const user = existing
      ? await tx.user.update({ where: { id: existing.id }, data: state })
      : await tx.user.create({ data: { ...state, organizationId, role: account.role } });

    if (account.role === UserRole.DOCTOR && !(await tx.provider.findFirst({ where: { userId: user.id } }))) {
      await tx.provider.create({
        data: {
          organizationId, userId: user.id, fullName: `Dr. ${account.firstName} ${account.lastName}`, specialty: "Family Medicine", email: account.email, npi: "1351779768",
          weeklySchedule: { monday: HOURS, tuesday: HOURS, wednesday: HOURS, thursday: HOURS, friday: HOURS },
        },
      });
    }
    if (account.role === UserRole.PATIENT && !(await tx.patient.findFirst({ where: { userId: user.id } }))) {
      await tx.patient.create({
        data: { organizationId, userId: user.id, firstName: account.firstName, lastName: account.lastName, email: account.email, dateOfBirth: new Date("1985-04-12T00:00:00Z"), phone: "(217) 555-0190" },
      });
    }
    // Others may be signed in to these shared accounts right now: those sessions are left alone.
    await tx.auditEvent.create({
      data: { organizationId, actorUserId: user.id, action: existing ? "DEMO_ACCOUNT_RESET" : "DEMO_ACCOUNT_CREATED", entityType: "User", entityId: user.id, details: { role: account.role, source: "seed-public-demo" } },
    });
  }, { timeout: 30_000 });
}

/** Gives the demo patient an upcoming visit, so their portal has something to show. */
async function patientVisit(prisma, org) {
  const patient = await prisma.patient.findFirst({ where: { organizationId: org.id, memberCode: "PAT-9900" } });
  const doctor = await prisma.user.findFirst({ where: { organizationId: org.id, memberCode: "DOC-9900" }, select: { providerProfile: { select: { id: true } } } });
  const frontDesk = await prisma.user.findFirst({ where: { organizationId: org.id, memberCode: "REC-9900" }, select: { id: true } });
  const providerId = doctor?.providerProfile?.id;
  if (!patient || !providerId || !frontDesk) return;
  const now = new Date();
  if (await prisma.appointment.count({ where: { organizationId: org.id, patientId: patient.id, startsAt: { gt: now } } })) return;
  // The next weekday at 10:00 Chicago time (UTC-6 in winter, UTC-5 in summer; 16:00 UTC is 10 or 11).
  const day = new Date(now.getTime() + 2 * 86_400_000);
  while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
  const startsAt = new Date(`${day.toISOString().slice(0, 10)}T16:00:00Z`);
  await prisma.appointment.create({
    data: {
      organizationId: org.id, patientId: patient.id, providerId, createdById: frontDesk.id,
      startsAt, endsAt: new Date(startsAt.getTime() + 30 * 60_000), visitType: "FOLLOW_UP", reason: "Blood pressure check", status: "SCHEDULED",
    },
  });
  console.log("Booked a visit for the demo patient.");
}

main().catch((error) => {
  console.error(String(error.message ?? error).replace(/postgres(ql)?:\/\/\S+/g, "postgres://…"));
  process.exit(1);
});
