/**
 * Rupees and dollars against the real database. Creates its own organizations
 * and deletes only those afterwards. The exchange rate service is a local stand-in.
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const { limitIn, moneyText } = require("../../dist/platform/common/currency.js");
const { packageLimitMessage } = require("../../dist/platform/common/package-limit.filter.js");
const { ExchangeRateService } = require("../../dist/access/organization/exchange-rate.service.js");
const { OnlinePaymentService } = require("../../dist/revenue-cycle/payments-online/online-payment.service.js");
const { EdiService } = require("../../dist/revenue-cycle/billing/edi.service.js");

if (process.env.NODE_ENV === "production") throw new Error("Never run these tests against production.");

const prisma = new PrismaClient();
const tag = `cur-${randomUUID().slice(0, 8)}`;
let rupees, dollars, server, answer, rates;

const adminOf = (org) => ({ id: org.admin.id, organizationId: org.id, role: "ADMIN", permissions: [] });

async function makeOrg(currency) {
  const org = await prisma.organization.create({ data: { name: `${tag} ${currency}`, slug: `${tag}-${currency.toLowerCase()}`, currency } });
  org.admin = await prisma.user.create({ data: { organizationId: org.id, email: `${randomUUID()}@example.test`, passwordHash: "x", role: "ADMIN" } });
  return org;
}

before(async () => {
  rupees = await makeOrg("PKR");
  dollars = await makeOrg("USD");
  server = createServer((_request, response) => response.end(JSON.stringify(answer)));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  rates = new ExchangeRateService(prisma, { get: () => `http://127.0.0.1:${server.address().port}` });
  rates.logger.warn = () => undefined;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  const where = { organizationId: { in: [rupees.id, dollars.id] } };
  for (const model of ["onlinePayment", "patientStatement", "payment", "saleTender", "sale", "product", "auditEvent", "patient", "user"]) await prisma[model].deleteMany({ where });
  await prisma.organization.deleteMany({ where: { id: { in: [rupees.id, dollars.id] } } });
  await prisma.$disconnect();
});

test("amounts are written exactly, and limits fit the currency", () => {
  assert.equal(moneyText("1234567.5", "PKR"), "PKR 1,234,567.50");
  assert.equal(moneyText("-9", "USD"), "-$9.00");
  // Too big for a JavaScript number to hold exactly.
  assert.equal(moneyText("90071992547409.93", "USD"), "$90,071,992,547,409.93");
  assert.equal(limitIn("USD", 100), 100);
  assert.equal(limitIn("PKR", 100), 30_000);
});

test("the exchange rate can be typed or downloaded, and bad answers change nothing", async () => {
  const user = adminOf(rupees);
  await rates.set(280.5, user);
  assert.equal((await prisma.organization.findUnique({ where: { id: rupees.id } })).pkrRateSource, "MANUAL");
  for (const bad of [0, 9, 10_001, Number.NaN]) await assert.rejects(rates.set(bad, user), /from 10 to 10,000/);

  for (answer of [{ result: "error" }, { result: "success", rates: {} }, { result: "success", rates: { PKR: 1 }, time_last_update_unix: 1 }]) {
    await assert.rejects(rates.refresh(user), /couldn't be reached/);
  }
  assert.equal((await prisma.organization.findUnique({ where: { id: rupees.id } })).pkrPerUsd.toString(), "280.5");

  answer = { result: "success", time_last_update_unix: 1_764_547_200, rates: { PKR: 276.76 } };
  const saved = await rates.refresh(user);
  assert.equal(saved.pkrPerUsd, "276.76");
  assert.equal(saved.pkrRateAt.toISOString(), new Date(1_764_547_200_000).toISOString());
  assert.equal((await prisma.organization.findUnique({ where: { id: dollars.id } })).pkrPerUsd, null, "only this organization changes");
  assert.ok((await prisma.auditEvent.count({ where: { organizationId: rupees.id, action: "EXCHANGE_RATE_CHANGED" } })) >= 2);
});

test("rates update by themselves, but never replace a typed rate or one that's turned off", async () => {
  // Every other organization looks up to date, so only these two can change.
  const only = (query) => ({ ...query, where: { AND: [query.where, { id: { in: [rupees.id, dollars.id] } }] } });
  const service = new ExchangeRateService(
    { organization: { count: (query) => prisma.organization.count(only(query)), updateMany: (query) => prisma.organization.updateMany(only(query)) } },
    { get: () => `http://127.0.0.1:${server.address().port}` },
  );
  service.logger.warn = () => undefined;
  const rateOf = async (id) => prisma.organization.findUnique({ where: { id }, select: { pkrPerUsd: true, pkrRateSource: true } });
  await rates.set(281, adminOf(rupees));

  answer = { result: "error" };
  assert.equal(await service.updateAutomatic(), 0);
  assert.equal((await rateOf(dollars.id)).pkrPerUsd, null, "a failed download changes nothing");
  answer = { result: "success", time_last_update_unix: Math.floor(Date.now() / 1000), rates: { PKR: 277 } };
  assert.equal(await service.updateAutomatic(), 1);
  assert.equal((await rateOf(dollars.id)).pkrPerUsd.toString(), "277");
  assert.equal((await rateOf(rupees.id)).pkrPerUsd.toString(), "281");
  assert.equal(await service.updateAutomatic(), 0, "not again while the rate is new");

  await rates.set(null, adminOf(dollars));
  assert.equal(await service.updateAutomatic(), 0);
  assert.deepEqual(await rateOf(dollars.id), { pkrPerUsd: null, pkrRateSource: "OFF" });
});

test("the database accepts only PKR and USD, and locks the currency once money is saved", async () => {
  await assert.rejects(prisma.organization.update({ where: { id: dollars.id }, data: { currency: "EUR" } }));
  await prisma.organization.update({ where: { id: dollars.id }, data: { currency: "PKR" } });
  await prisma.organization.update({ where: { id: dollars.id }, data: { currency: "USD" } });
  const product = await prisma.product.create({ data: { organizationId: dollars.id, name: "Brace", price: 10 } });
  await assert.rejects(
    prisma.organization.update({ where: { id: dollars.id }, data: { currency: "PKR" } }),
    (error) => /currency/i.test(packageLimitMessage(error) ?? ""),
  );
  await prisma.product.delete({ where: { id: product.id } });
});

test("a statement keeps the currency and rate from the day it was issued", async () => {
  const patient = await prisma.patient.create({ data: { organizationId: rupees.id, firstName: "Ali", lastName: tag } });
  await rates.set(276.76, adminOf(rupees));
  const statement = await prisma.patientStatement.create({
    data: { organizationId: rupees.id, patientId: patient.id, statementNumber: `${tag}-1`, statementDate: new Date(), dueDate: new Date(), amountDue: 2500, items: [], createdById: rupees.admin.id },
  });
  await rates.set(300, adminOf(rupees));
  const kept = await prisma.patientStatement.findUnique({ where: { id: statement.id } });
  assert.equal(kept.currency, "PKR");
  assert.equal(kept.pkrPerUsd.toString(), "276.76");
});

test("a card payment is charged in the hospital's currency, and any other currency is never recorded", async () => {
  const login = await prisma.user.create({ data: { organizationId: rupees.id, email: `${randomUUID()}@example.test`, passwordHash: "x", role: "PATIENT" } });
  const patient = await prisma.patient.create({ data: { organizationId: rupees.id, userId: login.id, firstName: "Sana", lastName: tag } });
  const sale = await prisma.sale.create({
    data: { organizationId: rupees.id, patientId: patient.id, number: `${tag}-s1`, customerName: "Sana", subtotal: 2500, total: 2500, createdById: rupees.admin.id },
  });
  let checkout;
  const stripe = {
    createCheckout: async (_keys, input) => ((checkout = input), { id: `cs_${tag}`, url: "https://pay.example.test/x" }),
    getCheckout: async () => ({ status: "open" }),
  };
  const notifications = { notifyRoles: async () => undefined, notifyUser: async () => undefined };
  const service = new OnlinePaymentService(prisma, stripe, { get: () => undefined }, notifications, {
    stripe: async () => ({ account: rupees.id, keys: { secretKey: "sk_test_x", webhookSecret: "whsec_x" } }),
  });
  service.logger.error = () => undefined;
  const user = { id: login.id, organizationId: rupees.id, role: "PATIENT", permissions: ["self.portal"] };

  await assert.rejects(service.startCheckout(user, 299, sale.id), /PKR 300\.00/);
  await service.startCheckout(user, 2500, sale.id);
  assert.equal(checkout.currency, "PKR");
  assert.equal(checkout.amountCents, 250_000);

  const paid = (currency) => ({
    id: `evt_${randomUUID()}`, type: "checkout.session.completed",
    data: { object: { id: `cs_${tag}`, object: "checkout.session", payment_status: "paid", amount_total: 250_000, currency, payment_intent: `pi_${tag}`, metadata: checkout.metadata } },
  });
  const received = () => prisma.onlinePayment.findFirst({ where: { organizationId: rupees.id } });
  await assert.rejects(service.handleEvent(paid("usd"), rupees.id), /currency/);
  assert.equal((await received()).currency, "PKR");
  assert.notEqual((await received()).status, "PAID");
  assert.equal((await service.handleEvent(paid("pkr"), rupees.id)).recorded, true);
  assert.equal((await service.handleEvent(paid("pkr"), rupees.id)).recorded, false, "only once");
});

test("US claim forms and files are refused for a rupee hospital", async () => {
  const edi = new EdiService(prisma, {}, {});
  edi.settings = async () => ({ configured: true });
  await assert.rejects(edi.claimForm("any", adminOf(rupees)), /only for hospitals that use US dollars/);
  await assert.rejects(edi.createBatch(["any"], adminOf(rupees)), /only for hospitals that use US dollars/);
  // A dollar hospital gets past the check, then learns the claim doesn't exist.
  await assert.rejects(edi.claimForm("any", adminOf(dollars)), /not found|wasn't found/i);
});
