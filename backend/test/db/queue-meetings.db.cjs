/**
 * Stage 16 against the real database: the waiting-room queue (staff and self-join by link, no
 * duplicates, wrong details refused, positions, call next, reorder), online meetings (clashes,
 * notices, who sees the link), updates to patients, time-off decisions with a note, the patient
 * export by role and the medical chart. Creates its own hospital and deletes only that afterwards.
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const { permissionsForRole } = require("../../dist/auth/permissions.js");
const { QueueService } = require("../../dist/frontdesk/queue.service.js");
const { MeetingService } = require("../../dist/frontdesk/meeting.service.js");
const { PatientUpdateService } = require("../../dist/frontdesk/patient-update.service.js");
const { StaffingService } = require("../../dist/practice/staffing.service.js");
const { PatientChartService } = require("../../dist/patients/patient-chart.service.js");
const { cleanPaperForm, cms1500Problems } = require("../../dist/billing/cms1500.js");
const { onlyThisComputer } = require("../../dist/common/public-url.js");

if (process.env.NODE_ENV === "production") throw new Error("Never run these tests against production.");

const prisma = new PrismaClient();
const tag = randomUUID().slice(0, 8);
const told = [];
const notifications = {
  notifyUser: async (organizationId, userId, notice) => void told.push({ userId, ...notice }),
  notifyRoles: async (organizationId, roles, notice) => void told.push({ roles, ...notice }),
};
const settings = { PUBLIC_APP_URL: "https://clinic.example.test", VIDEO_PROVIDER: "jitsi", VIDEO_BASE_URL: "https://meet.example.test" };
const config = { get: (key, fallback) => settings[key] ?? fallback, getOrThrow: (key) => settings[key] };
const noMail = { isConfigured: () => false, canSendContact: () => false, send: async () => undefined };

const queue = new QueueService(prisma, notifications, config);
const meetings = new MeetingService(prisma, notifications, noMail, config);
const updates = new PatientUpdateService(prisma, notifications);
const staffing = new StaffingService(prisma, notifications);
const charts = new PatientChartService(prisma);

let org, admin, desk, doctorUser, biller, patientUser, provider, otherProvider, alice, bob, carol;

async function as(row) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: row.id }, include: { organization: true } });
  return {
    id: user.id, organizationId: user.organizationId, email: user.email, role: user.role, memberCode: user.memberCode, sessionId: "none",
    accountId: user.id, isSuperAdmin: false, accountType: user.organization.accountType,
    permissions: permissionsForRole(user.role, user.organization.accountType),
  };
}
const makeUser = (role, extra = {}) => prisma.user.create({
  data: { organizationId: org.id, email: `${randomUUID()}@example.test`, passwordHash: "x", role, firstName: role, lastName: tag, emailVerifiedAt: new Date(), ...extra },
});

before(async () => {
  org = await prisma.organization.create({
    data: {
      name: `Queue Clinic ${tag}`, slug: `queue-${tag}`, accountType: "SMALL_PRACTICE", timezone: "UTC",
      subscription: { create: { cycle: "YEARLY", price: 100, currency: "USD", expiresAt: new Date(Date.now() + 30 * 86_400_000) } },
    },
  });
  admin = await makeUser("ADMIN");
  desk = await makeUser("RECEPTIONIST");
  doctorUser = await makeUser("DOCTOR");
  biller = await makeUser("BILLING_SPECIALIST");
  patientUser = await makeUser("PATIENT");
  provider = await prisma.provider.create({ data: { organizationId: org.id, userId: doctorUser.id, fullName: `Dr Test ${tag}`, specialty: "General" } });
  otherProvider = await prisma.provider.create({ data: { organizationId: org.id, fullName: `Dr Other ${tag}`, specialty: "General" } });
  const patient = (first, code, extra = {}) => prisma.patient.create({
    data: { organizationId: org.id, firstName: first, lastName: `Tester${tag}`, memberCode: `Q${tag}${code}`.toUpperCase(), dateOfBirth: new Date("1990-05-17T00:00:00Z"), ...extra },
  });
  alice = await patient("Alice", "A", { userId: patientUser.id, allergies: "Penicillin", medicalHistory: "Asthma" });
  bob = await patient("Bob", "B");
  carol = await patient("Carol", "C");
});

after(async () => {
  const where = { organizationId: org.id };
  for (const model of ["queueEntry", "queueInvite", "meeting", "timeOff", "notification", "auditEvent", "automationMarker", "patient", "provider"]) {
    await prisma[model].deleteMany({ where });
  }
  await prisma.session.deleteMany({ where: { user: where } }).catch(() => undefined);
  await prisma.user.deleteMany({ where });
  await prisma.organization.deleteMany({ where: { id: org.id } });
  await prisma.$disconnect();
});

test("the front desk adds patients once; positions follow the line", async () => {
  const user = await as(desk);
  await queue.add({ patientId: bob.id, providerId: provider.id }, user);
  await assert.rejects(queue.add({ patientId: bob.id }, user), (error) => error.status === 409, "no duplicate in today's queue");
  await queue.add({ patientId: carol.id, providerId: provider.id }, user);
  const day = await queue.list(user);
  const [first, second] = day.entries;
  assert.equal(first.patient.id, bob.id);
  assert.equal(first.position, 1);
  assert.equal(second.position, 2);
  assert.equal(second.ahead, 1);
  assert.equal(day.averageMinutes, null, "no wait estimate until enough visits are finished");
  assert.equal(second.estimatedMinutes, null);
});

test("a patient joins with the link: wrong details are refused, the right ones join once", async () => {
  const invite = await queue.createInvite({ patientId: alice.id }, await as(desk));
  assert.ok(invite.link.startsWith("https://clinic.example.test/queue#"), "the link points at the public address");
  assert.equal(invite.phoneReady, true);
  assert.match(invite.qrDataUrl, /^data:image\/png;base64,/);
  const token = invite.link.split("#")[1];
  assert.equal((await queue.inviteInfo(token)).personal, true);

  await assert.rejects(queue.join(token, { lastName: "Wrong", dateOfBirth: "1990-05-17", patientId: alice.memberCode }), /couldn't confirm/);
  await assert.rejects(queue.join(token, { lastName: alice.lastName, dateOfBirth: "1991-05-17", patientId: alice.memberCode }), /couldn't confirm/);
  await assert.rejects(queue.join(token, { lastName: bob.lastName, dateOfBirth: "1990-05-17", patientId: bob.memberCode }), /couldn't confirm/, "a personal link only works for its patient");

  const joined = await queue.join(token, { lastName: alice.lastName.toUpperCase(), dateOfBirth: "1990-05-17", patientId: alice.memberCode.toLowerCase() });
  assert.equal(joined.alreadyInQueue, false);
  // Each doctor has their own line; Alice chose no doctor, so she's first in the "any doctor" line.
  assert.equal(joined.position, 1);
  assert.equal(joined.ahead, 0);
  assert.ok(joined.statusToken);
  const again = await queue.join(token, { lastName: alice.lastName, dateOfBirth: "1990-05-17", patientId: alice.memberCode });
  assert.equal(again.alreadyInQueue, true, "scanning twice doesn't add them twice");
  assert.equal((await prisma.queueEntry.count({ where: { organizationId: org.id, patientId: alice.id } })), 1);
  assert.equal((await queue.status(again.statusToken)).position, 1);
  await assert.rejects(queue.status(joined.statusToken), /isn't valid/, "the newest status link replaces the old one");
  assert.ok(told.some((notice) => notice.type === "QUEUE_SELF_JOINED"), "the front desk is told");
  assert.ok(told.some((notice) => notice.userId === patientUser.id && notice.type === "QUEUE_JOINED"), "the patient is told they joined");

  const mine = await queue.mine(await as(patientUser));
  assert.equal(mine.position, 1);
});

test("a personal link stops working after too many wrong tries", async () => {
  const invite = await queue.createInvite({ patientId: carol.id }, await as(desk));
  const token = invite.link.split("#")[1];
  for (let i = 0; i < 8; i += 1) {
    await assert.rejects(queue.join(token, { lastName: "Nope", dateOfBirth: "2000-01-01", patientId: carol.memberCode }));
  }
  await assert.rejects(queue.inviteInfo(token), "the link is closed");
});

test("reorder, call next, serve: positions and notices update", async () => {
  const user = await as(desk);
  let day = await queue.list(user);
  const doctorsLine = () => day.entries.filter((row) => row.provider?.id === provider.id && row.status === "WAITING");
  assert.deepEqual(doctorsLine().map((row) => row.patient.id), [bob.id, carol.id]);
  const carolRow = doctorsLine()[1];
  assert.equal((await queue.move(carolRow.id, "top", user)).moved, true);
  day = await queue.list(user);
  assert.deepEqual(doctorsLine().map((row) => [row.patient.id, row.position]), [[carol.id, 1], [bob.id, 2]], "moved to the front of the doctor's line");

  // The doctor calls their own next patient: Carol.
  const fromDoctor = await queue.callNext({}, await as(doctorUser));
  assert.equal(fromDoctor.id, carolRow.id);
  await queue.update(fromDoctor.id, { status: "SERVED" }, await as(doctorUser));
  day = await queue.list(user);
  assert.deepEqual(doctorsLine().map((row) => [row.patient.id, row.position, row.ahead]), [[bob.id, 1, 0]]);

  // The desk calls the "any doctor" line: Alice, who has an account, is told to come in.
  const called = await queue.callNext({ providerId: null }, user);
  assert.equal(called.status, "CALLED");
  assert.ok(told.some((notice) => notice.userId === patientUser.id && notice.type === "QUEUE_CALLED"), "the patient is told to come in");
  await queue.update(called.id, { status: "NO_SHOW" }, user);
  await queue.update(called.id, { status: "WAITING" }, user);
  day = await queue.list(user);
  assert.equal(day.entries.find((row) => row.id === called.id).status, "WAITING", "back in line after a mistake");
  await assert.rejects(queue.list(await as(biller)), "billers don't see the waiting room");
});

test("meetings: the front desk books them, clashes are refused, only the desk sees the raw link", async () => {
  const user = await as(desk);
  const startsAt = new Date(Date.now() + 2 * 86_400_000);
  startsAt.setUTCHours(10, 0, 0, 0);
  const meeting = await meetings.create({ patientId: alice.id, providerId: provider.id, startsAt: startsAt.toISOString(), durationMinutes: 30, mode: "VIDEO" }, user);
  assert.equal(meeting.status, "SCHEDULED");
  assert.match(meeting.joinUrl, /^https:\/\/meet\.example\.test\/MedSync/);
  assert.ok(told.some((notice) => notice.userId === patientUser.id && notice.type === "MEETING_SCHEDULED"));
  assert.ok(told.some((notice) => notice.userId === doctorUser.id && notice.type === "MEETING_SCHEDULED"));
  await assert.rejects(
    meetings.create({ patientId: bob.id, providerId: provider.id, startsAt: new Date(startsAt.getTime() + 10 * 60_000).toISOString(), durationMinutes: 30, mode: "AUDIO" }, user),
    /another meeting/,
  );
  await assert.rejects(meetings.create({ patientId: bob.id, providerId: provider.id, startsAt: startsAt.toISOString(), mode: "AUDIO" }, await as(patientUser)), "patients can't book");

  const seen = await meetings.list(await as(patientUser));
  assert.equal(seen.meetings.length, 1, "the patient sees their meeting");
  assert.equal(seen.meetings[0].joinUrl, null, "and joins through the Join button, not a stored link");
  assert.equal((await meetings.list(await as(biller)).catch(() => ({ meetings: [] }))).meetings.length, 0);
  await assert.rejects(meetings.join(meeting.id, await as(patientUser)), /opens 15 minutes before/);

  await meetings.cancel(meeting.id, user);
  assert.ok(told.some((notice) => notice.type === "MEETING_CANCELLED"));

  const call = await meetings.startCall({ with: "DOCTOR", providerId: otherProvider.id, mode: "AUDIO" }, user);
  assert.equal(call.kind, "INSTANT");
  assert.match(call.joinUrl, /startAudioOnly=true/);
  const room = await meetings.join(call.id, user);
  assert.ok(room.joinUrl);
});

test("updates to patients reach their portal; patients without an account are reported", async () => {
  const sent = await updates.send(alice.id, { title: "Your lab results are ready", message: "Please book a follow-up." }, await as(doctorUser));
  assert.equal(sent.delivered, true);
  assert.ok(told.some((notice) => notice.userId === patientUser.id && notice.type === "PATIENT_UPDATE" && notice.title === "Your lab results are ready"));
  const none = await updates.send(bob.id, { title: "Hello" }, await as(desk));
  assert.equal(none.delivered, false);
  await assert.rejects(updates.send(alice.id, { title: "Hi" }, await as(biller)), "billers don't send updates");
  const audit = await prisma.auditEvent.findFirst({ where: { organizationId: org.id, action: "PATIENT_UPDATE_SENT" } });
  assert.ok(audit);
  assert.ok(!JSON.stringify(audit.details ?? {}).includes("follow-up"), "the message itself isn't kept in the audit log");
});

test("time off: the admin sees who asked, decides once with a note, and the employee is told", async () => {
  const request = await staffing.requestTimeOff({ startDate: "2027-01-10", endDate: "2027-01-12", kind: "VACATION", reason: "Family trip" }, await as(desk));
  assert.ok(told.some((notice) => notice.type && /asked for time off/.test(notice.title ?? "")), "the admin is told");
  const pending = await staffing.allTimeOff(await as(admin), "PENDING");
  const row = pending.find((item) => item.id === request.id);
  assert.equal(row.person.roleLabel, "Receptionist");
  assert.equal(row.days, 3);
  await staffing.decideTimeOff(request.id, "DENIED", await as(admin), undefined, "Short-staffed that week");
  const saved = await prisma.timeOff.findUniqueOrThrow({ where: { id: request.id } });
  assert.equal(saved.status, "DENIED");
  assert.equal(saved.decisionNote, "Short-staffed that week");
  assert.ok(told.some((notice) => notice.userId === desk.id && /Short-staffed/.test(notice.body ?? "")), "the note reaches the employee");
  await assert.rejects(staffing.decideTimeOff(request.id, "APPROVED", await as(admin)), "a decided request can't be decided again");
  const history = await staffing.allTimeOff(await as(admin));
  assert.ok(history.some((item) => item.id === request.id && item.decidedBy));
});

test("patient export: columns depend on the role; never the national ID", async () => {
  const front = await charts.export(await as(desk));
  assert.equal(front.includesClinical, false);
  assert.ok(!front.columns.some((column) => /allerg/i.test(column)));
  assert.ok(front.rows.some((row) => row.includes(alice.memberCode)));
  const clinical = await charts.export(await as(doctorUser));
  assert.equal(clinical.includesClinical, true);
  assert.ok(clinical.rows.some((row) => row.includes("Penicillin")));
  for (const result of [front, clinical]) assert.ok(!result.columns.some((column) => /cnic|national/i.test(column)));
  assert.ok(await prisma.auditEvent.findFirst({ where: { organizationId: org.id, action: "PATIENTS_EXPORTED" } }));
});

test("medical chart: billers and doctors only, and every view is audited", async () => {
  const chart = await charts.chart(alice.id, await as(biller));
  assert.equal(chart.patient.memberCode, alice.memberCode);
  assert.equal(chart.patient.allergies, "Penicillin");
  assert.deepEqual(chart.encounters, []);
  await assert.rejects(charts.chart(alice.id, await as(desk)), "the front desk uses the patient page instead");
  assert.ok(await prisma.auditEvent.findFirst({ where: { organizationId: org.id, action: "CHART_VIEWED" } }));
});

test("CMS-1500 extra boxes are checked, and missing required boxes are listed", () => {
  assert.throws(() => cleanPaperForm({ autoAccident: true }), /10b/);
  assert.throws(() => cleanPaperForm({ resubmissionCode: "7" }), /22/);
  assert.throws(() => cleanPaperForm({ unableToWorkFrom: "2026-02-10", unableToWorkTo: "2026-02-01" }), /16/);
  assert.throws(() => cleanPaperForm({ currentIllnessDate: "31/12/2026" }), /14/);
  const clean = cleanPaperForm({ autoAccident: true, autoAccidentState: "tx", lines: { 1: { emergency: true }, x: { emergency: true } }, junk: "ignored" });
  assert.equal(clean.autoAccidentState, "TX");
  assert.deepEqual(Object.keys(clean.lines), ["1"]);
  assert.equal(clean.junk, undefined);
  const problems = cms1500Problems({
    insured: { memberId: null, firstName: "", lastName: "", relationship: "01" },
    patient: { firstName: "A", lastName: "B", dateOfBirth: null, sex: "U", address: null, city: null, region: null, postalCode: null },
    payer: { name: null }, diagnoses: [], lines: [],
    billingProvider: { name: "Clinic", npi: null, taxId: null, address: null, city: null, postalCode: null },
    renderingProvider: { name: "Dr" }, referringProvider: null, paper: {},
  });
  for (const box of ["1a", "3", "4", "5", "11a", "21", "24", "25", "33", "33a"]) assert.ok(problems.some((problem) => problem.box === box), `box ${box} is reported`);
});

test("QR links on localhost are flagged, because phones can't open them", () => {
  assert.equal(onlyThisComputer("http://localhost:3000/queue#x"), true);
  assert.equal(onlyThisComputer("http://127.0.0.1:3000/join"), true);
  assert.equal(onlyThisComputer("http://192.168.1.20:3000/join"), false);
  assert.equal(onlyThisComputer("https://clinic.example.test/join"), false);
});
