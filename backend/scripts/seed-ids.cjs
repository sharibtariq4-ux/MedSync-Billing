/**
 * Adds a few unused sign-up IDs to the development hospital, so the whole flow can be tried:
 * Admin gives an ID -> the person signs up -> the Admin approves -> the person logs in.
 *
 *   npm run seed:ids             add up to 3 unused IDs for each staff role, and 2 patient IDs
 *   npm run seed:ids -- --reset  revoke the unused sample IDs first, then add new ones
 *
 * Staff IDs (DOC-, REC-, BILL-) work for the hospital's ID expiry setting (14 days unless changed).
 * Patient IDs (PAT-) are empty charts: make a QR code for one on the Patient QR page, or sign up
 * without a QR and wait for the front desk to approve. Prints each ID and the hospital code.
 * Refuses to run when NODE_ENV=production.
 */
const { PrismaClient } = require("@prisma/client");

const NOTE = "Sample ID (seed:ids)";
const PER_ROLE = 3;
const PATIENTS = 2;
const ROLES = ["DOCTOR", "RECEPTIONIST", "BILLING_SPECIALIST"];

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Never add sample IDs to production.");
  const slug = process.env.DEFAULT_PRACTICE_CODE;
  if (!slug) throw new Error("Set DEFAULT_PRACTICE_CODE in backend/.env to the development organization's code.");
  const prisma = new PrismaClient();
  try {
    const org = await prisma.organization.findUnique({ where: { slug } });
    if (!org) throw new Error(`No organization with code "${slug}".`);
    const admin = await prisma.user.findFirst({ where: { organizationId: org.id, role: "ADMIN", status: "ACTIVE", deletedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (!admin) throw new Error("This hospital has no active administrator to list as the IDs' creator.");
    const now = new Date();
    if (process.argv.includes("--reset")) {
      const { count } = await prisma.memberId.updateMany({ where: { organizationId: org.id, note: NOTE, status: "AVAILABLE" }, data: { status: "DELETED" } });
      console.log(`Revoked ${count} unused sample IDs.`);
    }

    const made = [];
    for (const role of ROLES) {
      const have = await prisma.memberId.count({
        where: { organizationId: org.id, role, note: NOTE, status: "AVAILABLE", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      });
      for (let i = have; i < PER_ROLE; i += 1) {
        const row = await prisma.$transaction(async (tx) => {
          const [{ code }] = await tx.$queryRaw`SELECT medsync_next_id(${role}::text) AS code`;
          return tx.memberId.create({
            data: { code, organizationId: org.id, role, note: NOTE, createdById: admin.id, expiresAt: new Date(now.getTime() + org.idExpiryDays * 86_400_000) },
          });
        });
        made.push([role, row.code]);
      }
    }

    // Patient IDs waiting for their patient: a chart with no name and no login yet.
    const charts = await prisma.patient.count({ where: { organizationId: org.id, userId: null, firstName: "", lastName: "" } });
    for (let i = charts; i < PATIENTS; i += 1) {
      const chart = await prisma.patient.create({ data: { organizationId: org.id, firstName: "", lastName: "" }, select: { memberCode: true } });
      made.push(["PATIENT", chart.memberCode]);
    }

    console.log(`Hospital: ${org.name}`);
    console.log(`Hospital code: ${org.joinCode ?? "(none)"}${org.hospitalEmail ? `   Hospital email: ${org.hospitalEmail}` : ""}`);
    if (!made.length) console.log("The sample IDs are already there. Use --reset to make new ones.");
    for (const [role, code] of made) console.log(`  ${role.padEnd(18)} ${code}`);
    const open = await prisma.memberId.findMany({
      where: { organizationId: org.id, note: NOTE, status: "AVAILABLE", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      orderBy: [{ role: "asc" }, { code: "asc" }],
      select: { role: true, code: true },
    });
    console.log(`Unused sample staff IDs now: ${open.map((row) => row.code).join(", ") || "none"}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
