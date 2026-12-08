/**
 * Cases, custom reports, return-visit reminders and claim service dates against the
 * real database. Creates its own organization and deletes only that afterwards.
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const { permissionsForRole } = require("../../dist/access/auth/permissions.js");
const { CasesService } = require("../../dist/practice-operations/cases/cases.service.js");
const { CustomReportsService } = require("../../dist/practice-operations/cases/custom-reports.service.js");
const { AutomationService } = require("../../dist/platform/automation/automation.service.js");
const { ClaimService } = require("../../dist/revenue-cycle/billing/claim.service.js");
const { calendarDay } = require("../../dist/platform/common/zoned-time.js");

if (process.env.NODE_ENV === "production") throw new Error("Never run these tests against production.");

const prisma = new PrismaClient();
const tag = `test-${randomUUID().slice(0, 8)}`;
const DAY = 86_400_000;
const sent = [];
const notifications = {
  notifyUser: async (_org, userId, input) => sent.push({ userId, ...input }),
  notifyRoles: async (_org, roles, input) => sent.push({ roles, ...input }),
};
let org, provider, patient, admin, doctor, billing, cases, reports;

async function makeUser(role) {
  const row = await prisma.user.create({ data: { organizationId: org.id, email: `${randomUUID()}@example.test`, passwordHash: "x", role, firstName: role } });
  return { id: row.id, organizationId: org.id, role, permissions: permissionsForRole(role) };
}

before(async () => {
  org = await prisma.organization.create({ data: { name: tag, slug: tag, timezone: "America/New_York" } });
  [admin, doctor, billing] = [await makeUser("ADMIN"), await makeUser("DOCTOR"), await makeUser("BILLING_SPECIALIST")];
  provider = await prisma.provider.create({ data: { organizationId: org.id, fullName: "Dr. Test", specialty: "Family Medicine" } });
  patient = await prisma.patient.create({ data: { organizationId: org.id, firstName: "Pat", lastName: tag } });
  cases = new CasesService(prisma, notifications);
  reports = new CustomReportsService(prisma, notifications);
});

after(async () => {
  const where = { organizationId: org.id };
  for (const model of ["automationMarker", "savedReport", "caseNote", "caseStep", "careCase", "caseWorkflow", "claimStatusEvent", "claimLine", "claim", "feeScheduleItem", "encounterDiagnosis", "encounterProcedure", "encounter", "insurancePolicy", "payer", "payment", "sale", "appointment", "auditEvent", "patient", "provider", "user"]) {
    await prisma[model].deleteMany({ where });
  }
  await prisma.organization.delete({ where: { id: org.id } });
  await prisma.$disconnect();
});

const open = (input, user = admin) => cases.create({ patientId: patient.id, type: "GRIEVANCE", title: "Case", ownerId: user.id, ...input }, user);

test("an evening visit's claim has the practice's date, not the next day", async () => {
  assert.equal(calendarDay(new Date("2026-01-16T00:30:00Z"), "America/New_York").toISOString(), "2026-01-15T12:00:00.000Z");
  assert.equal(calendarDay(new Date("2026-07-16T03:59:00Z"), "America/New_York").toISOString().slice(0, 10), "2026-07-15");
  assert.equal(calendarDay(new Date("2026-07-16T04:00:00Z"), "America/New_York").toISOString().slice(0, 10), "2026-07-16");

  const payer = await prisma.payer.create({ data: { organizationId: org.id, name: "Payer" } });
  await prisma.insurancePolicy.create({ data: { organizationId: org.id, patientId: patient.id, payerName: "Payer", payerId: payer.id } });
  await prisma.feeScheduleItem.create({ data: { organizationId: org.id, codeSystem: "CPT", code: "99213", description: "Visit", amount: 100 } });
  const encounter = await prisma.encounter.create({
    data: {
      organizationId: org.id, patientId: patient.id, providerId: provider.id, serviceAt: new Date("2026-01-16T00:30:00Z"), status: "SIGNED", codingStatus: "CODED",
      procedures: { create: [{ codeSystem: "CPT", code: "99213", description: "Office visit", diagnosisPointers: [1] }] },
      diagnoses: { create: [{ codeSystem: "ICD10CM", code: "J029", sequence: 1 }] },
    },
  });
  const claims = new ClaimService(prisma, notifications, {}, {});
  claims.validateNow = async () => undefined;
  claims.get = async (id) => prisma.claim.findUnique({ where: { id } });
  const claim = await claims.create({ encounterId: encounter.id }, billing);
  assert.equal(claim.serviceDate.toISOString(), "2026-01-15T12:00:00.000Z");
});

test("clinical cases are hidden from people without clinical access, everywhere", async () => {
  const clinical = await open({ type: "CARE_MANAGEMENT" }, doctor);
  const other = await open({ type: "APPEAL" }, billing);
  assert.deepEqual((await cases.list(billing, {})).map((row) => row.id), [other.id]);
  assert.equal((await cases.list(doctor, {})).length, 2);
  for (const call of [() => cases.get(clinical.id, admin), () => cases.update(clinical.id, { title: "x" }, admin), () => cases.addNote(clinical.id, "x", billing), () => cases.addStep(clinical.id, { title: "x" }, billing)]) {
    await assert.rejects(call(), /not found/);
  }
  await assert.rejects(open({ type: "CARE_MANAGEMENT", ownerId: doctor.id }, admin), /Only clinicians/);
  await assert.rejects(open({ type: "CARE_MANAGEMENT", ownerId: billing.id }, doctor), /clinician must own/);
  await assert.rejects(cases.update(clinical.id, { ownerId: billing.id }, doctor), /clinician must own/);
  assert.deepEqual(await cases.list(billing, { type: "CARE_MANAGEMENT" }), [], "the type filter can't get around it");
  assert.equal((await cases.options(billing)).types.some((type) => type.clinical), false);
  await assert.rejects(cases.list({ ...billing, role: "PATIENT" }, {}), /for staff/);
  await assert.rejects(cases.get(other.id, { ...doctor, organizationId: "another" }), /not found/);
});

test("a workflow's steps are copied with due dates, and later changes don't affect open cases", async () => {
  const input = { name: "Appeal", type: "APPEAL", active: true, steps: [{ title: "Request records", dueDays: 0 }, { title: "Send appeal", dueDays: 30 }] };
  await assert.rejects(cases.saveWorkflow(null, input, billing), /Only administrators/);
  const { workflows } = await cases.saveWorkflow(null, input, admin);
  const row = await open({ type: "APPEAL", workflowId: workflows[0].id }, billing);
  assert.equal((new Date(row.steps[1].dueDate) - new Date(row.steps[0].dueDate)) / DAY, 30);
  await cases.saveWorkflow(workflows[0].id, { ...input, active: false, steps: [{ title: "Changed", dueDays: 1 }] }, admin);
  assert.equal((await cases.get(row.id, billing)).steps[0].title, "Request records");
  await assert.rejects(open({ type: "APPEAL", workflowId: workflows[0].id }, billing), /isn't available/);
  await assert.rejects(open({ type: "GRIEVANCE", workflowId: workflows[0].id }, billing), /isn't available/);
});

test("closing needs an outcome, closed cases can't change, and every change stays in the notes", async () => {
  const row = await open({ dueDate: "2026-02-03" });
  const { steps } = await cases.addStep(row.id, { title: "Call back" }, admin);
  await cases.setStep(row.id, steps[0].id, "DONE", admin);
  await assert.rejects(cases.update(row.id, { status: "CLOSED" }, admin), /outcome/);
  await assert.rejects(cases.update(row.id, { dueDate: "2026-02-31" }, admin), /valid date/);
  await cases.update(row.id, { status: "CLOSED", outcome: "Resolved by phone" }, admin);
  await assert.rejects(cases.update(row.id, { title: "New" }, admin), /closed/);
  await assert.rejects(cases.setStep(row.id, steps[0].id, "OPEN", admin), /closed/);
  await cases.addNote(row.id, "Patient called to say thanks", admin);
  const reopened = await cases.update(row.id, { status: "OPEN" }, admin);
  assert.equal(reopened.outcome, null);
  const notes = reopened.notes.map((note) => note.body).join("\n");
  for (const part of ["Case opened", "Step added", "Step done", "Outcome: Resolved by phone", "say thanks", "Case reopened"]) assert.ok(notes.includes(part), part);
  const results = await Promise.allSettled([1, 2].map((n) => cases.update(row.id, { status: "CLOSED", outcome: `Done ${n}` }, admin)));
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
});

test("owners hear about late work once, and someone else does if they've left", async () => {
  await prisma.careCase.updateMany({ where: { organizationId: org.id }, data: { status: "CLOSED" } });
  const row = await open({ dueDate: "2026-01-01", ownerId: billing.id });
  sent.length = 0;
  assert.equal((await cases.remindOverdue(org.id)).items, 1);
  assert.equal((await cases.remindOverdue(org.id)).items, 0);
  assert.equal(sent[0].userId, billing.id);
  const leaver = await makeUser("DOCTOR");
  await open({ type: "CARE_MANAGEMENT", dueDate: "2026-01-01", ownerId: leaver.id }, doctor);
  await prisma.user.update({ where: { id: leaver.id }, data: { status: "INACTIVE" } });
  await cases.remindOverdue(org.id);
  assert.deepEqual(sent.at(-1).roles, ["DOCTOR"], "clinical cases aren't sent to administrators");
  assert.equal((await cases.list(billing, {})).find((item) => item.id === row.id).overdue, true);
});

const config = (extra = {}) => ({ columns: ["date", "reference", "amount"], filters: [], period: "CUSTOM", from: "2026-03-01", to: "2026-03-31", ...extra });

test("reports filter, group and total exactly, and include both ends of the period", async () => {
  const pay = (reference, date, amount, method = "CASH") => ({ organizationId: org.id, reference: `${tag}-${reference}`, source: "PATIENT", payerName: "Pat", paymentDate: new Date(date), method, amount });
  await prisma.payment.createMany({ data: [
    pay("a", "2026-02-28T12:00:00Z", 1000), pay("b", "2026-03-01T12:00:00Z", "0.10"), pay("c", "2026-03-15T12:00:00Z", "0.20", "CHECK"),
    pay("d", "2026-03-31T12:00:00Z", "5.00"), pay("e", "2026-04-01T12:00:00Z", 1000),
  ] });
  const all = await reports.run("payments", config(), billing);
  assert.deepEqual([all.count, all.totals.amount], [3, "5.30"]);
  assert.deepEqual(Object.keys(all.rows[0]), ["date", "reference", "amount"]);
  const filter = (column, operator, value) => config({ filters: [{ column, operator, value }] });
  assert.equal((await reports.run("payments", filter("amount", "at_least", "0.20"), billing)).count, 2);
  assert.equal((await reports.run("payments", filter("method", "is", "check"), billing)).count, 1);
  assert.equal((await reports.run("payments", filter("date", "at_most", "2026-03-15"), billing)).count, 2);
  const grouped = await reports.run("payments", config({ groupBy: "method" }), billing);
  assert.deepEqual(grouped.groups, [{ value: "Cash", count: 2, totals: { amount: "5.10" } }, { value: "Check", count: 1, totals: { amount: "0.20" } }]);
  assert.deepEqual(grouped.rows, []);

  // An evening visit counts on the practice's day.
  await prisma.appointment.create({ data: { organizationId: org.id, patientId: patient.id, providerId: provider.id, startsAt: new Date("2026-04-01T01:30:00Z"), endsAt: new Date("2026-04-01T02:00:00Z"), status: "COMPLETED", visitType: "FOLLOW_UP", createdById: admin.id } });
  const visits = await reports.run("appointments", config({ columns: ["date"] }), admin);
  assert.deepEqual(visits.rows, [{ date: "2026-03-31" }]);
  assert.equal((await reports.run("claims", config({ columns: ["date"], from: "2026-01-15", to: "2026-01-15" }), billing)).rows[0].date, "2026-01-15");
});

test("reports can't read anything outside their lists, and never include clinical cases", async () => {
  await assert.rejects(reports.run("users", config(), admin), /can't report/);
  await assert.rejects(reports.run("__proto__", config(), admin), /can't report/);
  await assert.rejects(reports.run("payments", config({ columns: ["constructor"] }), admin), /at least one column/);
  await assert.rejects(reports.run("payments", config({ groupBy: "toString" }), admin), /group by/);
  await assert.rejects(reports.run("payments", config({ filters: [{ column: "amount", operator: "is", value: "1 OR 1=1" }] }), admin), /enter an amount/);
  await assert.rejects(reports.run("payments", config({ from: "2020-01-01" }), admin), /two years/);
  await assert.rejects(reports.run("payments", config(), doctor), /administrators and billing/);
  const today = new Date().toISOString().slice(0, 10);
  const result = await reports.run("cases", { columns: ["type"], filters: [], period: "LAST_7_DAYS" }, admin);
  assert.ok(result.count > 0 && result.rows.every((row) => row.type !== "Care management"), today);
});

test("saved reports belong to one person, and reminders go out once on the right days", async () => {
  const monthly = { name: "Cash", dataset: "payments", config: config({ period: "LAST_MONTH" }), reminder: "MONTHLY" };
  await assert.rejects(reports.save(null, { ...monthly, config: config() }, billing), /period that moves/);
  const { saved } = await reports.save(null, monthly, billing);
  assert.equal((await reports.options(admin)).saved.length, 0);
  await assert.rejects(reports.save(saved[0].id, monthly, admin), /not found/);
  await assert.rejects(reports.remove(saved[0].id, admin), /not found/);
  sent.length = 0;
  await reports.remind(org.id, new Date("2026-05-02T16:00:00Z"));
  assert.equal(sent.length, 0);
  // Still April 30 in New York.
  await reports.remind(org.id, new Date("2026-05-01T02:00:00Z"));
  assert.equal(sent.length, 0);
  await reports.remind(org.id, new Date("2026-05-01T16:00:00Z"));
  await reports.remind(org.id, new Date("2026-05-01T18:00:00Z"));
  assert.equal(sent.length, 1);
  await reports.remove(saved[0].id, billing);
});

test("return-visit reminders go once to patients with nothing booked since a visit six months ago", async () => {
  const now = new Date();
  const person = async (visits) => {
    const login = await makeUser("PATIENT");
    const row = await prisma.patient.create({ data: { organizationId: org.id, userId: login.id, firstName: "R", lastName: tag } });
    for (const [days, status] of visits) {
      const startsAt = new Date(now.getTime() + days * DAY);
      await prisma.appointment.create({ data: { organizationId: org.id, patientId: row.id, providerId: provider.id, startsAt, endsAt: new Date(startsAt.getTime() + 1_800_000), status, visitType: "FOLLOW_UP", createdById: admin.id } });
    }
    return login.id;
  };
  const due = await person([[-200, "COMPLETED"], [-190, "COMPLETED"]]);
  const cancelled = await person([[-190, "COMPLETED"], [5, "CANCELLED"]]);
  await person([[-190, "COMPLETED"], [5, "SCHEDULED"]]);
  await person([[-190, "COMPLETED"], [-20, "COMPLETED"]]);
  await person([[-400, "COMPLETED"]]);
  await person([[-100, "COMPLETED"]]);
  sent.length = 0;
  const automation = new AutomationService(prisma, {}, notifications);
  const target = { id: org.id, timezone: "America/New_York" };
  await automation.returnVisits(target, now);
  await automation.returnVisits(target, now);
  assert.deepEqual(sent.map((row) => row.userId).sort(), [due, cancelled].sort());
});
