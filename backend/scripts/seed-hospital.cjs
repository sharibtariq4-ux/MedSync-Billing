/**
 * Gives one hospital its email and WhatsApp number, read from backend/.env so they never sit in
 * the code:
 *
 *   SEED_HOSPITAL_EMAIL=...        the hospital email (sign-in notices go here)
 *   SEED_HOSPITAL_WHATSAPP=...     the hospital's WhatsApp number, e.g. +92 300 1234567 or 0300...
 *   SEED_HOSPITAL_CODE=...         optional: which hospital, by its code or its slug.
 *                                  Defaults to DEFAULT_PRACTICE_CODE.
 *
 *   npm run seed:hospital
 *
 * If the Super Admin's own workspace still holds that email, it is moved to the hospital (the
 * workspace doesn't need one; the Super Admin's sign-in email doesn't change).
 * The hospital's administrator can change both later in Admin > Hospital Settings.
 */
const { PrismaClient } = require("@prisma/client");

function phone(value) {
  const digits = (value ?? "").replace(/[^0-9]/g, "");
  if (digits.length < 7) throw new Error("SEED_HOSPITAL_WHATSAPP isn't a phone number. Use +92 300 1234567 or 03001234567.");
  return digits.startsWith("0") ? `+92${digits.slice(1)}` : `+${digits}`;
}

async function main() {
  const email = process.env.SEED_HOSPITAL_EMAIL?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Set SEED_HOSPITAL_EMAIL in backend/.env.");
  const whatsapp = process.env.SEED_HOSPITAL_WHATSAPP ? phone(process.env.SEED_HOSPITAL_WHATSAPP) : null;
  const which = (process.env.SEED_HOSPITAL_CODE || process.env.DEFAULT_PRACTICE_CODE || "").trim();
  if (!which) throw new Error("Set SEED_HOSPITAL_CODE (or DEFAULT_PRACTICE_CODE) in backend/.env.");
  const prisma = new PrismaClient();
  try {
    const org = await prisma.organization.findFirst({ where: { OR: [{ slug: which }, { joinCode: which.toUpperCase() }] } });
    if (!org) throw new Error(`No hospital with code or slug "${which}".`);
    const holder = await prisma.organization.findFirst({ where: { hospitalEmail: email, id: { not: org.id } }, select: { id: true, accountType: true, name: true } });
    if (holder && holder.accountType !== "PLATFORM") throw new Error(`Another hospital (${holder.name}) already uses that email. Change it there first.`);
    await prisma.$transaction(async (tx) => {
      if (holder) await tx.organization.update({ where: { id: holder.id }, data: { hospitalEmail: null } });
      await tx.organization.update({ where: { id: org.id }, data: { hospitalEmail: email, ...(whatsapp ? { whatsappNumber: whatsapp } : {}) } });
      await tx.auditEvent.create({ data: { organizationId: org.id, action: "HOSPITAL_EMAIL_CHANGED", entityType: "Organization", entityId: org.id, details: { from: org.hospitalEmail, to: email, by: "seed:hospital" } } });
    });
    const fresh = await prisma.organization.findUniqueOrThrow({ where: { id: org.id }, select: { name: true, joinCode: true } });
    console.log(`${fresh.name}: hospital email and WhatsApp number saved. Hospital code: ${fresh.joinCode ?? "(none)"}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
