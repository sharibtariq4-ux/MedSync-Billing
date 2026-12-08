/**
 * Packages, IDs, sign-up, several hospitals, agencies and chat against the real database.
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
const { PracticeCredentials } = require("../../dist/platform/integrations/practice-credentials.service.js");
const { PatientService } = require("../../dist/clinical-care/patients/patient.service.js");
const { packageLimitMessage } = require("../../dist/platform/common/package-limit.filter.js");

if (process.env.NODE_ENV === "production") throw new Error("Never run these tests against production.");

const prisma = new PrismaClient();
const tag = randomUUID().slice(0, 8);
const PASSWORD = "correct horse battery";
const orgIds = [];
const sent = [];
const notifications = {
  notifyUser: async (org, userId, input) => sent.push({ org, userId, ...input }),
  notifyRoles: async (org, roles, input) => sent.push({ org, roles, ...input }),
};
const settings = { JWT_ACCESS_SECRET: "s".repeat(40), DATA_ENCRYPTION_KEY: "d".repeat(40), FRONTEND_ORIGIN: "http://localhost:3000" };
const config = { get: (key, fallback) => settings[key] ?? fallback, getOrThrow: (key) => settings[key] };
const mail = { isConfigured: () => false, canSendContact: () => false };
const jwt = new JwtService({ secret: settings.JWT_ACCESS_SECRET, signOptions: { expiresIn: "15m" } });

const profiles = new ProfilesService(prisma);
const auth = new AuthService(prisma, jwt, config, notifications, mail, {}, {}, profiles);
const chats = new ChatService(prisma, notifications);
const appointments = new AppointmentService(prisma, notifications, { autoSendForAppointment: async () => undefined }, { onSlotFreed: async () => undefined });
const enrollment = new EnrollmentService(prisma, config, auth, profiles, {}, mail, notifications, appointments);
const panel = new PanelService(prisma, profiles, enrollment, chats);

let passwordHash, hospital, other, solo, agency, hospitalAdmin, superAdmin;

async function makeOrg(name, accountType = "HOSPITAL") {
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

async function makeUser(org, role, extra = {}) {
  return prisma.user.create({
    data: { organizationId: org.id, email: `${randomUUID()}@example.test`, passwordHash, role, firstName: role, lastName: tag, emailVerifiedAt: new Date(), ...extra },
  });
}

/** What the sign-in guard gives each request. */
async function as(row) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: row.id }, include: { organization: true, primaryUser: true } });
  return {
    id: user.id, organizationId: user.organizationId, email: user.email, role: user.role, memberCode: user.memberCode, sessionId: "none",
    accountId: user.primaryUserId ?? user.id, isSuperAdmin: (user.primaryUser ?? user).isSuperAdmin, accountType: user.organization.accountType,
    permissions: permissionsForRole(user.role, user.organization.accountType),
  };
}

const makePatient = (org, data = {}) => prisma.patient.create({ data: { organizationId: org.id, firstName: "Ahmed", lastName: tag, ...data } });
const signUp = (data) => enrollment.signUp({
  role: "PATIENT", firstName: "Ahmed", lastName: tag, fatherName: "Khan", phone: "+923001234567", emergencyPhone: "+923007654321",
  age: 30, address: "Lahore", email: `${randomUUID()}@example.test`, password: PASSWORD, gender: "Male", acceptTerms: true, ...data,
}, {});

before(async () => {
  passwordHash = await hash(PASSWORD, 4);
  hospital = await makeOrg("Shifa");
  other = await makeOrg("Ittefaq");
  solo = await makeOrg("Solo", "SOLO_DOCTOR");
  agency = await makeOrg("Agency", "BILLING_AGENCY");
  hospitalAdmin = await as(await makeUser(hospital, "ADMIN"));
  // The real Super Admin, if there is one, isn't used or changed.
  superAdmin = { ...hospitalAdmin, isSuperAdmin: true };
});

after(async () => {
  const where = { organizationId: { in: orgIds } };
  const users = (await prisma.user.findMany({ where, select: { id: true } })).map((row) => row.id);
  await prisma.memberIdAlias.deleteMany({ where: { userId: { in: users } } });
  for (const model of ["chatBlock", "chatMessage", "chatMember", "chatRoom", "enrollmentCode", "memberId", "saleLine", "sale", "appointment", "session", "notification", "auditEvent", "patient", "provider"]) {
    await prisma[model].deleteMany({ where });
  }
  await prisma.user.deleteMany({ where: { ...where, primaryUserId: { not: null } } });
  await prisma.user.deleteMany({ where });
  await prisma.agencyConnection.deleteMany({ where: { agencyId: { in: orgIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await prisma.$disconnect();
});

const limited = (pattern) => (error) => pattern.test(packageLimitMessage(error) ?? error.message);

test("each role gets its own kind of ID, and hospitals get a join code", async () => {
  assert.match(hospital.joinCode, /^SHIFA-\d{3,6}$/);
  const doctor = await makeUser(hospital, "DOCTOR");
  assert.match(doctor.memberCode, /^DOC-\d{4,}$/);
  assert.equal(doctor.loginId, doctor.memberCode);
  assert.match((await makeUser(hospital, "RECEPTIONIST")).memberCode, /^REC-/);
  assert.match((await makeUser(hospital, "BILLING_SPECIALIST")).memberCode, /^BILL-/);
  assert.match((await makePatient(hospital)).memberCode, /^PAT-/);
  const pending = await makeUser(hospital, "DOCTOR", { status: "PENDING_APPROVAL" });
  assert.equal(pending.memberCode, null, "a waiting sign-up has no ID yet");
});

test("the database enforces the Solo Doctor package, however people are added", async () => {
  // Solo is one doctor, who is also the administrator, and no receptionists (Stage 14).
  await makeUser(solo, "DOCTOR");
  await assert.rejects(makeUser(solo, "DOCTOR"), limited(/Upgrade Package to Add More Staff/));
  await assert.rejects(makeUser(solo, "RECEPTIONIST"), limited(/receptionist limit/));
  await assert.rejects(makeUser(solo, "BILLING_SPECIALIST"), limited(/biller limit/));
  // Turning someone on counts too, not only creating them.
  const spare = await makeUser(solo, "RECEPTIONIST", { status: "INACTIVE" });
  await assert.rejects(prisma.user.update({ where: { id: spare.id }, data: { status: "ACTIVE" } }), limited(/receptionist limit/));
  await assert.rejects(makePatient(agency), limited(/Upgrade Package to Add More Patients/));
  await assert.rejects(makeUser(agency, "DOCTOR"), limited(/doctor limit/));
});

test("an expired package stops new people, but existing ones keep working", async () => {
  const org = await makeOrg("Expired");
  const doctor = await makeUser(org, "DOCTOR");
  await prisma.subscription.update({ where: { organizationId: org.id }, data: { expiresAt: new Date(Date.now() - 60_000) } });
  await assert.rejects(makePatient(org), limited(/expired/));
  await assert.rejects(makeUser(org, "RECEPTIONIST"), limited(/expired/));
  await prisma.user.update({ where: { id: doctor.id }, data: { phone: "+923001234567" } });
});

test("IDs stop at the package limit, and a package can be upgraded but not squeezed", async () => {
  const org = await makeOrg("Upgrade", "SOLO_DOCTOR");
  const create = (role) => panel.createId({ role, organizationId: org.id, firstName: "A", lastName: "B" }, superAdmin);
  await assert.rejects(create("RECEPTIONIST"), /Upgrade Package to Add More Staff/, "Solo has no receptionists");
  await assert.rejects(create("BILLING_SPECIALIST"), /Upgrade Package/);
  await assert.rejects(panel.changePackage(org.id, { type: "HOSPITAL", cycle: "YEARLY" }, hospitalAdmin), /Only the Super Admin/);
  await panel.changePackage(org.id, { type: "HOSPITAL", cycle: "YEARLY" }, superAdmin);
  await create("RECEPTIONIST");
  await create("BILLING_SPECIALIST");
  await makeUser(org, "DOCTOR");
  await makeUser(org, "DOCTOR");
  await assert.rejects(panel.changePackage(org.id, { type: "SOLO_DOCTOR", cycle: "MONTHLY" }, superAdmin), /Doctors: 2 in use, but Single Doctor allows 1/);
  const [account] = await panel.accounts({ organizationId: org.id }, superAdmin);
  assert.equal(account.type, "HOSPITAL");
  assert.deepEqual(account.limits.doctors, { used: 2, allowed: 20, remaining: 18 });
});

test("a guessed patient ID gives no access without approval; the private QR code works once", async () => {
  const chart = await makePatient(hospital);
  const guess = await signUp({ memberCode: chart.memberCode, hospitalCode: hospital.joinCode });
  assert.equal(guess.next, "WAIT_FOR_APPROVAL");
  assert.equal((await prisma.patient.findUnique({ where: { id: chart.id } })).userId, null, "the chart isn't linked");
  await assert.rejects(auth.login({ identifier: guess.email, password: PASSWORD }, {}), /waiting for Admin approval/);

  const receptionist = await as(await makeUser(hospital, "RECEPTIONIST"));
  const first = await enrollment.createQr({ patientId: chart.id }, receptionist);
  const qr = await enrollment.createQr({ patientId: chart.id }, receptionist);
  await assert.rejects(enrollment.previewQr(first.code), /isn't valid/, "a new code replaces the old one");
  assert.deepEqual(Object.keys(await enrollment.previewQr(qr.link)).sort(), ["hasAccount", "hospital", "memberCode"]);

  const different = await makePatient(hospital);
  await assert.rejects(signUp({ memberCode: different.memberCode, qrCode: qr.code }), /isn't ready for sign-up/, "a QR code opens only its own chart");
  const done = await signUp({ memberCode: chart.memberCode, qrCode: qr.link, nationalId: "35202-1234567-1" });
  assert.equal(done.next, "LOG_IN");
  await assert.rejects(signUp({ memberCode: chart.memberCode, qrCode: qr.code }), /already used/);

  const linked = await prisma.patient.findUnique({ where: { id: chart.id }, include: { user: true } });
  assert.equal(linked.user.memberCode, chart.memberCode);
  assert.equal(linked.fatherName, "Khan");
  assert.ok(!linked.nationalIdEncrypted.includes("1234567"));
  const session = await auth.login({ identifier: chart.memberCode.toLowerCase(), password: PASSWORD, portal: "PATIENT", hospital: hospital.hospitalEmail }, {});
  assert.equal(session.user.id, linked.userId);

  // The earlier guess can never be approved onto a chart someone else now owns.
  const waiting = await prisma.user.findUnique({ where: { loginEmail: guess.email } });
  await assert.rejects(panel.approve(waiting.id, hospitalAdmin), /already linked/);
  await assert.rejects(panel.reject(waiting.id, "", hospitalAdmin), /reason/);
  await panel.reject(waiting.id, "We couldn't confirm who you are.", hospitalAdmin);
  await assert.rejects(auth.login({ identifier: guess.email, password: PASSWORD }, {}), /not approved\. Reason: We couldn't confirm who you are\./);
});

test("patient records sent by the API never include the ID card number", async () => {
  const receptionist = await as(await makeUser(hospital, "RECEPTIONIST"));
  const before = process.env.DATA_ENCRYPTION_KEY;
  process.env.DATA_ENCRYPTION_KEY = settings.DATA_ENCRYPTION_KEY;
  try {
    const service = new PatientService(prisma);
    const created = await service.create({ firstName: "Sana", lastName: tag, fatherName: "Ali", age: 20, nationalId: "35202-9999999-9" }, receptionist);
    assert.match(created.memberCode, /^PAT-/);
    for (const row of [created, await service.getById(created.id, receptionist), await service.update(created.id, { age: 21 }, receptionist)]) {
      assert.equal(row.age !== undefined, true);
      assert.ok(!("nationalIdEncrypted" in row));
    }
    assert.ok((await prisma.patient.findUnique({ where: { id: created.id } })).nationalIdEncrypted);
  } finally {
    if (before === undefined) delete process.env.DATA_ENCRYPTION_KEY;
    else process.env.DATA_ENCRYPTION_KEY = before;
  }
});

test("a doctor signs up with their ID, can't sign in until approved, then has a doctor record", async () => {
  const { code } = await panel.createId({ role: "DOCTOR", organizationId: hospital.id, firstName: "Ali", lastName: "Khan" }, superAdmin);
  const doctor = {
    role: "DOCTOR", memberCode: code, hospitalEmail: hospital.hospitalEmail.toUpperCase(), firstName: "Ali", lastName: "Khan",
    specialty: "Cardiologist", experienceYears: 5, qualification: "MBBS, FCPS", licenseNumber: "PMDC-1", consultationFee: 25,
    timings: { days: ["monday", "tuesday"], start: "09:00", end: "17:00" },
  };
  await assert.rejects(signUp({ ...doctor, specialty: undefined }), /speciality/);
  const result = await signUp(doctor);
  assert.equal(result.next, "WAIT_FOR_APPROVAL");
  await assert.rejects(auth.login({ identifier: result.email, password: PASSWORD }, {}), /waiting for Admin approval/);
  const row = await prisma.user.findUnique({ where: { loginEmail: result.email } });
  await panel.approve(row.id, superAdmin);
  await assert.rejects(panel.approve(row.id, superAdmin), /already answered/);
  const provider = await prisma.provider.findUnique({ where: { userId: row.id } });
  assert.equal(provider.fullName, "Dr. Ali Khan");
  assert.equal(provider.consultationFee.toFixed(2), "25.00");
  assert.deepEqual(provider.weeklySchedule.monday, [{ start: "09:00", end: "17:00" }]);
  assert.ok((await auth.login({ identifier: code, password: PASSWORD }, {})).accessToken);
  await assert.rejects(signUp({ ...doctor, email: undefined }), Error, "the ID can't be used twice");
});

test("administrators need both their ID and their email", async () => {
  // Each account has one administrator, so this one gets an account of their own.
  const org = await makeOrg("Admins");
  const admin = await makeUser(org, "ADMIN");
  // Administrators also type their hospital's code (not its email).
  await assert.rejects(auth.login({ password: PASSWORD, identifier: admin.memberCode, email: admin.email }, {}), /Enter your hospital code/);
  await assert.rejects(auth.login({ password: PASSWORD, identifier: admin.memberCode, email: admin.email, hospital: org.hospitalEmail, portal: "ADMIN" }, {}), /hospital code, not the hospital email/);
  const login = (data) => auth.login({ password: PASSWORD, hospital: org.joinCode.toLowerCase(), ...data }, {});
  await assert.rejects(login({ identifier: admin.memberCode }), /incorrect/);
  await assert.rejects(login({ identifier: admin.email }), /incorrect/);
  await assert.rejects(login({ identifier: admin.memberCode, email: "someone@example.test" }), /incorrect/);
  assert.ok((await login({ identifier: admin.memberCode, email: admin.email.toUpperCase() })).accessToken);
});

test("one patient in two hospitals keeps one ID, separate charts, and their old card still works", async () => {
  const main = await makeUser(hospital, "PATIENT");
  const chart = await makePatient(hospital, { userId: main.id });
  const second = await makePatient(other);
  const receptionist = await as(await makeUser(other, "RECEPTIONIST"));
  const qr = await enrollment.createQr({ patientId: second.id }, receptionist);
  const joined = await enrollment.join({ qrCode: qr.code }, await as(main));
  assert.equal(joined.status, "JOINED");

  const linked = await prisma.patient.findUnique({ where: { id: second.id }, include: { user: true } });
  assert.equal(linked.memberCode, chart.memberCode);
  assert.equal(linked.user.primaryUserId, main.id);
  assert.equal(linked.user.loginEmail, null);
  assert.equal((await profiles.findMain(second.memberCode)).id, main.id, "the printed ID still signs them in");
  await assert.rejects(auth.login({ identifier: linked.user.id, password: "!" }, {}), /incorrect/);

  const session = await auth.login({ identifier: chart.memberCode, password: PASSWORD }, {});
  const switched = await auth.switchHospital({ ...(await as(main)), sessionId: "none" }, other.id, {});
  assert.equal(switched.user.organizationId, other.id);
  assert.notEqual(switched.user.id, session.user.id);
  await assert.rejects(auth.switchHospital(await as(main), solo.id, {}), /don't have access/);
  const lists = new PatientService(prisma);
  assert.deepEqual((await lists.list(await as(main))).map((row) => row.id), [chart.id]);
  assert.deepEqual((await lists.list(await as(linked.user))).map((row) => row.id), [second.id]);
});

test("turning access off in one hospital leaves the other working, and a hospital can't undo the Super Admin", async () => {
  const main = await makeUser(hospital, "DOCTOR");
  await prisma.provider.create({ data: { organizationId: hospital.id, userId: main.id, fullName: "Dr. Two Places", specialty: "Dentist" } });
  await assert.rejects(panel.addDoctorHospital(main.id, other.id, hospitalAdmin), /Only the Super Admin/);
  await panel.addDoctorHospital(main.id, other.id, superAdmin);
  const second = await prisma.user.findFirstOrThrow({ where: { primaryUserId: main.id, organizationId: other.id }, include: { providerProfile: true } });
  assert.equal(second.memberCode, main.memberCode);
  assert.equal(second.providerProfile.specialty, "Dentist");

  await assert.rejects(panel.setAccess(second.id, { access: "OFF" }, hospitalAdmin), /wasn't found/, "another hospital's person");
  const session = await prisma.session.create({ data: { organizationId: hospital.id, userId: main.id, refreshTokenHash: randomUUID(), expiresAt: new Date(Date.now() + 60_000) } });
  await panel.setAccess(main.id, { access: "BLOCKED" }, hospitalAdmin);
  assert.ok((await prisma.session.findUnique({ where: { id: session.id } })).revokedAt, "signed out straight away");
  assert.ok(sent.some((row) => row.userId === main.id && /blocked/.test(row.title)), "the person is told");
  const login = await auth.login({ identifier: main.memberCode, password: PASSWORD }, {});
  assert.equal(login.user.organizationId, other.id, "the other hospital still opens");

  await panel.setAccess(main.id, { access: "ON" }, hospitalAdmin);
  await panel.setAccess(main.id, { access: "OFF", everywhere: true }, superAdmin);
  await assert.rejects(auth.login({ identifier: main.memberCode, password: PASSWORD }, {}), /suspended/);
  await assert.rejects(panel.setAccess(main.id, { access: "ON" }, hospitalAdmin), /only they can turn it back on/);
  await panel.setAccess(main.id, { access: "ON", everywhere: true }, superAdmin);
  assert.ok((await auth.login({ identifier: main.memberCode, password: PASSWORD }, {})).accessToken);
  await assert.rejects(panel.editPerson(main.id, { firstName: "New" }, hospitalAdmin), /more than one hospital/);
});

test("an agency's billers work only in connected hospitals and don't use the hospital's limit", async () => {
  const biller = await makeUser(agency, "BILLING_SPECIALIST");
  await assert.rejects(panel.connect(agency.id, solo.id, hospitalAdmin), /Only the Super Admin/);
  await assert.rejects(panel.connect(hospital.id, solo.id, superAdmin), /Only billing agencies/);
  await panel.connect(agency.id, solo.id, superAdmin);
  const there = () => prisma.user.findUnique({ where: { primaryUserId_organizationId: { primaryUserId: biller.id, organizationId: solo.id } } });
  // Solo Doctor allows no billers of its own, but a connected agency's biller can work there.
  assert.equal((await there()).status, "ACTIVE");
  const [account] = await panel.accounts({ organizationId: solo.id }, superAdmin);
  assert.equal(account.limits.billers.used, 0);

  await panel.setAccess((await there()).id, { access: "OFF" }, superAdmin);
  await profiles.syncAgency(prisma, agency.id);
  assert.equal((await there()).status, "INACTIVE", "updating the agency doesn't turn access back on");
  await panel.setAccess((await there()).id, { access: "ON" }, superAdmin);
  assert.equal((await there()).status, "ACTIVE");
  await panel.setAccess(biller.id, { access: "OFF" }, superAdmin);
  assert.equal((await there()).status, "INACTIVE", "turned off at the agency");
  await panel.setAccess(biller.id, { access: "ON" }, superAdmin);
  assert.equal((await there()).status, "ACTIVE");
  await panel.disconnect(agency.id, solo.id, superAdmin);
  assert.equal((await there()).status, "INACTIVE");
});

test("appointment chat: locked until confirmed and paid, private, and it follows the doctor", async () => {
  const doctorUser = await makeUser(hospital, "DOCTOR");
  const doctor = await as(doctorUser);
  const provider = await prisma.provider.create({ data: { organizationId: hospital.id, userId: doctor.id, fullName: "Dr. Ali", specialty: "Cardiologist", consultationFee: 25 } });
  const patientUser = await makeUser(hospital, "PATIENT", { firstName: "Ahmed" });
  const chart = await makePatient(hospital, { userId: patientUser.id });
  const patient = await as(patientUser);
  const receptionist = await as(await makeUser(hospital, "RECEPTIONIST"));
  const startsAt = new Date(Date.now() + 3 * 86_400_000);
  startsAt.setUTCHours(6, 0, 0, 0);
  const visit = await appointments.create({ patientId: chart.id, providerId: provider.id, startsAt: startsAt.toISOString(), visitType: "FOLLOW_UP", overrideWorkingHours: true }, receptionist);
  assert.match(visit.code, /^APT-SHIFA-DR-ALI-PAT-AHMED-\d{8}-001$/);
  assert.ok(visit.consultationSaleId);

  await assert.rejects(chats.openConversation(doctor.id, patient), /confirmed appointment/);
  await assert.rejects(chats.openAppointment(visit.id, patient), /confirms/);
  await appointments.changeStatus(visit.id, { status: "CONFIRMED" }, receptionist);
  await assert.rejects(chats.openAppointment(visit.id, patient), /fee is paid/);
  assert.equal(await chats.hasOpenVisit(hospital.id, chart.id), false);
  await prisma.sale.update({ where: { id: visit.consultationSaleId }, data: { status: "PAID", paidAmount: 25 } });

  const room = await chats.openAppointment(visit.id, patient);
  assert.equal(room.linkId, visit.code);
  assert.equal(room.person.label, `Dr. Ali - Doctor - ${doctor.memberCode} - ${hospital.name}`);
  assert.equal((await chats.openAppointment(visit.id, doctor)).id, room.id, "one room for each appointment");
  await chats.send(room.id, "Hello doctor", patient);
  assert.equal((await chats.unreadCount(doctor)).count, 1);
  assert.equal((await chats.get(room.id, doctor)).messages[0].body, "Hello doctor");
  assert.equal((await chats.unreadCount(doctor)).count, 0);
  assert.ok(sent.filter((row) => row.type === "CHAT_MESSAGE").every((row) => !JSON.stringify(row).includes("Hello doctor")), "no message text in notifications");
  await assert.rejects(chats.get(room.id, receptionist), /not found/);
  await assert.rejects(chats.get(room.id, hospitalAdmin), /not found/, "administrators can't read it");
  assert.ok(!JSON.stringify(await panel.chatRooms({ q: visit.code }, hospitalAdmin)).includes("Hello doctor"), "not in the panel either");

  // Each Admin switch stops new messages, and earlier ones stay readable.
  const blocked = async (off, on) => {
    await off();
    await assert.rejects(chats.send(room.id, "x", doctor), /turned this chat off/);
    assert.equal((await chats.get(room.id, doctor)).messages.length, 1);
    await on();
  };
  const pair = (enabled) => panel.setChatPermission({ organizationId: hospital.id, userAId: doctor.id, userBId: patient.id, enabled }, hospitalAdmin);
  await blocked(() => pair(false), () => pair(true));
  await blocked(() => panel.setRoom(room.id, false, hospitalAdmin), () => panel.setRoom(room.id, true, hospitalAdmin));
  await blocked(() => panel.setPersonChat(patient.id, false, hospitalAdmin), () => panel.setPersonChat(patient.id, true, hospitalAdmin));

  const second = await as(await makeUser(hospital, "DOCTOR"));
  const secondProvider = await prisma.provider.create({ data: { organizationId: hospital.id, userId: second.id, fullName: "Dr. Sara", specialty: "Cardiologist" } });
  await prisma.appointment.update({ where: { id: visit.id }, data: { providerId: secondProvider.id } });
  await assert.rejects(chats.get(room.id, doctor), /not found/, "the first doctor loses the chat");
  assert.equal((await chats.get(room.id, second)).messages.length, 1);

  const ended = new Date(Date.now() - 25 * 3_600_000);
  await prisma.appointment.update({ where: { id: visit.id }, data: { status: "COMPLETED", startsAt: new Date(ended.getTime() - 1_800_000), endsAt: ended, completedAt: ended } });
  await assert.rejects(chats.send(room.id, "late", patient), /24 hours/);
});

test("the server's card keys work for the organization they belong to, in either currency, and for nobody else", async () => {
  const keys = { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x", INTEGRATIONS_ORGANIZATION: other.slug };
  const credentials = new PracticeCredentials(prisma, { get: (key) => keys[key] });
  assert.equal((await credentials.stripe(other.id)).account, "server");
  await prisma.organization.update({ where: { id: other.id }, data: { currency: "PKR" } });
  assert.equal((await credentials.stripe(other.id)).account, "server");
  assert.equal(await credentials.stripe(hospital.id), null);
  await prisma.organization.update({ where: { id: other.id }, data: { currency: "USD" } });
});

test("patients can change the time but nothing else, and an unpaid fee is cancelled with the visit", async () => {
  const hours = Object.fromEntries(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) => [day, [{ start: "09:00", end: "17:00" }]]));
  const provider = await prisma.provider.create({ data: { organizationId: hospital.id, fullName: "Dr. Hours", specialty: "Dentist", consultationFee: 10, weeklySchedule: hours } });
  const elsewhere = await prisma.provider.create({ data: { organizationId: hospital.id, fullName: "Dr. Other", specialty: "Dentist", weeklySchedule: hours } });
  const patientUser = await makeUser(hospital, "PATIENT");
  await makePatient(hospital, { userId: patientUser.id });
  const patient = await as(patientUser);
  const at = (days, hour) => {
    const date = new Date(Date.now() + days * 86_400_000);
    date.setUTCHours(hour, 0, 0, 0);
    return date.toISOString();
  };
  const visit = await appointments.create({ providerId: provider.id, startsAt: at(4, 6), visitType: "FOLLOW_UP" }, patient);
  const moved = await appointments.update(visit.id, { startsAt: at(5, 7), providerId: elsewhere.id, overrideWorkingHours: true }, patient);
  assert.equal(moved.provider.id, provider.id);
  assert.equal(moved.startsAt.toISOString(), at(5, 7));
  assert.equal(moved.code, visit.code, "the appointment ID stays the same");
  await assert.rejects(appointments.update(visit.id, { startsAt: at(5, 20), overrideWorkingHours: true }, patient), /hours|available|working/i);
  await appointments.changeStatus(visit.id, { status: "CANCELLED", reason: "Busy" }, patient);
  assert.equal((await prisma.sale.findUnique({ where: { id: visit.consultationSaleId } })).status, "VOID");
});

test("role-to-role chats have one conversation ID, and a room can't have both kinds of link", async () => {
  const a = await as(await makeUser(hospital, "RECEPTIONIST"));
  const b = await as(await makeUser(hospital, "DOCTOR"));
  const outsider = await as(await makeUser(other, "DOCTOR"));
  const room = await chats.openConversation(b.id, a);
  assert.match(room.linkId, /^CONV-\d{6,}$/);
  assert.equal((await chats.openConversation(a.id, b)).id, room.id);
  await assert.rejects(chats.openConversation(outsider.id, a), /wasn't found/, "people in another hospital");
  await assert.rejects(chats.get(room.id, outsider), /not found/);
  // The hospital is at its limit of 5 receptionists by now, so this uses one it already has.
  const c = await prisma.user.findFirstOrThrow({ where: { organizationId: hospital.id, role: "RECEPTIONIST", status: "ACTIVE", id: { not: a.id } } });
  await assert.rejects(chats.openConversation(c.id, a), /can't chat/);
  const visit = await prisma.appointment.findFirst({ where: { organizationId: hospital.id, chatRoom: null } });
  await assert.rejects(prisma.chatRoom.create({ data: { organizationId: hospital.id, appointmentId: visit.id, pairKey: "x:y" } }));
});

test("a hospital's administrator can't see or change other accounts or the Super Admin", async () => {
  await assert.rejects(panel.people({ role: "DOCTOR", organizationId: other.id }, hospitalAdmin), /wasn't found/);
  await assert.rejects(panel.createAccount({ type: "HOSPITAL" }, hospitalAdmin), /Only the Super Admin/);
  await assert.rejects(panel.createId({ role: "ADMIN", organizationId: hospital.id, firstName: "A", lastName: "B" }, hospitalAdmin), /Only the Super Admin/);
  assert.ok((await panel.accounts({}, hospitalAdmin)).every((row) => row.id === hospital.id));
  assert.ok((await panel.appointments({}, hospitalAdmin)).every((row) => row.hospital.id === hospital.id));
  assert.ok((await panel.people({ role: "PATIENT" }, hospitalAdmin)).rows.every((row) => row.hospital.id === hospital.id));
  const owner = await makeUser(other, "ADMIN");
  // Only a main profile can be a Super Admin, and it's put back before anything else runs.
  await prisma.user.update({ where: { id: owner.id }, data: { isSuperAdmin: true } });
  try {
    const profile = await profiles.ensure(prisma, owner.id, hospital.id, { status: "ACTIVE" });
    await assert.rejects(panel.setAccess(profile.id, { access: "OFF" }, hospitalAdmin), /Super Admin's access/);
    assert.ok((await panel.people({ role: "ADMIN" }, hospitalAdmin)).rows.every((row) => row.id !== profile.id));
    // Stage 15: a hospital's own administrator adds and approves its doctors, within the plan.
    await profiles.assertCanApproveDoctor(hospitalAdmin);
  } finally {
    await prisma.user.update({ where: { id: owner.id }, data: { isSuperAdmin: false } });
  }
});
