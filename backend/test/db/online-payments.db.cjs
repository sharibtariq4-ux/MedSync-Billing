/**
 * Online payments against the real database, with a stand-in for Stripe.
 * Creates its own organizations and deletes only those afterwards.
 * Run with: npm run test:db (the development database must be running).
 */
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const { OnlinePaymentService } = require("../../dist/revenue-cycle/payments-online/online-payment.service.js");
const { StripeRefusedError } = require("../../dist/revenue-cycle/payments-online/stripe.service.js");
const { PaymentService } = require("../../dist/revenue-cycle/billing/payment.service.js");
const { claimFinancials } = require("../../dist/revenue-cycle/billing/claim-scrubber.js");

if (process.env.NODE_ENV === "production") throw new Error("Never run these tests against production.");

const prisma = new PrismaClient();
const tag = `test-${randomUUID().slice(0, 8)}`;
const orgs = [];
let org, other, patient, provider, payer, user, billing;
let sessions, refunds, service, account;
let number = 0;

async function makeOrg(name) {
  const row = await prisma.organization.create({ data: { name, slug: `${tag}-${name}` } });
  orgs.push(row.id);
  return row;
}

before(async () => {
  org = await makeOrg("a");
  other = await makeOrg("b");
  provider = await prisma.provider.create({ data: { organizationId: org.id, fullName: "Test Doctor", specialty: "Family Medicine" } });
  payer = await prisma.payer.create({ data: { organizationId: org.id, name: "Test Payer" } });
});

beforeEach(async () => {
  const login = await prisma.user.create({ data: { organizationId: org.id, email: `${randomUUID()}@example.test`, passwordHash: "x", role: "PATIENT" } });
  patient = await prisma.patient.create({ data: { organizationId: org.id, userId: login.id, firstName: "Pat", lastName: "Test" } });
  user = { id: login.id, organizationId: org.id, role: "PATIENT", permissions: ["self.portal"] };
  billing = { id: login.id, organizationId: org.id, role: "BILLING_SPECIALIST", permissions: ["payments.read", "payments.post", "refunds.issue"] };
  sessions = new Map();
  refunds = new Map();
  account = { account: org.id, keys: { secretKey: "sk_test_x", webhookSecret: "whsec_x" } };
  const stripe = {
    createCheckout: async (_keys, input) => {
      const id = `cs_${randomUUID()}`;
      sessions.set(id, { id, url: `https://pay.example.test/${id}`, status: "open", input });
      return { id, url: `https://pay.example.test/${id}` };
    },
    getCheckout: async (_keys, id) => sessions.get(id),
    expireCheckout: async (_keys, id) => {
      const session = sessions.get(id);
      if (session.status !== "open") throw new StripeRefusedError("no");
      session.status = "expired";
      return session;
    },
    refund: async (_keys, paymentIntent, amount, key) => {
      if (!refunds.has(key)) refunds.set(key, { id: `re_${randomUUID()}`, amount, status: "succeeded", payment_intent: paymentIntent });
      return refunds.get(key);
    },
  };
  const notifications = { notifyRoles: async () => undefined, notifyUser: async () => undefined };
  service = new OnlinePaymentService(prisma, stripe, { get: () => undefined }, notifications, { stripe: async () => account });
});

after(async () => {
  const where = { organizationId: { in: orgs } };
  const online = await prisma.onlinePayment.findMany({ where, select: { id: true, account: true } });
  await prisma.onlineReturn.deleteMany({ where: { OR: [{ account: { in: orgs } }, { onlinePaymentId: { in: online.map((row) => row.id) } }] } });
  for (const model of ["onlinePayment", "refund", "paymentAllocation", "payment", "saleTender", "sale", "claim", "payer", "provider", "notification", "auditEvent", "patient", "user"]) {
    await prisma[model].deleteMany({ where });
  }
  await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
  await prisma.$disconnect();
});

/** A billed visit where the patient owes `owed` after insurance. */
async function visit(owed, day) {
  number += 1;
  const claim = await prisma.claim.create({
    data: {
      organizationId: org.id, patientId: patient.id, providerId: provider.id, payerId: payer.id, claimNumber: `${tag}-${number}`,
      payerName: "Test Payer", serviceDate: new Date(`2026-01-${day}T12:00:00Z`), status: "PAID", billedAmount: owed,
    },
  });
  await prisma.payment.create({
    data: {
      organizationId: org.id, reference: `${tag}-era-${number}`, source: "PAYER", payerId: payer.id, payerName: "Test Payer",
      paymentDate: new Date(), method: "EFT", amount: 0, status: "POSTED",
      allocations: { create: [{ claimId: claim.id, amount: 0, patientResponsibility: owed }] },
    },
  });
  return claim.id;
}

async function balance(claimId) {
  const claim = await prisma.claim.findUnique({ where: { id: claimId }, include: { allocations: { include: { payment: true } }, refunds: true } });
  return Number(claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary).patientBalance);
}

const idOf = (url) => url.split("/").pop();
function paidEvent(url, paymentIntent = `pi_${randomUUID()}`) {
  const session = sessions.get(idOf(url));
  session.status = "complete";
  return {
    id: `evt_${randomUUID()}`, type: "checkout.session.completed",
    data: { object: { id: session.id, object: "checkout.session", payment_status: "paid", amount_total: session.input.amountCents, currency: session.input.currency.toLowerCase(), payment_intent: paymentIntent, metadata: session.input.metadata } },
  };
}
const event = (type, object) => ({ id: `evt_${randomUUID()}`, type, data: { object: { object: "x", ...object } } });
const send = (value, from = org.id) => service.handleEvent(value, from);

test("pays the oldest visit first, and the same event sent many times at once is saved once", async () => {
  const first = await visit(30, "01");
  const second = await visit(50, "02");
  const { url } = await service.startCheckout(user, 60);
  const paid = paidEvent(url);
  const results = await Promise.all(Array.from({ length: 4 }, () => send(paid)));
  assert.equal(results.filter((result) => result.recorded).length, 1);
  assert.equal(await balance(first), 0);
  assert.equal(await balance(second), 20);
  assert.equal(await prisma.payment.count({ where: { organizationId: org.id, patientId: patient.id } }), 1);
});

test("a partial refund puts the amount back on the patient's balance once, and a failed refund takes it off again", async () => {
  const claim = await visit(80, "03");
  const paid = paidEvent((await service.startCheckout(user)).url);
  await send(paid);
  assert.equal(await balance(claim), 0);
  const refund = { id: `re_${randomUUID()}`, amount: 2500, status: "succeeded", payment_intent: paid.data.object.payment_intent };
  await send(event("refund.created", refund));
  await send(event("refund.updated", refund));
  assert.equal(await balance(claim), 25);
  await send(event("refund.failed", { ...refund, status: "failed" }));
  await send(event("refund.failed", { ...refund, status: "failed" }));
  await send(event("refund.created", refund));
  assert.equal(await balance(claim), 0);
});

test("money that wasn't applied goes back first, then credits, then other visits", async () => {
  const older = await visit(40, "04");
  const newer = await visit(60, "05");
  const paid = paidEvent((await service.startCheckout(user)).url);
  paid.data.object.amount_total = 11000; // $10 more than is owed
  const { paymentId } = await send(paid);
  const pi = paid.data.object.payment_intent;
  await send(event("refund.created", { id: `re_${randomUUID()}`, amount: 1000, status: "succeeded", payment_intent: pi }));
  assert.equal(Number((await prisma.payment.findUnique({ where: { id: paymentId } })).refundedUnapplied), 10);
  assert.deepEqual([await balance(older), await balance(newer)], [0, 0]);

  // The insurer later lowers the patient's share of the older visit by $15: a $15 credit.
  await prisma.paymentAllocation.updateMany({ where: { claimId: older, patientResponsibility: { gt: 0 } }, data: { patientResponsibility: 25 } });
  assert.equal(await balance(older), -15);
  await send(event("refund.created", { id: `re_${randomUUID()}`, amount: 2000, status: "succeeded", payment_intent: pi }));
  assert.deepEqual([await balance(older), await balance(newer)], [0, 5]);

  // The rest, more than once over, never returns more than was paid for each visit.
  await send(event("refund.created", { id: `re_${randomUUID()}`, amount: 8000, status: "succeeded", payment_intent: pi }));
  assert.deepEqual([await balance(older), await balance(newer)], [25, 60]);
});

test("refunds and failed refunds that arrive before the payment still end up right", async () => {
  const claim = await visit(70, "06");
  const paid = paidEvent((await service.startCheckout(user)).url);
  const pi = paid.data.object.payment_intent;
  const failed = { id: `re_${randomUUID()}`, amount: 900, payment_intent: pi };
  await send(event("refund.failed", { ...failed, status: "failed" }));
  await send(event("refund.created", { ...failed, status: "pending" }));
  await send(event("refund.created", { id: `re_${randomUUID()}`, amount: 2000, status: "succeeded", payment_intent: pi }));
  await send(paid);
  assert.equal(await balance(claim), 20);
});

test("a chargeback takes the money off, winning it puts it back, and late updates don't change the result", async () => {
  const claim = await visit(45, "07");
  const paid = paidEvent((await service.startCheckout(user)).url);
  const { paymentId } = await send(paid);
  const dispute = { id: `dp_${randomUUID()}`, amount: 4500, payment_intent: paid.data.object.payment_intent };
  await send(event("charge.dispute.created", { ...dispute, status: "needs_response" }));
  assert.equal(await balance(claim), 0, "opening a dispute doesn't move money by itself");
  await send(event("charge.dispute.funds_withdrawn", { ...dispute, status: "needs_response" }));
  assert.equal(await balance(claim), 45);
  const [view] = await service.details(billing, { paymentId });
  assert.equal(view.canRefund, false);
  await send(event("charge.dispute.closed", { ...dispute, status: "won" }));
  await send(event("charge.dispute.funds_reinstated", { ...dispute, status: "won" }));
  await send(event("charge.dispute.updated", { ...dispute, status: "under_review" }));
  assert.equal(await balance(claim), 0);
  assert.equal((await service.details(billing, { paymentId }))[0].disputeStatus, "won");
});

test("staff refund once even when they click twice, and the webhook doesn't repeat it", async () => {
  const claim = await visit(90, "08");
  const paid = paidEvent((await service.startCheckout(user)).url);
  const { paymentId } = await send(paid);
  const [card] = await service.details(billing, { paymentId });
  await Promise.all([service.refund(card.id, 30, billing), service.refund(card.id, 30, billing)]);
  assert.equal(refunds.size, 1);
  const [refund] = refunds.values();
  await send(event("refund.created", refund));
  assert.equal(await balance(claim), 30);
  await assert.rejects(service.refund(card.id, 61, billing), /At most \$60\.00/);
  await assert.rejects(service.refund(card.id, 5, { ...billing, permissions: ["payments.read"] }), /Only billing staff/);
  // Reversing it as well would count the $30 twice.
  const payments = new PaymentService(prisma, { applyPaymentStatus: async () => undefined });
  await assert.rejects(payments.reverse(paymentId, "test", billing), /already returned to the card/);
});

test("only one payment page is open per balance", async () => {
  await visit(100, "09");
  const first = await service.startCheckout(user);
  assert.equal((await service.startCheckout(user)).url, first.url, "a double click opens the same page");
  const second = await service.startCheckout(user, 40);
  assert.notEqual(second.url, first.url);
  assert.equal(sessions.get(idOf(first.url)).status, "expired");
  // Paid, but the webhook hasn't arrived yet: paying again is refused.
  sessions.get(idOf(second.url)).status = "complete";
  await assert.rejects(service.startCheckout(user), /still being recorded/);
});

test("desk sales are paid, refunded and reopened; anything extra stays unapplied", async () => {
  const sale = await prisma.sale.create({ data: { organizationId: org.id, number: `${tag}-S1`, patientId: patient.id, customerName: "Pat Test", subtotal: 50, total: 50, createdById: user.id } });
  const paid = paidEvent((await service.startCheckout(user, undefined, sale.id)).url);
  // Someone takes $20 at the desk before the online payment arrives.
  await prisma.sale.update({ where: { id: sale.id }, data: { paidAmount: 20 } });
  const { paymentId } = await send(paid);
  const current = () => prisma.sale.findUnique({ where: { id: sale.id } });
  assert.equal((await current()).status, "PAID");
  assert.equal(Number((await prisma.payment.findUnique({ where: { id: paymentId } })).amount), 20);
  const refund = { id: `re_${randomUUID()}`, amount: 3500, status: "succeeded", payment_intent: paid.data.object.payment_intent };
  await send(event("refund.created", refund));
  assert.deepEqual([(await current()).status, Number((await current()).paidAmount)], ["OPEN", 35]);
  await send(event("refund.failed", { ...refund, status: "failed" }));
  assert.deepEqual([(await current()).status, Number((await current()).paidAmount)], ["PAID", 50]);
});

test("a practice's Stripe account can't record or change another practice's payments", async () => {
  const claim = await visit(20, "10");
  const paid = paidEvent((await service.startCheckout(user)).url);
  assert.match((await send(paid, other.id)).reason, /another practice/);
  assert.equal(await balance(claim), 20);
  await send(paid);
  assert.equal(await balance(claim), 0);
  await send(event("refund.created", { id: `re_${randomUUID()}`, amount: 2000, status: "succeeded", payment_intent: paid.data.object.payment_intent }), other.id);
  assert.equal(await balance(claim), 0);
});

test("a paid page whose patient can't be found is an error, so Stripe keeps trying", async () => {
  await visit(20, "11");
  const paid = paidEvent((await service.startCheckout(user)).url);
  paid.data.object.metadata.patientId = "missing";
  service.logger.error = () => undefined;
  await assert.rejects(send(paid), /wasn't found/);
});
