/**
 * Merging charts, the health record, labs, ratings and care plans against the real
 * database. Creates its own organization and deletes only that afterwards.
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const { PatientMergeService, PATIENT_TABLES } = require("../../dist/clinical-care/patients/patient-merge.service.js");
const { PatientService } = require("../../dist/clinical-care/patients/patient.service.js");
const { HealthRecordService } = require("../../dist/clinical-care/clinical/health-record.service.js");
const { CareService } = require("../../dist/practice-operations/practice/care.service.js");
const { PaymentService } = require("../../dist/revenue-cycle/billing/payment.service.js");
const { StatementService } = require("../../dist/revenue-cycle/billing/statement.service.js");
const { SalesService } = require("../../dist/revenue-cycle/sales/sales.service.js");

if (process.env.NODE_ENV === "production") throw new Error("Never run these tests against production.");

const prisma = new PrismaClient();
const tag = `test-${randomUUID().slice(0, 8)}`;
const sent = [];
const notifications = { notifyUser: async (_org, _user, input) => sent.push(input), notifyRoles: async () => undefined };
let org, admin, doctor;

const actor = (row) => ({ id: row.id, organizationId: org.id, role: row.role, permissions: [] });
const makeUser = (role) => prisma.user.create({ data: { organizationId: org.id, email: `${randomUUID()}@example.test`, passwordHash: "x", role } });
const makePatient = (data = {}) => prisma.patient.create({ data: { organizationId: org.id, firstName: "Pat", lastName: tag, ...data } });

before(async () => {
  org = await prisma.organization.create({ data: { name: tag, slug: tag } });
  admin = actor(await makeUser("ADMIN"));
  doctor = actor(await makeUser("DOCTOR"));
});

after(async () => {
  const where = { organizationId: org.id };
  for (const model of ["planCheckIn", "treatmentPlan", "review", "labOrder", "clinicalItem", "disclosure", "vitalSigns", "familyLink", "insurancePolicy", "staffTask", "patientDocument", "giftCard", "payment", "sale", "notification", "auditEvent", "patient", "user"]) {
    await prisma[model].deleteMany({ where });
  }
  await prisma.organization.delete({ where: { id: org.id } });
  await prisma.$disconnect();
});

test("merging moves records, fills blanks, keeps safety text and moves the portal account", async () => {
  const merges = new PatientMergeService(prisma);
  const login = await makeUser("PATIENT");
  const keep = await makePatient({ phone: "5185550100", allergies: "Penicillin" });
  const duplicate = await makePatient({ email: "pat@example.test", allergies: "Latex", userId: login.id, dateOfBirth: new Date("1980-01-01") });
  const child = await makePatient({ firstName: "Kid" });
  const policy = { organizationId: org.id, payerName: "Payer", isPrimary: true };
  await prisma.insurancePolicy.create({ data: { ...policy, patientId: keep.id } });
  await prisma.insurancePolicy.create({ data: { ...policy, patientId: duplicate.id } });
  const link = { organizationId: org.id, createdById: admin.id };
  await prisma.familyLink.createMany({ data: [
    { ...link, patientId: child.id, guardianId: keep.id },
    { ...link, patientId: child.id, guardianId: duplicate.id },
    { ...link, patientId: duplicate.id, guardianId: keep.id },
  ] });
  await prisma.clinicalItem.create({ data: { organizationId: org.id, patientId: duplicate.id, kind: "ALLERGY", name: "Latex", recordedById: doctor.id } });
  await prisma.giftCard.create({ data: { organizationId: org.id, purchaserPatientId: duplicate.id, code: tag, initialAmount: 5, balance: 5, createdById: admin.id } });

  const preview = await merges.preview(keep.id, duplicate.id, admin);
  assert.deepEqual(preview.blockers, []);
  assert.equal(preview.movesPortal, true);
  await merges.merge(keep.id, duplicate.id, admin);

  const after = await prisma.patient.findUnique({ where: { id: keep.id } });
  assert.equal(after.email, "pat@example.test");
  assert.equal(after.phone, "5185550100");
  assert.equal(after.userId, login.id);
  assert.match(after.allergies, /Penicillin[\s\S]*Latex/);
  const old = await prisma.patient.findUnique({ where: { id: duplicate.id } });
  assert.deepEqual([old.mergedIntoId, old.status, old.userId], [keep.id, "ARCHIVED", null]);
  assert.equal(await prisma.insurancePolicy.count({ where: { patientId: keep.id, isPrimary: true } }), 1);
  assert.equal(await prisma.insurancePolicy.count({ where: { patientId: keep.id } }), 2);
  assert.deepEqual((await prisma.familyLink.findMany({ where: { organizationId: org.id } })).map((row) => [row.patientId, row.guardianId]), [[child.id, keep.id]]);
  for (const { model, field } of PATIENT_TABLES) {
    const table = prisma[model[0].toLowerCase() + model.slice(1)];
    assert.equal(await table.count({ where: { [field]: duplicate.id } }), 0, `${model}.${field} still points at the merged chart`);
  }
  await assert.rejects(merges.merge(keep.id, duplicate.id, admin), /already merged/);
  const listed = (await new PatientService(prisma).list(admin)).map((row) => row.id);
  assert.ok(listed.includes(keep.id) && !listed.includes(duplicate.id));
});

test("charts that may be two people, or that both have portal accounts, can't be merged", async () => {
  const merges = new PatientMergeService(prisma);
  const a = await makePatient({ dateOfBirth: new Date("1980-01-01"), userId: (await makeUser("PATIENT")).id });
  const b = await makePatient({ dateOfBirth: new Date("1981-01-01") });
  const c = await makePatient({ userId: (await makeUser("PATIENT")).id });
  await assert.rejects(merges.merge(a.id, b.id, admin), /dates of birth are different/);
  await assert.rejects(merges.merge(a.id, c.id, admin), /portal account/);
  await assert.rejects(merges.merge(a.id, a.id, admin), /two different charts/);
  await assert.rejects(merges.merge(a.id, b.id, { ...admin, organizationId: "another" }), /not found/);
});

test("every patient is listed, page by page", async () => {
  await prisma.patient.createMany({ data: Array.from({ length: 1010 }, () => ({ organizationId: org.id, firstName: "Same", lastName: "Name" })) });
  const service = new PatientService(prisma);
  const seen = new Set();
  for (let page = await service.list(admin); ; page = await service.list(admin, page.at(-1).id)) {
    page.forEach((row) => seen.add(row.id));
    if (page.length < 500) break;
  }
  assert.equal(seen.size, await prisma.patient.count({ where: { organizationId: org.id, mergedIntoId: null } }));
  await assert.rejects(service.list(admin, "unknown"), /Reload/);
});

test("history lists reach every row, even when all the dates are the same", async () => {
  const paymentDate = new Date("2026-01-05T12:00:00Z");
  await prisma.payment.createMany({ data: Array.from({ length: 430 }, (_, index) => ({
    organizationId: org.id, reference: `${tag}-${index}`, source: "PATIENT", payerName: "Pat", paymentDate, createdAt: paymentDate, method: "CASH", amount: 1,
    status: index % 2 ? "POSTED" : "RECEIVED",
  })) });
  const payments = new PaymentService(prisma, {});
  const seen = [];
  for (let page = await payments.list({}, admin); ; page = await payments.list({ after: page.at(-1).id }, admin)) {
    seen.push(...page.map((row) => row.id));
    if (page.length < 200) break;
  }
  assert.equal(seen.length, 430);
  assert.equal(new Set(seen).size, 430);

  // The last row shown can leave the list (posted meanwhile) without hiding the rest.
  const first = await payments.list({ status: "RECEIVED" }, admin);
  await prisma.payment.update({ where: { id: first.at(-1).id }, data: { status: "POSTED" } });
  assert.equal((await payments.list({ status: "RECEIVED", after: first.at(-1).id }, admin)).length, 15);
  await assert.rejects(payments.list({ after: first[0].id }, { ...admin, organizationId: "another" }), /Reload/);
  assert.deepEqual(await new StatementService(prisma, {}, {}).listStatements(admin), []);
});

test("a patient's purchases owed include every open sale, not just the latest", async () => {
  const login = await makeUser("PATIENT");
  const patient = await makePatient({ userId: login.id });
  await prisma.sale.createMany({ data: Array.from({ length: 60 }, (_, index) => ({
    organizationId: org.id, number: `${tag}-S${index}`, patientId: patient.id, customerName: "Pat", subtotal: 2, total: 2, createdById: admin.id,
  })) });
  const sales = new SalesService(prisma, {}, { isAvailable: async () => false });
  assert.equal(Number((await sales.myWallet(actor(login))).owed), 120);
});

test("allergy and duplicate prompts must be confirmed, and mistakes are kept but marked", async () => {
  const records = new HealthRecordService(prisma, notifications);
  const patient = await makePatient();
  const add = (input) => records.saveItem(patient.id, null, input, doctor);
  const allergy = await add({ kind: "ALLERGY", name: "Penicillin", reaction: "Hives" });
  const medication = { kind: "MEDICATION", name: "Amoxicillin 500 mg" };
  await assert.rejects(add(medication), (error) => error.getResponse().code === "SAFETY_WARNINGS" && /Hives/.test(error.message));
  await add({ ...medication, confirmWarnings: true });
  await assert.rejects(add({ kind: "MEDICATION", name: "amoxicillin" }), (error) => error.getResponse().warnings.length === 2);
  await add({ kind: "MEDICATION", name: "Lisinopril 10 mg" });
  await assert.rejects(add({ kind: "IMMUNIZATION", name: "Influenza" }), /date the vaccine/);
  await assert.rejects(add({ kind: "PROBLEM", name: "Asthma", startDate: "2026-02-31" }), /valid date/);

  await records.saveItem(patient.id, allergy.id, { status: "ENTERED_IN_ERROR" }, doctor);
  await assert.rejects(records.saveItem(patient.id, allergy.id, { status: "ACTIVE" }, doctor), /can't be changed/);
  assert.equal((await records.items(patient.id, doctor)).length, 3);
  await assert.rejects(records.items(patient.id, { ...doctor, organizationId: "another" }), /not found/);
});

test("labs follow their steps, and patients see only reviewed, shared results", async () => {
  const records = new HealthRecordService(prisma, notifications);
  const login = await makeUser("PATIENT");
  const me = actor(login);
  const patient = await makePatient({ userId: login.id, phone: "(518) 555-0100", smsOptIn: true });
  const order = await records.createLab(patient.id, { tests: ["CBC", "CBC", " "], diagnosisCodes: ["e11.9"] }, doctor);
  assert.deepEqual([order.tests, order.diagnosisCodes], [["CBC"], ["E11.9"]]);
  await assert.rejects(records.reviewLab(order.id, { share: true }, doctor), /can't be changed/);
  await records.collectLab(order.id, doctor);
  await records.saveResults(order.id, [{ name: "Hemoglobin", value: "9.1", unit: "g/dL", range: "12-16", flag: "LOW" }], doctor);
  assert.equal((await records.mine(me)).labs.length, 0);
  await records.reviewLab(order.id, { note: "Low; repeat in 2 weeks", share: false }, doctor);
  assert.equal((await records.mine(me)).labs.length, 0);
  assert.equal(JSON.parse((await records.download(null, me)).body).entry.some((entry) => entry.resource.resourceType === "DiagnosticReport"), false);
  await records.shareLab(order.id, true, doctor);
  assert.equal((await records.mine(me)).labs[0].results[0].value, "9.1");
  assert.equal(sent.filter((row) => row.type === "LAB_RESULT_SHARED").length, 1);
  await assert.rejects(records.cancelLab(order.id, "mistake", doctor), /can't be changed/);

  // Text consent belongs to the old number.
  const updated = await records.updateMine({ phone: "+1 518-555-0199", city: "Albany" }, me);
  assert.deepEqual([updated.patient.smsOptIn, updated.patient.city, updated.patient.phone], [false, "Albany", "+15185550199"]);
  await records.updateMine({ smsOptIn: true }, me);
  assert.equal((await records.updateMine({ phone: "+1 (518) 555 0199" }, me)).patient.smsOptIn, true, "reformatting the number keeps consent");
  // A new number without its country can't be read, so it's refused.
  await assert.rejects(records.updateMine({ phone: "518-555-0100" }, me), /valid phone number/);
  await assert.rejects(records.updateMine({ emergencyContactPhone: "12345" }, me), /valid emergency contact's phone number/);
  await assert.rejects(records.mine(doctor), /for patients/);

  // Every reference in the download points at something in it.
  const bundle = JSON.parse((await records.download(null, me)).body);
  const urls = new Set(bundle.entry.map((entry) => entry.fullUrl));
  assert.equal(urls.size, bundle.entry.length);
  for (const [, reference] of JSON.stringify(bundle).matchAll(/"reference":"([^"]+)"/g)) assert.ok(urls.has(reference), reference);
  for (const url of urls) assert.match(url, /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("disclosures are voided with a reason, never deleted", async () => {
  const records = new HealthRecordService(prisma, notifications);
  const patient = await makePatient();
  const input = { disclosedOn: "2026-01-05", recipient: "Public health department", purpose: "Required report", description: "Lab result" };
  const [row] = await records.addDisclosure(patient.id, input, admin);
  await assert.rejects(records.addDisclosure(patient.id, { ...input, disclosedOn: "2999-01-01" }, admin), /future/);
  const [voided] = await records.voidDisclosure(row.id, "Wrong patient", admin);
  assert.equal(voided.voidReason, "Wrong patient");
  await assert.rejects(records.voidDisclosure(row.id, "again", admin), /already voided/);
});

test("ratings can be answered once and handled; patients check in on shared, active plans only", async () => {
  const care = new CareService(prisma, notifications);
  const login = await makeUser("PATIENT");
  const me = actor(login);
  const patient = await makePatient({ userId: login.id });
  const review = await prisma.review.create({ data: { organizationId: org.id, appointmentId: randomUUID(), patientId: patient.id, providerId: "none", rating: 1, status: "COMPLETED", completedAt: new Date() } });
  assert.equal((await care.reviewSummary(admin)).needsAttention, 1);
  const summary = await care.respondToReview(review.id, { reply: "Sorry, we'll call you." }, admin);
  assert.equal(summary.needsAttention, 0);
  await assert.rejects(care.respondToReview(review.id, { reply: "again" }, admin), /already sent/);
  assert.equal((await care.respondToReview(review.id, { handled: false }, admin)).needsAttention, 1);
  const [mine] = await care.myReviews(me);
  assert.equal(mine.staffReply, "Sorry, we'll call you.");
  assert.equal("handledAt" in mine, false);

  const plan = (data) => prisma.treatmentPlan.create({ data: { organizationId: org.id, patientId: patient.id, title: "Plan", goals: [], startDate: new Date(), createdById: doctor.id, ...data } });
  const shared = await plan({});
  const hidden = await plan({ sharedWithPatient: false });
  const ended = await plan({ status: "COMPLETED" });
  const plans = await care.checkIn(shared.id, { progress: 6, note: "Better" }, me);
  assert.equal(plans.find((row) => row.id === shared.id).checkIns[0].progress, 6);
  await assert.rejects(care.checkIn(hidden.id, { progress: 1 }, me), /not found/);
  await assert.rejects(care.checkIn(ended.id, { progress: 1 }, me), /ended/);
});
