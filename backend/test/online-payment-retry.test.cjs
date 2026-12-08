const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Prisma } = require("@prisma/client");
const { OnlinePaymentService } = require("../dist/revenue-cycle/payments-online/online-payment.service.js");

const known = (code) => new Prisma.PrismaClientKnownRequestError(code, { code, clientVersion: "test" });
const service = new OnlinePaymentService({}, {}, {}, {}, {});
service.logger.error = () => undefined;

function failing(times, error) {
  let calls = 0;
  const work = async () => {
    calls += 1;
    if (calls <= times) throw error;
    return calls;
  };
  return { work, count: () => calls };
}

test("a database conflict is retried until it's saved", async () => {
  assert.equal(await service.withRetry(failing(3, known("P2034")).work), 4);
  assert.equal(await service.withRetry(failing(1, known("P2002")).work), 2);
  assert.equal(await service.withRetry(failing(2, known("P2028")).work), 3);
});

test("a conflict that never clears is an error (Stripe sends the event again), never 'already recorded'", async () => {
  const conflict = failing(100, known("P2034"));
  await assert.rejects(service.withRetry(conflict.work), (error) => error.code === "P2034");
  assert.equal(conflict.count(), 5);
});

test("any other error is passed on straight away", async () => {
  const other = failing(100, new Error("database is down"));
  await assert.rejects(service.withRetry(other.work), /database is down/);
  assert.equal(other.count(), 1);
});
