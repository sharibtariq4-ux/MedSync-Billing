/**
 * The Super Admin (ADM-0001) manages every account, package and portal.
 * Set SUPER_ADMIN_EMAIL in backend/.env first, then run these with the API stopped:
 *
 *   npm run admin:create      makes the Super Admin and asks for a password
 *   npm run admin:password    sets a new password (it signs them out everywhere)
 *
 * Optional profile details, read when it runs. Don't save the CNIC in a file:
 *   SUPER_ADMIN_FIRST_NAME, SUPER_ADMIN_LAST_NAME, SUPER_ADMIN_FATHER_NAME, SUPER_ADMIN_GENDER,
 *   SUPER_ADMIN_PHONE and SUPER_ADMIN_EMERGENCY_PHONE (with the country code, such as +92...),
 *   SUPER_ADMIN_CNIC, SUPER_ADMIN_ADDRESS, and SUPER_ADMIN_WORKSPACE_CODE (such as HOSP-0001).
 *
 * With no terminal (a server or deploy step), put SUPER_ADMIN_PASSWORD in the environment for
 * that one run, then remove it. It is never saved anywhere but as a hash.
 *
 * `--no-password` makes the account without a usable password, so someone else can prepare
 * it. Nobody can sign in until `npm run admin:password` is run.
 *
 * Passwords are never shown or saved, only their hash. If the Super Admin already exists,
 * admin:create changes nothing about them: it only makes sure they can open every account.
 */
const readline = require("node:readline");
const { randomBytes } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const { hash } = require("bcryptjs");
const { parsePhoneNumberFromString } = require("libphonenumber-js");
const { ProfilesService } = require("../dist/access/auth/profiles.service.js");
const { encryptNationalId } = require("../dist/platform/common/national-id.js");

const ID = "ADM-0001";

function askHidden(question) {
  if (!process.stdin.isTTY) throw new Error("Run this in a terminal window, so you can type the password.");
  return new Promise((resolve, reject) => {
    const input = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let hide = false;
    const write = input._writeToOutput.bind(input);
    input._writeToOutput = (text) => {
      if (!hide) write(text);
    };
    input.on("SIGINT", () => {
      input.close();
      reject(new Error("Cancelled."));
    });
    input.question(question, (answer) => {
      input.close();
      process.stdout.write("\n");
      resolve(answer);
    });
    hide = true;
  });
}

async function askPassword() {
  // For a one-time setup where nobody can type (a server, a deploy step): read it from the
  // environment. Remove SUPER_ADMIN_PASSWORD from the .env file once it has run.
  const fromEnv = process.env.SUPER_ADMIN_PASSWORD;
  if (fromEnv) {
    if (fromEnv.length < 12 || fromEnv.length > 128) throw new Error("SUPER_ADMIN_PASSWORD must have 12 to 128 characters.");
    console.log("Using the password in SUPER_ADMIN_PASSWORD. Remove it from the .env file now.");
    return hash(fromEnv, 12);
  }
  const password = await askHidden("Choose the Super Admin password (at least 12 characters; nothing shows as you type): ");
  if (password.length < 12 || password.length > 128) throw new Error("The password must have 12 to 128 characters.");
  if ((await askHidden("Type it again: ")) !== password) throw new Error("The passwords don't match. Run this again.");
  return hash(password, 12);
}

const setting = (name) => process.env[`SUPER_ADMIN_${name}`]?.trim() || undefined;

function phone(name) {
  const value = setting(name);
  if (!value) return undefined;
  const parsed = parsePhoneNumberFromString(value);
  if (!parsed?.isValid()) throw new Error(`SUPER_ADMIN_${name} isn't a valid phone number. Include the country code, such as +92.`);
  return parsed.number;
}

/** The optional details, checked before anything is saved. */
function profile() {
  const text = (name, max) => {
    const value = setting(name);
    if (value && value.length > max) throw new Error(`SUPER_ADMIN_${name} can have at most ${max} characters.`);
    return value;
  };
  const cnic = setting("CNIC")?.replace(/[\s-]/g, "");
  if (cnic && !/^\d{13}$/.test(cnic)) throw new Error("SUPER_ADMIN_CNIC must have 13 digits.");
  const code = setting("WORKSPACE_CODE")?.toUpperCase();
  if (code && !/^[A-Z0-9]{2,12}-\d{3,6}$/.test(code)) throw new Error("SUPER_ADMIN_WORKSPACE_CODE must look like HOSP-0001.");
  const gender = text("GENDER", 40);
  if (gender && !["Male", "Female", "Other"].includes(gender)) throw new Error("SUPER_ADMIN_GENDER must be Male, Female or Other.");
  return {
    user: {
      firstName: text("FIRST_NAME", 80) ?? "Super",
      lastName: text("LAST_NAME", 80) ?? "Admin",
      fatherName: text("FATHER_NAME", 120),
      gender,
      phone: phone("PHONE"),
      emergencyPhone: phone("EMERGENCY_PHONE"),
      address: text("ADDRESS", 200),
      // Encrypted with DATA_ENCRYPTION_KEY, like every other CNIC.
      nationalIdEncrypted: cnic ? encryptNationalId(cnic, process.env.DATA_ENCRYPTION_KEY) : undefined,
    },
    code,
  };
}

async function setPassword(prisma) {
  const admin = await prisma.user.findFirst({ where: { isSuperAdmin: true, primaryUserId: null }, select: { id: true, organizationId: true, loginId: true } });
  if (!admin) throw new Error("There's no Super Admin yet. Run npm run admin:create first.");
  const passwordHash = await askPassword();
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: admin.id }, data: { passwordHash, passwordChangedAt: now, failedLoginCount: 0, lockedUntil: null } });
    // Every hospital profile of the Super Admin, so no old sign-in keeps working.
    const profiles = await tx.user.findMany({ where: { OR: [{ id: admin.id }, { primaryUserId: admin.id }] }, select: { id: true } });
    await tx.session.updateMany({ where: { userId: { in: profiles.map((row) => row.id) }, revokedAt: null }, data: { revokedAt: now, revokedReason: "PASSWORD_CHANGED" } });
    await tx.auditEvent.create({ data: { organizationId: admin.organizationId, actorUserId: admin.id, action: "SUPER_ADMIN_PASSWORD_SET", entityType: "User", entityId: admin.id } });
  });
  console.log(`Password saved. On the Admin sign-in page, use ${admin.loginId ?? ID}, the Super Admin's email and this password.`);
}

async function create(prisma, email, withoutPassword) {
  const profiles = new ProfilesService(prisma);
  const existing = await prisma.user.findFirst({ where: { isSuperAdmin: true, primaryUserId: null }, select: { loginEmail: true } });
  if (existing && existing.loginEmail !== email) throw new Error("A Super Admin with a different email already exists. Nothing was changed.");
  if (!existing) {
    const details = profile();
    if (await prisma.user.count({ where: { loginEmail: email } })) throw new Error("That email already belongs to another account. Use a different email for the Super Admin.");
    if (await prisma.user.count({ where: { memberCode: ID } })) throw new Error(`${ID} is already used by another account.`);
    if (details.code && (await prisma.organization.count({ where: { joinCode: details.code, accountType: { not: "PLATFORM" } } }))) {
      throw new Error(`${details.code} is already a hospital's code. Choose another one.`);
    }
    // A random hash that no password can match. admin:password replaces it.
    const passwordHash = withoutPassword ? await hash(randomBytes(32).toString("base64url"), 12) : await askPassword();
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      let platform =
        (await tx.organization.findFirst({ where: { accountType: "PLATFORM" } })) ??
        (await tx.organization.create({
          data: { name: "MedSync Platform", slug: "medsync-platform", accountType: "PLATFORM", allowPatientSelfRegistration: false, hospitalEmail: email },
        }));
      if (details.code && platform.joinCode !== details.code) {
        platform = await tx.organization.update({ where: { id: platform.id }, data: { joinCode: details.code } });
      }
      const user = await tx.user.create({
        data: {
          organizationId: platform.id,
          email,
          passwordHash,
          role: "ADMIN",
          status: "ACTIVE",
          memberCode: ID,
          isSuperAdmin: true,
          ...details.user,
          // Whoever can edit the server's settings chose this address.
          emailVerifiedAt: now,
          ...(withoutPassword ? {} : { passwordChangedAt: now }),
        },
      });
      await tx.auditEvent.create({
        data: { organizationId: platform.id, actorUserId: user.id, action: "SUPER_ADMIN_CREATED", entityType: "User", entityId: user.id },
      });
    });
    console.log(`Super Admin created. Their ID is ${ID}.${withoutPassword ? " Nobody can sign in until you run npm run admin:password." : ""}`);
  }
  const accounts = await prisma.organization.findMany({ where: { accountType: { not: "PLATFORM" } }, select: { id: true } });
  for (const account of accounts) await profiles.addSuperAdminsTo(prisma, account.id);
  console.log(`The Super Admin can open ${accounts.length} account${accounts.length === 1 ? "" : "s"}.`);
}

async function main() {
  const prisma = new PrismaClient();
  try {
    if (process.argv.includes("--password")) return await setPassword(prisma);
    const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Set SUPER_ADMIN_EMAIL in backend/.env to the Super Admin's email address.");
    await create(prisma, email, process.argv.includes("--no-password"));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
