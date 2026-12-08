/**
 * Stage 13 against the real database: staff IDs with expiry and checks, sign-up -> Pending ->
 * approve / reject with a reason / ask for changes -> resubmit, masked CNIC with an audited reveal,
 * sign-in help (reset link, unlock, force logout, soft delete), receptionists limited to patients,
 * the 8-character QR code and the Admin home counts.
 * Creates its own hospitals and deletes only those afterwards.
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
const { VerificationService } = require("../../dist/access/auth/verification.service.js");
const { EnrollmentService } = require("../../dist/access/accounts/enrollment.service.js");
const { PanelService } = require("../../dist/access/accounts/panel.service.js");
const { AccessHelpService } = require("../../dist/access/accounts/access-help.service.js");
const { ChatService } = require("../../dist/practice-operations/chat/chat.service.js");
const { AppointmentService } = require("../../dist/front-desk/appointments/appointment.service.js");

if (process.env.NODE_ENV === "production") throw new Error("Never run these tests against production.");

const prisma = new PrismaClient();
const tag = randomUUID().slice(0, 8);
const PASSWORD = "correct horse battery";
const CNIC = "35202-1234567-1";
const orgIds = [];
const sent = [];
const notifications = {
  notifyUser: async (org, userId, input) => sent.push({ org, userId, ...input }),
  notifyRoles: async (org, roles, input) => sent.push({ org, roles, ...input }),
};
const settings = { JWT_ACCESS_SECRET: "s".repeat(40), DATA_ENCRYPTION_KEY: "d".repeat(40), FRONTEND_ORIGIN: "http://localhost:3000" };
const config = { get: (key, fallback) => settings[key] ?? fallback, getOrThrow: (key) => settings[key] };
const mail = { isConfigured: () => false, canSendContact: () => false, send: async () => undefined };
const jwt = new JwtService({ secret: settings.JWT_ACCESS_SECRET, signOptions: { expiresIn: "15m" } });

const profiles = new ProfilesService(prisma);
const auth = new AuthService(prisma, jwt, config, notifications, mail, {}, {}, profiles);
const appointments = new AppointmentService(prisma, notifications, { autoSendForAppointment: async () => undefined }, { onSlotFreed: async () => undefined });
const enrollment = new EnrollmentService(prisma, config, auth, profiles, {}, mail, notifications, appointments);
const panel = new PanelService(prisma, profiles, enrollment, new ChatService(prisma, notifications));
const verification = new VerificationService(prisma, config, mail);
const help = new AccessHelpService(prisma, config, profiles, enrollment, verification, mail);
enrollment.onModuleInit();

let hospital, other, admin, receptionist, otherAdmin;

async function makeOrg(name) {
  const row = await prisma.organization.create({
    data: {
      name: `${name} ${tag}`, slug: `${name.toLowerCase()}-${tag}`, accountType: "HOSPITAL", timezone: "Asia/Karachi",
      hospitalEmail: `${name.toLowerCase()}-${tag}@example.test`,
      subscription: { create: { cycle: "YEARLY", price: 100, currency: "USD", expiresAt: new Date(Date.now() + 30 * 86_400_000) } },
    },
  });
  orgIds.push(row.id);
  return row;
}

async function as(row) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: row.id }, include: { organization: true, primaryUser: true } });
  return {
    id: user.id, organizationId: user.organizationId, email: user.email, role: user.role, memberCode: user.memberCode, sessionId: "none",
    accountId: user.primaryUserId ?? user.id, isSuperAdmin: false, accountType: user.organization.accountType,
    permissions: permissionsForRole(user.role, user.organization.accountType),
  };
}

const makeUser = async (org, role, extra = {}) => prisma.user.create({
  data: { organizationId: org.id, email: `${randomUUID()}@example.test`, passwordHash: await hash(PASSWORD, 4), role, firstName: role, lastName: tag, emailVerifiedAt: new Date(), ...extra },
});

const staffSignUp = (data) => enrollment.signUp({
  role: "RECEPTIONIST", firstName: "Sana", lastName: tag, fatherName: "Khan", phone: "+923001234567",
  age: 28, address: "Lahore", email: `${randomUUID()}@example.test`, password: PASSWORD, confirmPassword: PASSWORD,
  gender: "Female", acceptTerms: true, shift: "Morning", hospitalEmail: hospital.hospitalEmail, ...data,
}, {});

const actions = async () => (await prisma.auditEvent.findMany({ where: { organizationId: { in: orgIds } }, select: { action: true } })).map((row) => row.action);
const login = (identifier) => auth.login({ identifier, password: PASSWORD }, {});

before(async () => {
  hospital = await makeOrg("Approvals");
  other = await makeOrg("Faraway");
  admin = await as(await makeUser(hospital, "ADMIN"));
  receptionist = await as(await makeUser(hospital, "RECEPTIONIST"));
  otherAdmin = await as(await makeUser(other, "ADMIN"));
});

after(async () => {
  const where = { organizationId: { in: orgIds } };
  const users = (await prisma.user.findMany({ where, select: { id: true } })).map((row) => row.id);
  await prisma.memberIdAlias.deleteMany({ where: { userId: { in: users } } });
  await prisma.emailVerificationCode.deleteMany({ where: { userId: { in: users } } });
  await prisma.passwordResetToken.deleteMany({ where: { userId: { in: users } } });
  for (const model of ["enrollmentCode", "memberId", "appointment", "session", "notification", "auditEvent", "patient", "provider"]) await prisma[model].deleteMany({ where });
  await prisma.user.deleteMany({ where: { ...where, primaryUserId: { not: null } } });
  await prisma.user.deleteMany({ where });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await prisma.$disconnect();
});

test("an ID works once, for its own hospital and role, and stops working when it expires or is revoked", async () => {
  const made = await panel.createId({ role: "RECEPTIONIST", organizationId: hospital.id, note: "Front desk, mornings" }, admin);
  assert.match(made.code, /^REC-/);
  assert.equal(made.hospital.hospitalEmail, hospital.hospitalEmail);
  const days = (new Date(made.expiresAt) - Date.now()) / 86_400_000;
  assert.ok(days > 13.9 && days <= 14, "14 days by default");

  await assert.rejects(staffSignUp({ memberCode: made.code.replace("REC-", "BILL-"), role: "BILLING_SPECIALIST" }), /couldn't find|That is a/);
  const billing = await panel.createId({ role: "BILLING_SPECIALIST", organizationId: hospital.id }, admin);
  await assert.rejects(staffSignUp({ memberCode: billing.code }), /That is a Biller ID\. Use the Biller sign-up form\./);
  await assert.rejects(staffSignUp({ memberCode: made.code, hospitalEmail: other.hospitalEmail }), /different hospital/);
  await assert.rejects(staffSignUp({ memberCode: "REC-999999" }), /couldn't find that ID/);
  await assert.rejects(staffSignUp({ memberCode: made.code, confirmPassword: "something else entirely" }), /match/);

  const result = await staffSignUp({ memberCode: made.code });
  assert.equal(result.next, "WAIT_FOR_APPROVAL");
  const id = await prisma.memberId.findUniqueOrThrow({ where: { code: made.code } });
  assert.equal(id.status, "CLAIMED", "the ID is marked used at sign-up");
  assert.ok(id.claimedAt);
  await assert.rejects(staffSignUp({ memberCode: made.code }), /already used/);
  await assert.rejects(panel.deleteId(made.code, admin), /already used/);
  const user = await prisma.user.findUniqueOrThrow({ where: { loginEmail: result.email } });
  assert.ok(user.termsAcceptedAt, "the time the terms were accepted is kept");
  await assert.rejects(login(result.email), /waiting for Admin approval/);

  const old = await panel.createId({ role: "RECEPTIONIST", organizationId: hospital.id, expiresInDays: 1 }, admin);
  await prisma.memberId.update({ where: { code: old.code }, data: { expiresAt: new Date(Date.now() - 1000) } });
  await assert.rejects(staffSignUp({ memberCode: old.code }), /expired/);

  const revoked = await panel.createId({ role: "RECEPTIONIST", organizationId: hospital.id }, admin);
  await panel.deleteId(revoked.code, admin);
  await assert.rejects(staffSignUp({ memberCode: revoked.code }), /cancelled/);

  const list = await help.ids({}, admin);
  const status = (code) => list.find((row) => row.code === code)?.status;
  assert.equal(status(made.code), "USED");
  assert.equal(status(old.code), "EXPIRED");
  assert.equal(status(revoked.code), "REVOKED");
  assert.ok((await actions()).includes("MEMBER_ID_REVOKED"));
});

test("a name that doesn't match the expected one is flagged for the Admin", async () => {
  const made = await panel.createId({ role: "RECEPTIONIST", organizationId: hospital.id, firstName: "Hina", phone: "+923001112223" }, admin);
  const result = await staffSignUp({ memberCode: made.code, firstName: "Huma" });
  const user = await prisma.user.findUniqueOrThrow({ where: { loginEmail: result.email } });
  const row = (await help.approvals({}, admin, "EVERYONE")).find((item) => item.id === user.id);
  assert.deepEqual(row.idMismatch, ["first name", "phone"]);
  const details = await help.details(user.id, admin, "EVERYONE");
  assert.equal(details.expected.firstName, "Hina");
});

test("reject needs a reason, and the person sees it when they log in", async () => {
  const made = await panel.createId({ role: "RECEPTIONIST", organizationId: hospital.id }, admin);
  const result = await staffSignUp({ memberCode: made.code });
  const user = await prisma.user.findUniqueOrThrow({ where: { loginEmail: result.email } });
  await assert.rejects(help.reject(user.id, "", admin, "EVERYONE"), /reason/);
  await help.reject(user.id, "The ID card photo was unclear.", admin, "EVERYONE");
  await assert.rejects(login(result.email), /not approved\. Reason: The ID card photo was unclear\./);
  assert.ok(sent.some((row) => row.userId === user.id && /Reason: The ID card photo was unclear/.test(row.body ?? "")), "they're told why");
});

test("ask for changes, then the person edits and sends again", async () => {
  // Doctors are added and approved by the Super Admin (an earlier rule that still holds).
  const superAdmin = { ...admin, isSuperAdmin: true };
  const made = await panel.createId({ role: "DOCTOR", organizationId: hospital.id }, superAdmin);
  const result = await staffSignUp({
    role: "DOCTOR", memberCode: made.code, shift: undefined, firstName: "Ali",
    specialty: "Cardiologist", experienceYears: 5, qualification: "MBBS", licenseNumber: "PMDC-9", consultationFee: 2500,
    timings: { days: ["monday"], start: "09:00", end: "13:00" },
  });
  const user = await prisma.user.findUniqueOrThrow({ where: { loginEmail: result.email } });
  await assert.rejects(help.requestChanges(user.id, "", superAdmin, "EVERYONE"), /note|change/i);
  await help.requestChanges(user.id, "Add your full PMDC number.", superAdmin, "EVERYONE");

  const error = await login(result.email).then(() => null, (caught) => caught);
  const body = error.getResponse();
  assert.equal(body.code, "CHANGES_REQUESTED");
  assert.equal(body.note, "Add your full PMDC number.");
  const userId = await auth.resubmitUserId(body.resubmitToken);
  assert.equal(userId, user.id);
  await assert.rejects(auth.resubmitUserId(jwt.sign({ sub: user.id, purpose: "resubmit" })), /expired/, "an ordinary token isn't a pass");

  const before = await enrollment.resubmitDetails(userId);
  assert.equal(before.licenseNumber, "PMDC-9");
  await enrollment.resubmit(userId, {
    token: body.resubmitToken, firstName: "Ali", lastName: tag, fatherName: "Khan", phone: "+923001234567", age: 40, address: "Lahore", gender: "Male",
    specialty: "Cardiologist", experienceYears: 5, qualification: "MBBS", licenseNumber: "PMDC-12345-P", consultationFee: 2500,
    timings: { days: ["monday", "tuesday"], start: "09:00", end: "13:00" },
  });
  await assert.rejects(login(result.email), /waiting for Admin approval/, "back to waiting");
  const details = await help.details(user.id, superAdmin, "EVERYONE");
  assert.equal(details.doctor.licenseNumber, "PMDC-12345-P");
  assert.ok(details.resubmittedAt);
  assert.equal(details.changesNote, null);
  for (const action of ["SIGN_UP_CHANGES_REQUESTED", "SIGN_UP_RESUBMITTED"]) assert.ok((await actions()).includes(action), action);

  await help.approve(user.id, superAdmin, "EVERYONE");
  assert.ok((await login(made.code)).accessToken, "approved: the ID now logs in");
});

test("the CNIC is masked, and only an administrator can reveal it, which is audited", async () => {
  const made = await panel.createId({ role: "RECEPTIONIST", organizationId: hospital.id }, admin);
  const result = await staffSignUp({ memberCode: made.code, nationalId: CNIC });
  const user = await prisma.user.findUniqueOrThrow({ where: { loginEmail: result.email } });
  const details = await help.details(user.id, admin, "EVERYONE");
  assert.equal(details.cnic, "35202-*****-1");
  assert.equal(details.canRevealCnic, true);
  assert.equal((await help.revealCnic(user.id, admin)).cnic, CNIC);
  assert.ok((await actions()).includes("CNIC_REVEALED"));
});

test("receptionists answer patient sign-ups only, with the CNIC masked and no reveal", async () => {
  const chart = await prisma.patient.create({ data: { organizationId: hospital.id, firstName: "", lastName: "" } });
  const qr = await enrollment.createQr({ patientId: chart.id }, receptionist);
  assert.match(qr.code, /^[2-9A-Z]{4}-[2-9A-Z]{4}$/, "8 characters to type");
  const preview = await enrollment.previewQr(qr.code);
  assert.equal(preview.memberCode, chart.memberCode, "the short code works like the QR");

  // Without the QR code the patient waits for the front desk.
  const waiting = await prisma.patient.create({ data: { organizationId: hospital.id, firstName: "Zara", lastName: tag } });
  await enrollment.createQr({ patientId: waiting.id }, receptionist);
  const result = await enrollment.signUp({
    role: "PATIENT", memberCode: waiting.memberCode, hospitalEmail: hospital.hospitalEmail, firstName: "Zara", lastName: tag, fatherName: "Khan",
    phone: "+923001234567", emergencyPhone: "+923007654321", age: 30, address: "Lahore", email: `${randomUUID()}@example.test`,
    password: PASSWORD, confirmPassword: PASSWORD, gender: "Female", acceptTerms: true, nationalId: CNIC,
  }, {});
  assert.equal(result.next, "WAIT_FOR_APPROVAL");
  const patient = await prisma.user.findUniqueOrThrow({ where: { loginEmail: result.email } });
  assert.ok(sent.some((row) => Array.isArray(row.roles) && row.roles.includes("RECEPTIONIST") && /patient-requests/.test(row.link ?? "")), "the front desk is told");

  const list = await help.approvals({}, receptionist, "PATIENTS");
  assert.ok(list.some((row) => row.id === patient.id));
  assert.ok(list.every((row) => row.role === "PATIENT"), "patients only");
  const details = await help.details(patient.id, receptionist, "PATIENTS");
  assert.equal(details.cnic, "35202-*****-1");
  assert.equal(details.canRevealCnic, false);

  const staff = await prisma.user.findFirstOrThrow({ where: { organizationId: hospital.id, role: "RECEPTIONIST", status: "PENDING_APPROVAL" } });
  await assert.rejects(help.details(staff.id, receptionist, "PATIENTS"), /wasn't found/);
  await assert.rejects(help.approve(staff.id, receptionist, "PATIENTS"), /wasn't found/);
  await assert.rejects(help.details(patient.id, otherAdmin, "EVERYONE"), /wasn't found/, "another hospital can't see them");

  await help.approve(patient.id, receptionist, "PATIENTS");
  assert.ok((await login(result.email)).accessToken);

  const made = await help.newPatientId({ phone: "+923009998887" }, receptionist);
  assert.match(made.memberCode, /^PAT-/);
  assert.ok((await actions()).includes("PATIENT_ID_CREATED"));
  assert.deepEqual(await help.accountOfChart(waiting.id, receptionist), { userId: patient.id });
  await assert.rejects(help.accountOfChart(waiting.id, otherAdmin), /wasn't found/);
});

test("sign-in help: a 30-minute reset link, unlock, force logout and soft delete", async () => {
  const person = await makeUser(hospital, "BILLING_SPECIALIST", { lockedUntil: new Date(Date.now() + 15 * 60_000), failedLoginCount: 5 });
  const session = await prisma.session.create({ data: { organizationId: hospital.id, userId: person.id, refreshTokenHash: randomUUID(), expiresAt: new Date(Date.now() + 60_000) } });

  const link = await help.resetLink(person.id, "COPY", admin, "EVERYONE");
  assert.match(link.link, /\/reset-password/);
  const minutes = (new Date(link.expiresAt) - Date.now()) / 60_000;
  assert.ok(minutes > 29 && minutes <= 30);
  await assert.rejects(help.resetLink(person.id, "COPY", receptionist, "PATIENTS"), /wasn't found/, "receptionists can't help staff");

  assert.equal((await help.details(person.id, admin, "EVERYONE")).locked, true);
  await help.unlock(person.id, admin, "EVERYONE");
  assert.equal((await help.details(person.id, admin, "EVERYONE")).locked, false);

  await help.forceLogout(person.id, admin);
  assert.ok((await prisma.session.findUniqueOrThrow({ where: { id: session.id } })).revokedAt);

  await assert.rejects(help.remove(admin.id, admin), /own Settings/);
  await help.remove(person.id, admin);
  const gone = await prisma.user.findUniqueOrThrow({ where: { id: person.id } });
  assert.ok(gone.deletedAt, "kept, marked deleted");
  await assert.rejects(login(person.memberCode), Error);
  for (const action of ["RESET_LINK_SENT", "ACCOUNT_UNLOCKED", "FORCED_LOGOUT", "PERSON_DELETED"]) assert.ok((await actions()).includes(action), action);
});

test("the Admin home counts what's waiting and who's active", async () => {
  const summary = await help.summary(admin);
  assert.ok(summary.pending.total >= 1);
  assert.equal(summary.pending.total, summary.pending.DOCTOR + summary.pending.RECEPTIONIST + summary.pending.BILLING_SPECIALIST + summary.pending.PATIENT);
  assert.ok(summary.active.ADMIN >= 1);
  assert.ok(summary.recent.length >= 1 && summary.recent.length <= 8);
  await assert.rejects(help.summary(admin, other.id), /wasn't found/, "an Admin sees only their own hospital");
});
