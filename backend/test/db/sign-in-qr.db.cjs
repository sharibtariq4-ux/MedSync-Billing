/**
 * Sign-in QR codes against the real database, for all five portals: made by the person or their
 * hospital's administrator, single use, short-lived, revocable, and bound to one hospital and role.
 * Creates its own hospitals and accounts and deletes only those afterwards.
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
const { SignInQrService } = require("../../dist/access/auth/sign-in-qr.service.js");

if (process.env.NODE_ENV === "production") throw new Error("Never run these tests against production.");

const prisma = new PrismaClient();
const tag = randomUUID().slice(0, 8);
const orgIds = [];
const settings = { JWT_ACCESS_SECRET: "q".repeat(40), PUBLIC_APP_URL: "https://medsync.example.test" };
const config = { get: (key, fallback) => settings[key] ?? fallback, getOrThrow: (key) => settings[key] };
const noMail = { isConfigured: () => false, send: async () => undefined };
const notifications = { notifyUser: async () => undefined, notifyRoles: async () => undefined };
const jwt = new JwtService({ secret: settings.JWT_ACCESS_SECRET, signOptions: { expiresIn: "15m" } });
const profiles = new ProfilesService(prisma);
const auth = new AuthService(prisma, jwt, config, notifications, noMail, {}, {}, profiles);
const qr = new SignInQrService(prisma, config, profiles, auth, noMail);
const client = { ipAddress: "203.0.113.9", userAgent: "Mozilla/5.0 (iPhone) Safari/604.1" };

let clinic, other;
const people = {};

async function makeOrg(name, accountType = "HOSPITAL") {
  const row = await prisma.organization.create({
    data: {
      name: `${name} ${tag}`, slug: `${name.toLowerCase()}-${tag}`, accountType, timezone: "UTC",
      subscription: { create: { cycle: "MONTHLY", price: 0, currency: "USD", expiresAt: new Date(Date.now() + 30 * 86_400_000) } },
    },
  });
  orgIds.push(row.id);
  return row;
}
const makeUser = async (org, role, extra = {}) => prisma.user.create({
  data: { organizationId: org.id, email: `${randomUUID()}@example.test`, passwordHash: await hash("unused password 1", 4), role, firstName: role, lastName: "Tester", emailVerifiedAt: new Date(), status: "ACTIVE", ...extra },
});
async function as(row, isSuperAdmin = false) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: row.id }, include: { organization: true } });
  return {
    id: user.id, organizationId: user.organizationId, email: user.email, role: user.role, memberCode: user.memberCode, sessionId: "none",
    accountId: user.primaryUserId ?? user.id, isSuperAdmin, accountType: user.organization.accountType, permissions: permissionsForRole(user.role, user.organization.accountType),
  };
}
const tokenOf = (made) => made.link.split("#")[1];
const notValid = (error) => error.response?.code === "QR_NOT_VALID";

before(async () => {
  clinic = await makeOrg("QrClinic");
  other = await makeOrg("QrOther");
  for (const role of ["ADMIN", "DOCTOR", "RECEPTIONIST", "BILLING_SPECIALIST", "PATIENT"]) people[role] = await makeUser(clinic, role);
  // A Super Admin (in a test platform workspace) with a profile in the clinic, as every Super Admin has.
  const platform = await makeOrg("QrPlatform", "PLATFORM");
  people.owner = await makeUser(platform, "ADMIN", { isSuperAdmin: true });
  people.ownerInClinic = await profiles.ensure(prisma, people.owner.id, clinic.id, { status: "ACTIVE" });
  people.otherAdmin = await makeUser(other, "ADMIN");
  people.pending = await makeUser(clinic, "BILLING_SPECIALIST", { status: "PENDING_APPROVAL" });
});

after(async () => {
  const where = { organizationId: { in: orgIds } };
  for (const model of ["signInQr", "loginEvent", "session", "auditEvent", "memberId", "patient", "provider"]) await prisma[model].deleteMany({ where });
  await prisma.user.deleteMany({ where: { ...where, primaryUserId: { not: null } } });
  await prisma.user.deleteMany({ where });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await prisma.$disconnect();
});

test("all five portals: a code is made, shown as a picture and link, previewed, and signs in once", async () => {
  const admin = await as(people.ADMIN);
  for (const role of ["ADMIN", "DOCTOR", "RECEPTIONIST", "BILLING_SPECIALIST", "PATIENT"]) {
    // The administrator makes their own code; everyone else's is made by the administrator here.
    const made = await qr.create(admin, role === "ADMIN" ? {} : { userId: people[role].id });
    assert.match(made.link, /^https:\/\/medsync\.example\.test\/qr-login#[A-Za-z0-9_-]{43}$/);
    assert.match(made.image, /^data:image\/png;base64,/);
    const stored = await prisma.signInQr.findUniqueOrThrow({ where: { id: made.id } });
    assert.ok(!stored.tokenHash.includes(tokenOf(made)), "only a hash is stored");
    assert.equal(stored.role, role);
    assert.ok(stored.expiresAt.getTime() - Date.now() <= 15 * 60_000 + 1000, "15 minutes by default");

    const seen = await qr.preview(tokenOf(made));
    assert.equal(seen.role, role);
    assert.equal(seen.hospital, clinic.name);
    assert.ok((await qr.preview(tokenOf(made))).role, "previewing doesn't use it up");

    const session = await qr.signIn(tokenOf(made), client);
    assert.ok(session.accessToken, `${role} signed in`);
    assert.equal(session.user.role, role);
    assert.equal(session.user.organizationId, clinic.id, "it opens this hospital");
    await assert.rejects(qr.signIn(tokenOf(made), client), notValid, "a used code can't be used again");
    await assert.rejects(qr.preview(tokenOf(made)), notValid);
  }
  assert.ok(await prisma.auditEvent.count({ where: { organizationId: clinic.id, action: "SIGN_IN_QR_USED" } }) >= 5);
});

test("anyone can make their own code from their portal, and see its status without the token", async () => {
  const doctor = await as(people.DOCTOR);
  const made = await qr.create(doctor, { minutes: 60 });
  const listed = await qr.list(doctor);
  assert.equal(listed.codes[0].id, made.id);
  assert.equal(listed.codes[0].status, "ACTIVE");
  assert.ok(!JSON.stringify(listed).includes(tokenOf(made)), "the token is never listed");
  await assert.rejects(qr.create(doctor, { minutes: 7 }), /15 minutes, 1 hour or 24 hours/);
  await assert.rejects(qr.create(doctor, { userId: people.BILLING_SPECIALIST.id }), /Only the hospital's administrator/);
});

test("expired, revoked and replaced codes don't work", async () => {
  const admin = await as(people.ADMIN);
  const expired = await qr.create(admin, { userId: people.RECEPTIONIST.id });
  await prisma.signInQr.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  await assert.rejects(qr.signIn(tokenOf(expired), client), notValid, "expired");

  const revoked = await qr.create(admin, { userId: people.RECEPTIONIST.id });
  assert.equal((await qr.revoke(admin, { userId: people.RECEPTIONIST.id, qrId: revoked.id })).revoked, 1);
  await assert.rejects(qr.signIn(tokenOf(revoked), client), notValid, "revoked");

  const first = await qr.create(admin, { userId: people.RECEPTIONIST.id });
  const second = await qr.create(admin, { userId: people.RECEPTIONIST.id });
  await assert.rejects(qr.signIn(tokenOf(first), client), notValid, "regenerating stops the old code");
  assert.ok((await qr.signIn(tokenOf(second), client)).accessToken);
  await assert.rejects(qr.signIn("A".repeat(43), client), notValid, "a made-up code");
  assert.ok(await prisma.auditEvent.count({ where: { organizationId: clinic.id, action: "SIGN_IN_QR_REFUSED" } }) >= 3);
});

test("two phones scanning the same code at once: only one gets in", async () => {
  const made = await qr.create(await as(people.ADMIN), { userId: people.PATIENT.id });
  const results = await Promise.allSettled([qr.signIn(tokenOf(made), client), qr.signIn(tokenOf(made), client), qr.signIn(tokenOf(made), client)]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
});

test("hospital and role isolation: no codes for other hospitals, other administrators or the Super Admin", async () => {
  const otherAdmin = await as(people.otherAdmin);
  await assert.rejects(qr.create(otherAdmin, { userId: people.BILLING_SPECIALIST.id }), /isn't in this hospital/);
  await assert.rejects(qr.list(otherAdmin, people.BILLING_SPECIALIST.id), /isn't in this hospital/);
  // Never for the Super Admin, not even their profile in a hospital.
  await assert.rejects(qr.create(await as(people.ADMIN), { userId: people.ownerInClinic.id }), /Super Admin signs in with their password/);
  await assert.rejects(qr.create(await as(people.ownerInClinic, true), {}), /Super Admin signs in with their password/);
  // Only the Super Admin may make one for a hospital's administrator.
  const forAdmin = await qr.create(await as(people.ownerInClinic, true), { userId: people.ADMIN.id });
  assert.equal((await qr.preview(tokenOf(forAdmin))).role, "ADMIN");
  await assert.rejects(qr.create(await as(people.DOCTOR), { userId: people.ADMIN.id }), /Only the hospital's administrator/);

  // A code made in one hospital only ever opens that hospital.
  const made = await qr.create(otherAdmin, {});
  const session = await qr.signIn(tokenOf(made), client);
  assert.equal(session.user.organizationId, other.id);

  // If the person's role changes, their old code stops working.
  const admin = await as(people.ADMIN);
  const biller = await makeUser(clinic, "BILLING_SPECIALIST");
  const forBiller = await qr.create(admin, { userId: biller.id });
  await prisma.user.update({ where: { id: biller.id }, data: { role: "RECEPTIONIST" } });
  await assert.rejects(qr.signIn(tokenOf(forBiller), client), notValid);
});

test("a code never skips the account checks: not approved, suspended or still on a temporary password", async () => {
  const admin = await as(people.ADMIN);
  await assert.rejects(qr.create(admin, { userId: people.pending.id }), /isn't active/);

  const nurse = await makeUser(clinic, "RECEPTIONIST");
  const made = await qr.create(admin, { userId: nurse.id });
  await prisma.user.update({ where: { id: nurse.id }, data: { status: "INACTIVE" } });
  await assert.rejects(qr.signIn(tokenOf(made), client), (error) => error.response?.code === "ACCESS_OFF");
  // Refused before being used up: once the account is back, the same code works.
  await prisma.user.update({ where: { id: nurse.id }, data: { status: "ACTIVE" } });
  assert.ok((await qr.signIn(tokenOf(made), client)).accessToken);

  const temp = await makeUser(clinic, "DOCTOR", { mustChangePassword: true });
  await assert.rejects(qr.create(admin, { userId: temp.id }), /temporary password/);
});
