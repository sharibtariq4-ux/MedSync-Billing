/**
 * Saved cards and autopay against the real database, with a stand-in for Stripe.
 * Creates its own organization and deletes only that afterwards.
 */
const { test, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const { OnlinePaymentService } = require("../../dist/revenue-cycle/payments-online/online-payment.service.js");
const { SavedCardService } = require("../../dist/revenue-cycle/payments-online/saved-card.service.js");
const { StripeRefusedError } = require("../../dist/revenue-cycle/payments-online/stripe.service.js");
const { AutopayService } = require("../../dist/revenue-cycle/billing/autopay.service.js");
const { PatientAccountService } = require("../../dist/revenue-cycle/billing/patient-account.service.js");
const { claimFinancials } = require("../../dist/revenue-cycle/billing/claim-scrubber.js");

if (process.env.NODE_ENV === "production") throw new Error("Never run these tests against production.");

const prisma = new PrismaClient();
const DAY = 86_400_000;
const tag = `test-${randomUUID().slice(0, 8)}`;
let org, provider, payer, user, patient, account, mode, intents, sent, detached, cards, payments, autopay;
let number = 0;

before(async () => {
  org = await prisma.organization.create({ data: { name: tag, slug: tag } });
  provider = await prisma.provider.create({ data: { organizationId: org.id, fullName: "Test Doctor", specialty: "Family Medicine" } });
  payer = await prisma.payer.create({ data: { organizationId: org.id, name: "Test Payer" } });
});

async function clear() {
  const where = { organizationId: org.id };
  for (const model of ["automationMarker", "automationSetting", "onlinePayment", "savedCard", "paymentPlan", "paymentAllocation", "payment", "saleTender", "sale", "patientPackage", "claim", "auditEvent", "patient", "user"]) {
    await prisma[model].deleteMany({ where });
  }
}

beforeEach(async () => {
  await clear();
  const login = await prisma.user.create({ data: { organizationId: org.id, email: `${randomUUID()}@example.test`, passwordHash: "x", role: "PATIENT" } });
  patient = await prisma.patient.create({ data: { organizationId: org.id, userId: login.id, firstName: "Pat", lastName: "Test" } });
  user = { id: login.id, organizationId: org.id, role: "PATIENT", permissions: ["self.portal"] };
  account = { account: org.id, keys: { secretKey: "sk_test_x", webhookSecret: "whsec_x" } };
  mode = "ok";
  intents = new Map();
  sent = [];
  detached = [];
  const stripe = {
    createCustomer: async () => ({ id: `cus_${randomUUID()}` }),
    createCardSetup: async (_keys, input) => ({ url: `https://pay.example.test/${input.metadata.savedCardId}` }),
    getSetupIntent: async (_keys, id) => {
      const card = await prisma.savedCard.findUnique({ where: { id: id.slice(5) } });
      return { status: "succeeded", customer: card.customerId, payment_method: { id: `pm_${id}`, card: { brand: "visa", last4: "4242", exp_month: 12, exp_year: 2030 } } };
    },
    detachCard: async (_keys, id) => detached.push(id),
    chargeSavedCard: async (_keys, input) => {
      const intent = { id: `pi_${randomUUID()}`, status: "succeeded", amount_received: input.amountCents, currency: input.currency.toLowerCase(), metadata: input.metadata, key: input.idempotencyKey };
      if (mode === "declined") throw new StripeRefusedError("no", "The card was declined");
      if (mode === "lost-before") throw new Error("timeout");
      if (mode === "approval") intent.status = "requires_action";
      intents.set(intent.id, intent);
      if (mode === "lost-after") throw new Error("timeout");
      return intent;
    },
    findCharge: async (_keys, _customer, id) => [...intents.values()].find((intent) => intent.metadata.onlinePaymentId === id) ?? null,
    cancelCharge: async (_keys, id) => Object.assign(intents.get(id), { status: "canceled" }),
    createCheckout: async () => ({ id: `cs_${randomUUID()}`, url: "https://pay.example.test/checkout" }),
    getCheckout: async () => ({ status: "open" }),
  };
  const notifications = { notifyUser: async (_org, _user, input) => sent.push(input), notifyRoles: async (_org, _roles, input) => sent.push({ ...input, staff: true }) };
  const credentials = { stripe: async () => account };
  const config = { get: () => undefined };
  payments = new OnlinePaymentService(prisma, stripe, config, notifications, credentials);
  cards = new SavedCardService(prisma, stripe, credentials, payments, notifications, config);
  autopay = new AutopayService(prisma, new PatientAccountService(prisma), cards, payments, notifications);
  for (const service of [payments, cards, autopay]) Object.assign(service.logger, { error: () => undefined, warn: () => undefined });
});

after(async () => {
  await clear();
  await prisma.provider.deleteMany({ where: { organizationId: org.id } });
  await prisma.payer.deleteMany({ where: { organizationId: org.id } });
  await prisma.organization.delete({ where: { id: org.id } });
  await prisma.$disconnect();
});

async function saveCard() {
  const { url } = await cards.startSaving(user);
  const id = url.split("/").pop();
  const result = await cards.completeSaving({ setup_intent: `seti_${id}`, metadata: { savedCardId: id } }, org.id);
  assert.equal(result.recorded, true);
  return id;
}

/** A patient who owes `owed`, on a weekly plan whose first payment was due `startedDaysAgo` days ago. */
async function plan({ owed = 100, installment = 25, startedDaysAgo = 1, consentDaysAgo = 2, card } = {}) {
  number += 1;
  const claim = await prisma.claim.create({ data: { organizationId: org.id, patientId: patient.id, providerId: provider.id, payerId: payer.id, claimNumber: `${tag}-${number}`, payerName: "Test Payer", serviceDate: new Date("2026-01-01"), status: "PAID", billedAmount: owed } });
  await prisma.payment.create({ data: { organizationId: org.id, reference: `${tag}-era-${number}`, source: "PAYER", payerId: payer.id, payerName: "Test Payer", paymentDate: new Date(), method: "EFT", amount: 0, status: "POSTED", allocations: { create: [{ claimId: claim.id, amount: 0, patientResponsibility: owed }] } } });
  const row = await prisma.paymentPlan.create({ data: { organizationId: org.id, patientId: patient.id, totalAmount: owed, installmentAmount: installment, frequency: "WEEKLY", startDate: new Date(Date.now() - startedDaysAgo * DAY), createdById: user.id } });
  if (card) await prisma.paymentPlan.update({ where: { id: row.id }, data: { autopayCardId: card, autopayConsentAt: new Date(Date.now() - consentDaysAgo * DAY) } });
  return { claim: claim.id, plan: row.id };
}

async function owes(claimId) {
  const claim = await prisma.claim.findUnique({ where: { id: claimId }, include: { allocations: { include: { payment: true } }, refunds: true } });
  return Number(claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary).patientBalance);
}
const records = () => prisma.onlinePayment.findMany({ where: { organizationId: org.id, source: "AUTOPAY" }, orderBy: { createdAt: "asc" } });
const age = (id, days) => prisma.onlinePayment.update({ where: { id }, data: { createdAt: new Date(Date.now() - days * DAY) } });

test("one instalment is charged once, even with repeated and simultaneous runs, and the webhook doesn't repeat it", async () => {
  const card = await saveCard();
  const { claim } = await plan({ card });
  await Promise.all([autopay.run(org.id), autopay.run(org.id), autopay.run(org.id)]);
  await autopay.run(org.id);
  assert.equal(intents.size, 1);
  assert.equal(await owes(claim), 75);
  const [intent] = intents.values();
  const webhook = { id: "evt", type: "payment_intent.succeeded", data: { object: { ...intent, object: "payment_intent" } } };
  assert.equal((await payments.handleEvent(webhook, org.id)).recorded, false);
  assert.equal(await owes(claim), 75);
  assert.match((await prisma.payment.findFirst({ where: { organizationId: org.id, source: "PATIENT" } })).notes, /automatically/);
});

test("nothing is charged without the patient's permission, or for what was due before it", async () => {
  const card = await saveCard();
  const { plan: id } = await plan();
  await autopay.run(org.id);
  await autopay.setAutopay(user, { target: "PLAN", id, enabled: true });
  await autopay.run(org.id);
  assert.equal(intents.size, 0, "the first instalment was due before permission");
  // The next instalment, a week after the first.
  await autopay.run(org.id, new Date(Date.now() + 7 * DAY));
  assert.equal(intents.size, 1);
  assert.equal([...intents.values()][0].amount_received, 2500, "one instalment, not everything that's behind");
  assert.equal((await prisma.paymentPlan.findUnique({ where: { id } })).autopayCardId, card);
  assert.equal(await prisma.auditEvent.count({ where: { organizationId: org.id, action: "AUTOPAY_AUTHORIZED" } }), 1);
});

test("a charge is never more than what's still owed", async () => {
  const card = await saveCard();
  const { claim } = await plan({ card });
  await prisma.payment.create({ data: { organizationId: org.id, reference: `${tag}-old-${number}`, source: "PATIENT", patientId: patient.id, payerName: "Pat", paymentDate: new Date("2026-01-02"), method: "CASH", amount: 90, status: "POSTED", allocations: { create: [{ claimId: claim, amount: 90 }] } } });
  await autopay.run(org.id);
  assert.equal([...intents.values()][0].amount_received, 1000);
  assert.equal(await owes(claim), 0);
});

test("when Stripe took the payment but its answer was lost, it's found and saved, not charged again", async () => {
  const card = await saveCard();
  const { claim } = await plan({ card });
  mode = "lost-after";
  await autopay.run(org.id);
  assert.equal((await records())[0].status, "OPEN");
  await assert.rejects(payments.startCheckout(user), /automatic payment is still being processed/);
  mode = "ok";
  await autopay.run(org.id);
  assert.equal(intents.size, 1);
  assert.equal((await records())[0].status, "PAID");
  assert.equal(await owes(claim), 75);
});

test("when Stripe never got the request, MedSync waits an hour before calling it failed, then three days to retry", async () => {
  const card = await saveCard();
  await plan({ card });
  mode = "lost-before";
  await autopay.run(org.id);
  mode = "ok";
  await autopay.run(org.id);
  assert.equal((await records())[0].status, "OPEN", "too soon to be sure");
  await age((await records())[0].id, 0.1);
  await autopay.run(org.id);
  assert.deepEqual((await records()).map((row) => row.status), ["FAILED"]);
  assert.equal(intents.size, 0);
  await age((await records())[0].id, 4);
  await autopay.run(org.id);
  assert.deepEqual((await records()).map((row) => row.status), ["FAILED", "PAID"]);
});

test("a declined card is tried three times, days apart, then staff are told", async () => {
  const card = await saveCard();
  const { claim } = await plan({ card });
  mode = "declined";
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    await autopay.run(org.id);
    await autopay.run(org.id);
    const rows = await records();
    assert.equal(rows.length, Math.min(attempt, 3));
    for (const [index, row] of rows.entries()) await age(row.id, 4 + rows.length - index);
  }
  assert.equal(sent.filter((row) => row.type === "AUTOPAY_FAILED" && !row.staff).length, 3);
  assert.equal(sent.filter((row) => row.staff).length, 1);
  assert.equal(await owes(claim), 100);
});

test("a charge that needs the bank's approval is cancelled before it counts as failed", async () => {
  const card = await saveCard();
  await plan({ card });
  mode = "approval";
  await autopay.run(org.id);
  assert.equal([...intents.values()][0].status, "canceled");
  assert.match((await records())[0].failureReason, /approve/);
});

test("autopay waits while the patient has a payment page open", async () => {
  const card = await saveCard();
  await plan({ card });
  await payments.startCheckout(user);
  await autopay.run(org.id);
  assert.equal(intents.size, 0);
  await prisma.onlinePayment.updateMany({ where: { organizationId: org.id, source: "CHECKOUT" }, data: { status: "EXPIRED" } });
  await autopay.run(org.id);
  assert.equal(intents.size, 1);
});

test("a new card replaces the old one; removing it turns autopay off; another Stripe account can't use it", async () => {
  const first = await saveCard();
  const { plan: id } = await plan({ card: first });
  const second = await saveCard();
  assert.equal((await prisma.paymentPlan.findUnique({ where: { id } })).autopayCardId, second);
  assert.equal(detached.length, 1);
  assert.equal((await autopay.mine(user)).plans[0].autopay, true);

  account = { ...account, account: "another" };
  await autopay.run(org.id);
  assert.equal(intents.size, 0);
  assert.equal((await autopay.mine(user)).card, null);
  account = { ...account, account: org.id };
  assert.equal((await cards.completeSaving({ setup_intent: `seti_${second}`, metadata: { savedCardId: second } }, "another")).recorded, false);

  await cards.remove(user);
  await autopay.run(org.id);
  assert.equal(intents.size, 0);
  const row = await prisma.paymentPlan.findUnique({ where: { id } });
  assert.deepEqual([row.autopayCardId, row.autopayConsentAt], [null, null]);
  await assert.rejects(autopay.setAutopay(user, { target: "PLAN", id, enabled: true }), /Save a card first/);
});

test("patients can't change anyone else's autopay, and staff can't turn it on", async () => {
  await saveCard();
  const other = await prisma.patient.create({ data: { organizationId: org.id, firstName: "Other", lastName: "Person" } });
  const theirs = await prisma.paymentPlan.create({ data: { organizationId: org.id, patientId: other.id, totalAmount: 50, installmentAmount: 25, frequency: "MONTHLY", startDate: new Date(), createdById: user.id } });
  await assert.rejects(autopay.setAutopay(user, { target: "PLAN", id: theirs.id, enabled: true }), /isn't active/);
  await assert.rejects(autopay.setAutopay({ ...user, role: "BILLING_SPECIALIST" }, { target: "PLAN", id: theirs.id, enabled: true }), /Only patients/);
});

test("membership dues are paid once, only if raised after permission, and a refund doesn't charge them again", async () => {
  const card = await saveCard();
  const membership = await prisma.patientPackage.create({ data: { organizationId: org.id, patientId: patient.id, offerId: "o", kind: "MEMBERSHIP", name: "Gold", price: 40, startsAt: new Date(), createdById: user.id, autopayCardId: card, autopayConsentAt: new Date(Date.now() - DAY) } });
  const dues = (days) => prisma.sale.create({ data: { organizationId: org.id, number: `${tag}-D${(number += 1)}`, patientId: patient.id, customerName: "Pat", kind: "DUES", patientPackageId: membership.id, subtotal: 40, total: 40, soldAt: new Date(Date.now() - days * DAY), createdById: "system" } });
  const older = await dues(5);
  const current = await dues(0);
  await autopay.run(org.id);
  await autopay.run(org.id);
  assert.equal(intents.size, 1);
  assert.equal((await prisma.sale.findUnique({ where: { id: older.id } })).status, "OPEN");
  assert.equal((await prisma.sale.findUnique({ where: { id: current.id } })).status, "PAID");
  await prisma.sale.update({ where: { id: current.id }, data: { status: "OPEN", paidAmount: 0 } });
  await autopay.run(org.id);
  assert.equal(intents.size, 1);
});

test("patients get one reminder before a plan payment, and none are charged early, in collections or on a cancelled plan", async () => {
  const card = await saveCard();
  const { plan: id } = await plan({ card, startedDaysAgo: -2 });
  await autopay.run(org.id);
  await autopay.run(org.id);
  const reminders = sent.filter((row) => row.type === "AUTOPAY_UPCOMING");
  assert.equal(reminders.length, 1);
  assert.match(reminders[0].title, /\$25\.00/);
  assert.equal(intents.size, 0);
  const later = new Date(Date.now() + 3 * DAY);
  await prisma.patient.update({ where: { id: patient.id }, data: { collectionsStatus: "IN_COLLECTIONS" } });
  await autopay.run(org.id, later);
  await prisma.patient.update({ where: { id: patient.id }, data: { collectionsStatus: null } });
  await prisma.paymentPlan.update({ where: { id }, data: { status: "CANCELLED" } });
  await autopay.run(org.id, later);
  assert.equal(intents.size, 0);
});
