/**
 * Stage 15 against the real database: "Your hospital" on every sign-in, one sign-in notice per
 * login, per-account limits, the test checkout (hospital + administrator + temporary password),
 * the administrator's first sign-in, and sending IDs only from your own hospital.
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
const { LoginNoticeService } = require("../../dist/access/auth/login-notice.service.js");
const { SuperAdminBootstrap } = require("../../dist/access/auth/super-admin-bootstrap.js");
const { ProvisioningService } = require("../../dist/access/accounts/provisioning.service.js");
const { SuperAdminService } = require("../../dist/access/accounts/super-admin.js");
const { HospitalToolsService } = require("../../dist/access/accounts/hospital-tools.js");
const { PurchaseService } = require("../../dist/access/purchases/purchase.module.js");
const { TestPaymentProvider } = require("../../dist/access/purchases/payment-provider.js");
const { VerificationService } = require("../../dist/access/auth/verification.service.js");
const { AccessHelpService } = require("../../dist/access/accounts/access-help.service.js");

if (process.env.NODE_ENV === "production") throw new Error("Never run these tests against production.");

const prisma = new PrismaClient();
const tag = randomUUID().slice(0, 8);
const PASSWORD = "correct horse battery";
const orgIds = [];
const notifications = { notifyUser: async () => undefined, notifyRoles: async () => undefined };
const settings = { JWT_ACCESS_SECRET: "s".repeat(40), DATA_ENCRYPTION_KEY: "d".repeat(40), FRONTEND_ORIGIN: "http://localhost:3000", TEST_CHECKOUT: "on" };
const config = { get: (key, fallback) => settings[key] ?? fallback, getOrThrow: (key) => settings[key] };
/** Sign-in itself runs without email (no verification step); the notices and shares use a mailbox that records what was sent. */
const noMail = { isConfigured: () => false, canSendContact: () => false, send: async () => undefined };
const sent = [];
const mailbox = { isConfigured: () => true, assertConfigured: () => undefined, canSendContact: () => false, send: async (message) => void sent.push(message) };
const jwt = new JwtService({ secret: settings.JWT_ACCESS_SECRET, signOptions: { expiresIn: "15m" } });

const profiles = new ProfilesService(prisma);
const notices = new LoginNoticeService(prisma, mailbox);
const auth = new AuthService(prisma, jwt, config, notifications, noMail, {}, {}, profiles, notices);
const provisioning = new ProvisioningService(prisma, profiles, noMail, notifications, config);
const owner = new SuperAdminService(prisma, provisioning);
const tools = new HospitalToolsService(prisma, mailbox, config);
const purchases = new PurchaseService(prisma, config, provisioning, new TestPaymentProvider());
const help = new AccessHelpService(prisma, config, profiles, {}, new VerificationService(prisma, config, mailbox), mailbox);
const client = { ipAddress: "127.0.0.1", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36" };

let clinic, other, clinicAdmin, doctor, biller;
const flush = () => new Promise((resolve) => setTimeout(resolve, 300));
/** Waits (up to 5 seconds) for background work, such as the sign-in emails, to finish. */
async function waitFor(check) {
  for (let i = 0; i < 50 && !(await check()); i++) await new Promise((resolve) => setTimeout(resolve, 100));
}

async function makeOrg(name, accountType = "SMALL_PRACTICE") {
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

const makeUser = async (org, role, extra = {}) => prisma.user.create({
  data: { organizationId: org.id, email: `${randomUUID()}@example.test`, passwordHash: await hash(PASSWORD, 4), role, firstName: role, lastName: tag, emailVerifiedAt: new Date(), ...extra },
});

async function as(row, isSuperAdmin = false) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: row.id }, include: { organization: true } });
  return {
    id: user.id, organizationId: user.organizationId, email: user.email, role: user.role, memberCode: user.memberCode, sessionId: "none",
    accountId: user.primaryUserId ?? user.id, isSuperAdmin, accountType: user.organization.accountType,
    permissions: permissionsForRole(user.role, user.organization.accountType),
  };
}

before(async () => {
  clinic = await makeOrg("LoginClinic");
  other = await makeOrg("LoginOther");
  clinicAdmin = await makeUser(clinic, "ADMIN");
  doctor = await makeUser(clinic, "DOCTOR");
  biller = await makeUser(clinic, "BILLING_SPECIALIST");
});

after(async () => {
  const where = { organizationId: { in: orgIds.filter(Boolean) } };
  const ids = (await prisma.user.findMany({ where, select: { id: true } })).map((row) => row.id);
  await prisma.memberIdAlias.deleteMany({ where: { userId: { in: ids } } });
  await prisma.emailVerificationCode.deleteMany({ where: { userId: { in: ids } } });
  await prisma.passwordResetToken.deleteMany({ where: { userId: { in: ids } } });
  for (const model of ["purchase", "loginEvent", "invitation", "enrollmentCode", "memberId", "session", "notification", "auditEvent", "patient", "provider"]) await prisma[model].deleteMany({ where });
  await prisma.user.deleteMany({ where: { ...where, primaryUserId: { not: null } } });
  await prisma.user.deleteMany({ where });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds.filter(Boolean) } } });
  await prisma.$disconnect();
});

test("every portal asks for the hospital, and checks the person belongs to it", async () => {
  const login = (data) => auth.login({ identifier: doctor.email, password: PASSWORD, portal: "DOCTOR", ...data }, client);
  await assert.rejects(login({}), (error) => error.response?.code === "HOSPITAL_REQUIRED");
  await assert.rejects(login({ hospital: "NOPE-000000" }), /We couldn't find that hospital\. Check the email or code with the hospital\./);
  await assert.rejects(login({ hospital: other.joinCode }), (error) => error.response?.code === "NOT_IN_HOSPITAL");
  assert.ok((await login({ hospital: clinic.hospitalEmail.toUpperCase() })).accessToken, "the hospital email works");
  assert.ok((await login({ hospital: clinic.joinCode.toLowerCase() })).accessToken, "and the code, in any case");
  await assert.rejects(login({ hospital: clinic.joinCode, portal: "BILLING_SPECIALIST" }), /portal/i, "the role must match the portal");

  // Administrators: the code only, never the email.
  const admin = (data) => auth.login({ identifier: clinicAdmin.memberCode, email: clinicAdmin.email, password: PASSWORD, portal: "ADMIN", ...data }, client);
  await assert.rejects(admin({ hospital: clinic.hospitalEmail }), (error) => error.response?.code === "HOSPITAL_CODE_REQUIRED");
  assert.ok((await admin({ hospital: clinic.joinCode })).accessToken);
});

test("each sign-in is recorded once and emailed once to the hospital email; reloading adds nothing", async () => {
  await prisma.loginEvent.deleteMany({ where: { organizationId: clinic.id } });
  sent.length = 0;
  await auth.login({ identifier: doctor.email, password: PASSWORD, portal: "DOCTOR", hospital: clinic.joinCode }, client);
  await flush();
  const events = await prisma.loginEvent.findMany({ where: { organizationId: clinic.id } });
  assert.equal(events.length, 1);
  assert.ok(events[0].emailedAt, "marked as emailed");
  assert.equal(events[0].role, "DOCTOR");
  const notice = sent.filter((message) => message.to === clinic.hospitalEmail);
  assert.equal(notice.length, 1);
  assert.match(notice[0].text, /signed in to/);
  assert.match(notice[0].text, /Chrome on Windows/);

  // Reloading the page asks who is signed in; that isn't a sign-in.
  await auth.currentUser(await as(doctor));
  // Even if the email step ran again for the same sign-in, it would not send twice.
  await notices.email(events[0].id, clinic.hospitalEmail, clinic.name, clinic.timezone);
  await flush();
  assert.equal(await prisma.loginEvent.count({ where: { organizationId: clinic.id } }), 1);
  assert.equal(sent.filter((message) => message.to === clinic.hospitalEmail).length, 1);
  assert.ok(await prisma.auditEvent.count({ where: { organizationId: clinic.id, action: "LOGIN_NOTICE_SENT" } }));

  // The administrator's feed: newest first, unread until opened.
  const adminUser = await as(clinicAdmin);
  const feed = await tools.loginActivity(adminUser, {});
  assert.ok(feed.rows.length >= 1 && feed.rows[0].unread);
  assert.equal((await tools.loginActivity(adminUser, { role: "PATIENT" })).rows.length, 0, "the role filter works");
  await tools.markSeen(adminUser);
  assert.equal((await tools.unread(adminUser)).count, 0);
});

test("the Super Admin can turn a role off for one account: the database refuses more, and the portal closes", async () => {
  const superAdmin = await as(clinicAdmin, true);
  await owner.setLimits(superAdmin, clinic.id, { doctors: null, receptionists: null, billers: 0, patientsPerMonth: null });
  await assert.rejects(makeUser(clinic, "BILLING_SPECIALIST"), /MEDSYNC_LIMIT:BILLING_SPECIALIST/);
  await assert.rejects(
    auth.login({ identifier: biller.email, password: PASSWORD, portal: "BILLING_SPECIALIST", hospital: clinic.joinCode }, client),
    (error) => error.response?.code === "PORTAL_NOT_IN_PLAN" && /Upgrade your plan/.test(error.message),
  );
  assert.ok(await prisma.auditEvent.count({ where: { organizationId: clinic.id, action: "PLAN_LIMITS_CHANGED" } }));
  // Back to the plan's numbers.
  await owner.setLimits(superAdmin, clinic.id, { doctors: null, receptionists: null, billers: null, patientsPerMonth: null });
  assert.ok((await auth.login({ identifier: biller.email, password: PASSWORD, portal: "BILLING_SPECIALIST", hospital: clinic.joinCode }, client)).accessToken);
});

test("a test purchase makes the hospital and its administrator, who signs in once with the temporary password", async () => {
  const email = `buyer-${tag}@example.test`;
  const bought = await purchases.checkout({ plan: "SMALL_PRACTICE", cycle: "MONTHLY", hospitalName: `Bought Clinic ${tag}`, hospitalEmail: email, phone: "0300 1234567", country: "PK", yourName: "Sara Khan" }, "127.0.0.1");
  // The public answer has no internal ids; the hospital is found by its email.
  const madeOrg = await prisma.organization.findUniqueOrThrow({ where: { hospitalEmail: email } });
  orgIds.push(madeOrg.id);
  bought.organizationId = madeOrg.id;
  assert.equal(bought.status, "TEST");
  assert.match(bought.hospitalCode, /^[A-Z0-9]{2,12}-\d{3,6}$/);
  assert.match(bought.adminId, /^ADM-/);
  assert.match(bought.temporaryPassword, /^\w{4}-\w{4}-\w{4}$/);

  const purchase = await prisma.purchase.findFirstOrThrow({ where: { organizationId: bought.organizationId } });
  assert.equal(purchase.status, "TEST");
  const admin = await prisma.user.findFirstOrThrow({ where: { organizationId: bought.organizationId, role: "ADMIN", isSuperAdmin: false, primaryUserId: null } });
  assert.notEqual(admin.passwordHash, bought.temporaryPassword, "only a hash is kept");
  assert.ok(admin.mustChangePassword);
  const hours = (admin.tempPasswordExpiresAt - Date.now()) / 3_600_000;
  assert.ok(hours > 71 && hours <= 72, "lasts 72 hours");
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: bought.organizationId }, select: { whatsappNumber: true, currency: true } });
  assert.equal(org.whatsappNumber, "+923001234567");
  assert.equal(org.currency, "PKR");
  for (const action of ["PURCHASE_COMPLETED", "ADMIN_CREATED"]) assert.ok(await prisma.auditEvent.count({ where: { organizationId: bought.organizationId, action } }), action);

  // The Super Admin sees it in Purchases and in Admins.
  const superAdmin = await as(clinicAdmin, true);
  assert.ok((await owner.purchases(superAdmin, {})).some((row) => row.id === purchase.id));
  assert.ok((await owner.admins(superAdmin)).some((row) => row.id === admin.id && row.waitingForFirstSignIn));
  await assert.rejects(owner.purchases(await as(clinicAdmin), {}), /Only the Super Admin/);

  // First sign-in: hospital code + email + temporary password, then a new password and the hospital's details.
  const login = (data) => auth.login({ identifier: bought.adminId, email, password: bought.temporaryPassword, portal: "ADMIN", hospital: bought.hospitalCode, ...data }, client);
  await assert.rejects(login({ hospital: email }), (error) => error.response?.code === "HOSPITAL_CODE_REQUIRED");
  const session = await login({});
  assert.ok(session.accessToken);
  const me = await as(admin);
  assert.equal((await auth.currentUser(me)).firstSignIn.confirmHospital, true);
  const newCode = `BUY${tag.slice(0, 4).toUpperCase().replace(/[^A-Z0-9]/g, "X")}-${Math.floor(1000 + Math.random() * 9000)}`;
  await auth.chooseFirstPassword(me, { password: "my own long password", hospitalName: `Bought Clinic ${tag} Lahore`, hospitalEmail: email, hospitalCode: newCode }, client);
  const after = await prisma.organization.findUniqueOrThrow({ where: { id: bought.organizationId } });
  assert.equal(after.joinCode, newCode);
  assert.match(after.name, /Lahore$/);
  assert.ok(await prisma.auditEvent.count({ where: { organizationId: bought.organizationId, action: "HOSPITAL_CODE_CHANGED" } }));
  await assert.rejects(login({ hospital: newCode }), /incorrect/, "the temporary password no longer works");
  assert.ok((await login({ hospital: newCode, password: "my own long password" })).accessToken);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).tempPasswordExpiresAt, null);
});

test("an expired temporary password is refused, and the Super Admin can make a new one", async () => {
  const email = `late-${tag}@example.test`;
  const superAdmin = await as(clinicAdmin, true);
  const made = await owner.createWithAdmin(superAdmin, { type: "HOSPITAL", hospitalName: `Late Hospital ${tag}`, hospitalEmail: email, country: "OTHER", timezone: "Europe/London", cycle: "YEARLY", doctors: 3, receptionists: 0, billers: null, patientsPerMonth: null });
  orgIds.push(made.organizationId);
  const sub = await prisma.subscription.findUniqueOrThrow({ where: { organizationId: made.organizationId } });
  assert.equal(sub.maxDoctors, 3);
  assert.equal(sub.maxReceptionists, 0, "the Super Admin chose no receptionists");
  assert.equal(sub.currency, "USD");

  const admin = await prisma.user.findFirstOrThrow({ where: { organizationId: made.organizationId, memberCode: made.adminId } });
  await prisma.user.update({ where: { id: admin.id }, data: { tempPasswordExpiresAt: new Date(Date.now() - 1000) } });
  const login = (password) => auth.login({ identifier: made.adminId, email, password, portal: "ADMIN", hospital: made.hospitalCode }, client);
  await assert.rejects(login(made.temporaryPassword), (error) => error.response?.code === "TEMP_PASSWORD_EXPIRED");
  const fresh = await owner.resetTemporaryPassword(superAdmin, admin.id);
  assert.ok((await login(fresh.temporaryPassword)).accessToken);
});

test("IDs can only be sent from their own hospital, and only when the plan includes it", async () => {
  const otherAdmin = await makeUser(other, "ADMIN");
  const id = await prisma.memberId.create({ data: { organizationId: other.id, createdById: otherAdmin.id, code: `DOC-${Math.floor(10_000_000 + Math.random() * 89_999_999)}`, role: "DOCTOR" } });
  const adminUser = await as(clinicAdmin);
  await assert.rejects(tools.emailId(adminUser, { code: id.code, to: "someone@example.test" }), /isn't in this hospital/);
  const own = await prisma.memberId.create({ data: { organizationId: clinic.id, createdById: clinicAdmin.id, code: `DOC-${Math.floor(10_000_000 + Math.random() * 89_999_999)}`, role: "DOCTOR" } });
  sent.length = 0;
  await tools.emailId(adminUser, { code: own.code, to: "someone@example.test" });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].replyTo, clinic.hospitalEmail, "answers go to the hospital");
  assert.match(sent[0].text, new RegExp(own.code));
  assert.match(sent[0].text, new RegExp(clinic.joinCode));
  const link = await tools.whatsappId(adminUser, { code: own.code, to: "0300 1234567" });
  assert.equal(link.mode, "link");
  assert.match(link.url, /^https:\/\/wa\.me\/923001234567\?text=/);
  await assert.rejects(tools.whatsappId(adminUser, { code: own.code, link: "https://evil.example/x" }), /Only MedSync sign-up links/);

  // A plan without WhatsApp sharing shows it locked.
  const solo = await makeOrg("LoginSolo", "SOLO_DOCTOR");
  const soloDoctor = await as(await makeUser(solo, "DOCTOR"));
  await assert.rejects(tools.whatsappId(soloDoctor, { code: own.code }), (error) => error.response?.code === "FEATURE_LOCKED" && /Upgrade your plan/.test(error.message));
});

test("every successful sign-in also notifies the Super Admin once, with who, where, when and status; failures don't", async () => {
  const platform = await makeOrg("LoginPlatform", "PLATFORM");
  const ownerRow = await makeUser(platform, "ADMIN", { isSuperAdmin: true, email: `owner-${tag}@example.test` });
  await prisma.loginEvent.deleteMany({ where: { organizationId: clinic.id } });
  sent.length = 0;

  // A wrong password is not a sign-in: nothing is recorded or sent.
  await assert.rejects(auth.login({ identifier: biller.email, password: "wrong password!", portal: "BILLING_SPECIALIST", hospital: clinic.joinCode }, client));
  await flush();
  assert.equal(await prisma.loginEvent.count({ where: { organizationId: clinic.id } }), 0);
  assert.equal(sent.filter((message) => message.to === ownerRow.email).length, 0);

  await auth.login({ identifier: biller.email, password: PASSWORD, portal: "BILLING_SPECIALIST", hospital: clinic.joinCode }, client);
  await waitFor(async () => sent.some((message) => message.to === ownerRow.email) && sent.some((message) => message.to === clinic.hospitalEmail));
  const [event] = await prisma.loginEvent.findMany({ where: { organizationId: clinic.id } });
  assert.ok(event.ownerEmailedAt, "marked as sent to the Super Admin");
  const notice = sent.filter((message) => message.to === ownerRow.email);
  assert.equal(notice.length, 1);
  const fresh = await prisma.user.findUniqueOrThrow({ where: { id: biller.id } });
  for (const part of [`Name: BILLING_SPECIALIST ${tag}`, `User ID: ${fresh.memberCode}`, "Role: Biller", `Hospital: ${clinic.name} (${clinic.joinCode})`, "IP address: 127.0.0.1", "Status: Successful sign-in"]) {
    assert.ok(notice[0].text.includes(part), `missing "${part}" in:\n${notice[0].text}`);
  }
  assert.ok(!/correct horse|password/i.test(notice[0].text.replace("Failed sign-ins", "")), "no password in the notice");
  assert.equal(sent.filter((message) => message.to === clinic.hospitalEmail).length, 1, "the hospital still gets its own notice");

  // Sending again for the same sign-in does nothing.
  await notices.notify(event.id, clinic.hospitalEmail, { name: clinic.name, code: clinic.joinCode, timeZone: clinic.timezone });
  assert.equal(sent.filter((message) => message.to === ownerRow.email).length, 1);

  // The Super Admin's own workspace lists every hospital's sign-ins, with the hospital.
  const ownerView = await tools.loginActivity(await as(ownerRow, true), {});
  assert.equal(ownerView.everyHospital, true);
  const row = ownerView.rows.find((candidate) => candidate.id === event.id);
  assert.ok(row && row.hospital.code === clinic.joinCode && row.ownerEmailed === true);
  // A hospital administrator still sees only their own hospital.
  const adminView = await tools.loginActivity(await as(clinicAdmin), {});
  assert.ok(!adminView.everyHospital && adminView.rows.every((candidate) => !candidate.hospital));

  // A broken mail service never stops a sign-in, and the entry is still saved, marked "not sent".
  const tried = [];
  const brokenMail = { isConfigured: () => true, send: async (message) => { tried.push(message.to); throw new Error("mail down"); } };
  const brokenNotices = new LoginNoticeService(prisma, brokenMail);
  brokenNotices.logger.warn = () => undefined;
  const brokenAuth = new AuthService(prisma, jwt, config, notifications, noMail, {}, {}, profiles, brokenNotices);
  const session = await brokenAuth.login({ identifier: doctor.email, password: PASSWORD, portal: "DOCTOR", hospital: clinic.joinCode }, client);
  assert.ok(session.accessToken, "signed in");
  // The hospital's email is tried last; then its "not sent" mark is cleared.
  await waitFor(async () => tried.includes(clinic.hospitalEmail));
  await flush();
  const latest = await prisma.loginEvent.findFirstOrThrow({ where: { organizationId: clinic.id, userId: doctor.id }, orderBy: { createdAt: "desc" } });
  assert.equal(latest.ownerEmailedAt, null);
  assert.equal(latest.emailedAt, null);
});

test("the Super Admin is made from the settings only once", async () => {
  const bootstrap = new SuperAdminBootstrap(prisma, { get: () => "" }, profiles);
  const existing = await prisma.user.count({ where: { isSuperAdmin: true, primaryUserId: null } });
  assert.equal(await bootstrap.run(), existing ? "exists" : "not-set");
});

test("when the code email doesn't arrive, the administrator can send a new one or confirm the email", async () => {
  const waiting = await makeUser(clinic, "DOCTOR", { status: "PENDING_APPROVAL", emailVerifiedAt: null });
  const adminUser = await as(clinicAdmin);
  sent.length = 0;
  const first = await help.resendVerificationCode(waiting.id, adminUser, "EVERYONE");
  assert.equal(first.sent, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, waiting.email);
  assert.match(sent[0].subject, /^\d{6} is your MedSync Billing verification code$/);
  const again = await help.resendVerificationCode(waiting.id, adminUser, "EVERYONE");
  assert.equal(again.sent, false, "at most one a minute");
  assert.equal(again.waitSeconds, 60);
  assert.equal(sent.length, 1);

  // Another hospital's administrator can't touch this person.
  const otherAdmin = await as((await prisma.user.findFirst({ where: { organizationId: other.id, role: "ADMIN" } })) ?? (await makeUser(other, "ADMIN")));
  await assert.rejects(help.confirmEmail(waiting.id, otherAdmin, "EVERYONE"), /wasn't found/);

  await help.confirmEmail(waiting.id, adminUser, "EVERYONE");
  const after = await prisma.user.findUniqueOrThrow({ where: { id: waiting.id } });
  assert.ok(after.emailVerifiedAt);
  assert.equal(await prisma.emailVerificationCode.count({ where: { userId: waiting.id } }), 0, "the old code is gone");
  assert.ok(await prisma.auditEvent.count({ where: { organizationId: clinic.id, action: "EMAIL_CONFIRMED_BY_STAFF", entityId: waiting.id } }));
  await assert.rejects(help.resendVerificationCode(waiting.id, adminUser, "EVERYONE"), /already verified/);
});
