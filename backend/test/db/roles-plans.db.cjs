/**
 * Stage 14 against the real database: one administrator per account, only the Super Admin can
 * add or appoint one, accounts can't reach each other, the Solo and Small Practice limits, the
 * usage counts ("Doctors: 2/5") and deleting an account without losing its records.
 * Creates its own accounts and deletes only those afterwards.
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
const { ChatService } = require("../../dist/practice-operations/chat/chat.service.js");
const { AppointmentService } = require("../../dist/front-desk/appointments/appointment.service.js");
const { InvitationService } = require("../../dist/access/invitations/invitation.service.js");
const { UserService } = require("../../dist/access/users/user.service.js");

if (process.env.NODE_ENV === "production") throw new Error("Never run these tests against production.");

const prisma = new PrismaClient();
const tag = randomUUID().slice(0, 8);
const PASSWORD = "correct horse battery";
const orgIds = [];
const notifications = { notifyUser: async () => undefined, notifyRoles: async () => undefined };
const settings = { JWT_ACCESS_SECRET: "s".repeat(40), DATA_ENCRYPTION_KEY: "d".repeat(40), FRONTEND_ORIGIN: "http://localhost:3000" };
const config = { get: (key, fallback) => settings[key] ?? fallback, getOrThrow: (key) => settings[key] };
const mail = { isConfigured: () => false, canSendContact: () => false, send: async () => undefined };
const jwt = new JwtService({ secret: settings.JWT_ACCESS_SECRET, signOptions: { expiresIn: "15m" } });

const profiles = new ProfilesService(prisma);
const auth = new AuthService(prisma, jwt, config, notifications, mail, {}, {}, profiles);
const appointments = new AppointmentService(prisma, notifications, { autoSendForAppointment: async () => undefined }, { onSlotFreed: async () => undefined });
const enrollment = new EnrollmentService(prisma, config, auth, profiles, {}, mail, notifications, appointments);
const panel = new PanelService(prisma, profiles, enrollment, new ChatService(prisma, notifications));
const invitations = new InvitationService(prisma, mail, config, profiles);
const users = new UserService(prisma, profiles);
enrollment.onModuleInit();

let hospital, small, solo, hospitalAdmin, smallAdmin, soloDoctor, superAdmin;

async function makeOrg(name, accountType) {
  const row = await prisma.organization.create({
    data: {
      name: `${name} ${tag}`, slug: `${name.toLowerCase()}-${tag}`, accountType, timezone: "Asia/Karachi",
      hospitalEmail: `${name.toLowerCase()}-${tag}@example.test`,
      subscription: { create: { cycle: "YEARLY", price: 100, currency: "USD", expiresAt: new Date(Date.now() + 30 * 86_400_000) } },
    },
  });
  orgIds.push(row.id);
  return row;
}

async function as(row) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: row.id }, include: { organization: true } });
  return {
    id: user.id, organizationId: user.organizationId, email: user.email, role: user.role, memberCode: user.memberCode, sessionId: "none",
    accountId: user.primaryUserId ?? user.id, isSuperAdmin: false, accountType: user.organization.accountType,
    permissions: permissionsForRole(user.role, user.organization.accountType),
  };
}

const makeUser = async (org, role, extra = {}) => prisma.user.create({
  data: { organizationId: org.id, email: `${randomUUID()}@example.test`, passwordHash: await hash(PASSWORD, 4), role, firstName: role, lastName: tag, emailVerifiedAt: new Date(), ...extra },
});

before(async () => {
  hospital = await makeOrg("RolesHospital", "HOSPITAL");
  small = await makeOrg("RolesSmall", "SMALL_PRACTICE");
  solo = await makeOrg("RolesSolo", "SOLO_DOCTOR");
  hospitalAdmin = await as(await makeUser(hospital, "ADMIN"));
  smallAdmin = await as(await makeUser(small, "ADMIN"));
  soloDoctor = await as(await makeUser(solo, "DOCTOR"));
  // Acting as the Super Admin. Their own rows aren't touched: it is only the flag the services check.
  superAdmin = { ...hospitalAdmin, isSuperAdmin: true };
});

after(async () => {
  const where = { organizationId: { in: orgIds } };
  const ids = (await prisma.user.findMany({ where, select: { id: true } })).map((row) => row.id);
  await prisma.memberIdAlias.deleteMany({ where: { userId: { in: ids } } });
  await prisma.emailVerificationCode.deleteMany({ where: { userId: { in: ids } } });
  await prisma.passwordResetToken.deleteMany({ where: { userId: { in: ids } } });
  for (const model of ["invitation", "enrollmentCode", "memberId", "session", "notification", "auditEvent", "patient", "provider"]) await prisma[model].deleteMany({ where });
  await prisma.user.deleteMany({ where: { ...where, primaryUserId: { not: null } } });
  await prisma.user.deleteMany({ where });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await prisma.$disconnect();
});

test("an account admin can't invite an administrator or make anyone one", async () => {
  await assert.rejects(invitations.create({ email: `${randomUUID()}@example.test`, role: "ADMIN" }, hospitalAdmin), /Only the Super Admin can add an administrator/);
  const made = await invitations.create({ email: `${randomUUID()}@example.test`, role: "RECEPTIONIST" }, hospitalAdmin);
  assert.ok(made.invitation, "other staff can still be invited");

  const desk = await makeUser(hospital, "RECEPTIONIST");
  await assert.rejects(users.update(desk.id, { role: "ADMIN" }, hospitalAdmin), /Only the Super Admin can make someone an administrator/);
  const second = await makeUser(hospital, "DOCTOR");
  const inactiveDoctor = await prisma.user.update({ where: { id: second.id }, data: { status: "INACTIVE" } });
  await assert.rejects(users.update(inactiveDoctor.id, { role: "ADMIN" }, hospitalAdmin), /Only the Super Admin/);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: desk.id } })).role, "RECEPTIONIST", "nothing changed");
});

test("the database keeps one administrator per account, even for direct inserts", async () => {
  await assert.rejects(makeUser(hospital, "ADMIN"), /MEDSYNC_LIMIT:ADMIN/);
  const desk = await makeUser(hospital, "RECEPTIONIST");
  await assert.rejects(prisma.user.update({ where: { id: desk.id }, data: { role: "ADMIN" } }), /MEDSYNC_LIMIT:ADMIN/);
  // An old administrator who was turned off doesn't count, and the account's own admin can still be edited.
  await prisma.user.update({ where: { id: hospitalAdmin.id }, data: { firstName: "Renamed" } });
  await assert.rejects(panel.createId({ role: "ADMIN", organizationId: hospital.id }, superAdmin), /already has an administrator/);
  await assert.rejects(panel.createId({ role: "ADMIN", organizationId: hospital.id }, hospitalAdmin), /Only the Super Admin/);
  await assert.rejects(panel.createId({ role: "ADMIN", organizationId: solo.id }, superAdmin), /Only Hospital and Small Practice/);
});

test("an admin can't reach another account, whatever organizationId they send", async () => {
  await assert.rejects(panel.usageOf(hospitalAdmin, small.id), /wasn't found/);
  await assert.rejects(panel.createId({ role: "RECEPTIONIST", organizationId: small.id }, hospitalAdmin), /wasn't found/);
  await assert.rejects(panel.deleteAccount(small.id, hospitalAdmin), /Only the Super Admin/);
  const own = await panel.usageOf(hospitalAdmin);
  assert.equal(own.organization.id, hospital.id, "without an organizationId it is their own account");
});

test("Small Practice: 2 receptionists, then the server refuses and the counts say 2/2", async () => {
  const before = await panel.usageOf(smallAdmin);
  assert.equal(before.packageName, "Clinic");
  assert.deepEqual(before.receptionists, { used: 0, allowed: 2 });
  assert.deepEqual(before.doctors.allowed, 5);
  assert.deepEqual(before.admins, { used: 1, allowed: 1 });

  const id = await panel.createId({ role: "RECEPTIONIST", organizationId: small.id }, smallAdmin);
  await makeUser(small, "RECEPTIONIST");
  const after = await panel.usageOf(smallAdmin);
  assert.deepEqual(after.receptionists, { used: 2, allowed: 2 }, "an unused ID and a person both take a place");
  await assert.rejects(panel.createId({ role: "RECEPTIONIST", organizationId: small.id }, smallAdmin), /limit|package|Upgrade/i);

  // The database counts people (the last line of defence): with the ID revoked, a second person
  // fits and a third is refused however they are added.
  await panel.deleteId(id.code, smallAdmin);
  await makeUser(small, "RECEPTIONIST");
  await assert.rejects(makeUser(small, "RECEPTIONIST"), /MEDSYNC_LIMIT:RECEPTIONIST/, "the database refuses too");
});

test("Solo: the doctor is the admin, with no receptionists", async () => {
  const permissions = permissionsForRole("DOCTOR", "SOLO_DOCTOR");
  for (const name of ["users.manage", "organization.manage", "audit.read"]) assert.ok(permissions.includes(name), name);
  assert.ok(!permissionsForRole("DOCTOR", "HOSPITAL").includes("users.manage"), "a hospital doctor is not an admin");

  const usage = await panel.usageOf(soloDoctor);
  assert.deepEqual(usage.doctors, { used: 1, allowed: 1 });
  assert.deepEqual(usage.receptionists, { used: 0, allowed: 0 });
  assert.deepEqual(usage.admins.allowed, 0, "no separate administrator");
  await assert.rejects(panel.createId({ role: "RECEPTIONIST", organizationId: solo.id }, soloDoctor), /limit|package|Upgrade/i);
  await assert.rejects(makeUser(solo, "RECEPTIONIST"), /MEDSYNC_LIMIT:RECEPTIONIST/);
});

test("deleting an account signs everyone out and keeps its records", async () => {
  const doomed = await makeOrg("RolesDoomed", "HOSPITAL");
  const person = await makeUser(doomed, "RECEPTIONIST");
  const patient = await prisma.patient.create({ data: { organizationId: doomed.id, firstName: "Kept", lastName: tag } });
  await auth.login({ identifier: person.email, password: PASSWORD }, {});

  await assert.rejects(panel.deleteAccount(doomed.id, hospitalAdmin), /Only the Super Admin/);
  await panel.deleteAccount(doomed.id, superAdmin);

  const row = await prisma.organization.findUniqueOrThrow({ where: { id: doomed.id } });
  assert.ok(row.deletedAt);
  assert.equal(row.status, "INACTIVE");
  assert.ok(await prisma.patient.findUnique({ where: { id: patient.id } }), "the patient's record is kept");
  assert.equal(await prisma.session.count({ where: { organizationId: doomed.id, revokedAt: null } }), 0, "signed out");
  await assert.rejects(auth.login({ identifier: person.email, password: PASSWORD }, {}));
  const listed = await panel.accounts({}, superAdmin);
  assert.ok(!listed.some((account) => account.id === doomed.id), "it is gone from the lists");
  assert.ok(await prisma.auditEvent.findFirst({ where: { organizationId: doomed.id, action: "ACCOUNT_DELETED" } }));
});
