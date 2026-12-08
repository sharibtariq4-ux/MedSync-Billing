/**
 * Starter keys against the real database: an administrator makes a key, someone with a new ID
 * signs in once with it, must choose their own password, and the key stops working for them.
 * Creates its own hospital and deletes only that afterwards.
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const { hash } = require("bcryptjs");
const { JwtService } = require("@nestjs/jwt");
const { permissionsForRole } = require("../../dist/access/auth/permissions.js");
const { ProfilesService } = require("../../dist/access/auth/profiles.service.js");
const { AuthService } = require("../../dist/access/auth/auth.service.js");
const { EnrollmentService } = require("../../dist/access/accounts/enrollment.service.js");
const { PanelService } = require("../../dist/access/accounts/panel.service.js");
const { StarterKeysService } = require("../../dist/access/accounts/starter-keys.service.js");
const { ChatService } = require("../../dist/practice-operations/chat/chat.service.js");
const { AppointmentService } = require("../../dist/front-desk/appointments/appointment.service.js");

if (process.env.NODE_ENV === "production") throw new Error("Never run these tests against production.");

const prisma = new PrismaClient();
const tag = randomUUID().slice(0, 8);
const notifications = { notifyUser: async () => undefined, notifyRoles: async () => undefined };
const settings = { JWT_ACCESS_SECRET: "s".repeat(40), DATA_ENCRYPTION_KEY: "d".repeat(40), FRONTEND_ORIGIN: "http://localhost:3000" };
const config = { get: (key, fallback) => settings[key] ?? fallback, getOrThrow: (key) => settings[key] };
const mail = { isConfigured: () => false, canSendContact: () => false };
const jwt = new JwtService({ secret: settings.JWT_ACCESS_SECRET, signOptions: { expiresIn: "15m" } });

const profiles = new ProfilesService(prisma);
const auth = new AuthService(prisma, jwt, config, notifications, mail, {}, {}, profiles);
const appointments = new AppointmentService(prisma, notifications, { autoSendForAppointment: async () => undefined }, { onSlotFreed: async () => undefined });
const enrollment = new EnrollmentService(prisma, config, auth, profiles, {}, mail, notifications, appointments);
const panel = new PanelService(prisma, profiles, enrollment, new ChatService(prisma, notifications));
const keys = new StarterKeysService(prisma);
enrollment.onModuleInit();

const client = { ipAddress: "127.0.0.1", userAgent: "test" };
let hospital, other, admin, otherAdmin;

async function makeOrg(name) {
  return prisma.organization.create({
    data: {
      name: `${name} ${tag}`, slug: `${name.toLowerCase()}-${tag}`, accountType: "HOSPITAL", timezone: "Asia/Karachi",
      hospitalEmail: `${name.toLowerCase()}-${tag}@example.test`,
      subscription: { create: { cycle: "YEARLY", price: 100, currency: "USD", expiresAt: new Date(Date.now() + 30 * 86_400_000) } },
    },
  });
}

async function as(row) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: row.id }, include: { organization: true, primaryUser: true } });
  return {
    id: user.id, organizationId: user.organizationId, email: user.email, role: user.role, memberCode: user.memberCode, sessionId: "none",
    accountId: user.primaryUserId ?? user.id, isSuperAdmin: false, accountType: user.organization.accountType,
    permissions: permissionsForRole(user.role, user.organization.accountType),
  };
}

const makeAdmin = async (org) => as(await prisma.user.create({
  data: { organizationId: org.id, email: `${randomUUID()}@example.test`, passwordHash: await hash("correct horse battery", 4), role: "ADMIN", firstName: "Admin", lastName: tag, emailVerifiedAt: new Date() },
}));

before(async () => {
  hospital = await makeOrg("Keyed");
  other = await makeOrg("Elsewhere");
  admin = await makeAdmin(hospital);
  otherAdmin = await makeAdmin(other);
});

after(async () => {
  const orgIds = [hospital.id, other.id];
  const where = { organizationId: { in: orgIds } };
  const users = (await prisma.user.findMany({ where, select: { id: true } })).map((row) => row.id);
  await prisma.memberIdAlias.deleteMany({ where: { userId: { in: users } } });
  for (const model of ["memberId", "session", "notification", "auditEvent", "patient", "starterKey"]) await prisma[model].deleteMany({ where });
  await prisma.user.deleteMany({ where: { ...where, primaryUserId: { not: null } } });
  await prisma.user.deleteMany({ where });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await prisma.$disconnect();
});

test("a key is shown once, only its fingerprint is kept, and at most five work at once", async () => {
  const made = await keys.create({ label: "Front desk" }, admin);
  assert.match(made.key, /^MSK-[2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  const row = await prisma.starterKey.findUniqueOrThrow({ where: { id: made.id } });
  assert.notEqual(row.keyHash, made.key);
  assert.ok(!JSON.stringify(await keys.list(admin)).includes(made.key), "the list never shows a key");
  await assert.rejects(keys.create({ key: "short1" }, admin), /at least 10/);
  for (let i = 0; i < 4; i += 1) await keys.create({}, admin);
  await assert.rejects(keys.create({}, admin), /Up to 5/);
  const { keys: listed } = await keys.list(admin);
  for (const key of listed.slice(1)) await keys.revoke(key.id, admin);
  await assert.rejects(keys.revoke(made.id, otherAdmin), /wasn't found/, "another hospital can't turn it off");
});

test("a new staff ID signs in once with the key, must choose a password, then the key no longer works", async () => {
  const key = (await keys.create({ key: "Welcome2026Shifa" }, admin)).key;
  const { code } = await panel.createId({ role: "RECEPTIONIST", organizationId: hospital.id, firstName: "Sana", lastName: tag }, { ...admin, isSuperAdmin: true });
  await assert.rejects(auth.login({ identifier: code, password: "WrongKey2026x" }, client), /incorrect/);

  const signedIn = await auth.login({ identifier: code, password: key }, client);
  const user = await prisma.user.findFirstOrThrow({ where: { memberCode: code } });
  assert.equal(user.status, "ACTIVE");
  assert.equal(user.mustChangePassword, true);
  assert.ok(signedIn, "a session opens");
  const me = await as(user);
  assert.deepEqual((await auth.currentUser(me)).firstSignIn, { needsEmail: true, confirmHospital: false });

  await assert.rejects(auth.chooseFirstPassword(me, { password: "my own long password" }, client), /email/);
  await auth.chooseFirstPassword(me, { password: "my own long password", email: `sana-${tag}@example.test` }, client);
  const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(after.mustChangePassword, false);
  assert.equal(after.email, `sana-${tag}@example.test`);
  assert.equal((await auth.currentUser(me)).firstSignIn, null);

  await assert.rejects(auth.login({ identifier: code, password: key }, client), /incorrect/, "the shared key can't open it again");
  assert.ok(await auth.login({ identifier: code, password: "my own long password" }, client));
  await assert.rejects(auth.chooseFirstPassword(me, { password: "another long password" }, client), /already set/);
});

test("a patient chart's ID works too, but not with another hospital's key or a turned-off key", async () => {
  const chart = await prisma.patient.create({ data: { organizationId: hospital.id, firstName: "Ahmed", lastName: tag, email: `ahmed-${tag}@example.test` } });
  const theirs = (await keys.create({}, otherAdmin)).key;
  await assert.rejects(auth.login({ identifier: chart.memberCode, password: theirs }, client), /incorrect/);

  const off = await keys.create({}, admin);
  await keys.revoke(off.id, admin);
  await assert.rejects(auth.login({ identifier: chart.memberCode, password: off.key }, client), /incorrect/);

  const live = (await keys.create({}, admin)).key;
  await auth.login({ identifier: chart.memberCode, password: live }, client);
  const linked = await prisma.patient.findUniqueOrThrow({ where: { id: chart.id } });
  assert.ok(linked.userId, "the chart is linked to the new account");
  const user = await prisma.user.findUniqueOrThrow({ where: { id: linked.userId } });
  assert.equal(user.role, "PATIENT");
  assert.equal(user.email, `ahmed-${tag}@example.test`, "the chart's own email is used");
  assert.deepEqual((await auth.currentUser(await as(user))).firstSignIn, { needsEmail: false, confirmHospital: false });
});

test("an administrator ID also needs its email, and every step is in the audit log", async () => {
  const key = (await keys.create({}, admin)).key;
  const email = `boss-${tag}@example.test`;
  // One administrator per account: the Super Admin turns the old one off before making a new Admin ID.
  await prisma.user.update({ where: { id: admin.id }, data: { status: "INACTIVE" } });
  const { code } = await panel.createId({ role: "ADMIN", organizationId: hospital.id, firstName: "Boss", lastName: tag, email }, { ...admin, isSuperAdmin: true });
  await assert.rejects(auth.login({ identifier: code, password: key, hospital: hospital.joinCode }, client), /incorrect/);
  await auth.login({ identifier: code, password: key, email, hospital: hospital.joinCode }, client);
  const actions = (await prisma.auditEvent.findMany({ where: { organizationId: hospital.id }, select: { action: true } })).map((row) => row.action);
  for (const action of ["STARTER_KEY_CREATED", "STARTER_KEY_REVOKED", "STARTER_KEY_SIGN_IN", "AUTH_FIRST_PASSWORD_SET"]) assert.ok(actions.includes(action), action);
});
