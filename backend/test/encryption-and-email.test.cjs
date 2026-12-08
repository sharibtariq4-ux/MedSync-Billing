const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHmac } = require("node:crypto");
const { dataKey, decryptBuffer, encryptBuffer, isEncrypted } = require("../dist/platform/common/encryption.js");
const { PrivateFileStore } = require("../dist/platform/common/file-storage.js");
const { PracticeCredentials } = require("../dist/platform/integrations/practice-credentials.service.js");
const { NotificationService } = require("../dist/platform/notifications/notification.service.js");
const { StripeService } = require("../dist/revenue-cycle/payments-online/stripe.service.js");

const key = dataKey("k".repeat(40));
const otherKey = dataKey("z".repeat(40));
const plain = Buffer.from("%PDF- patient file");

test("encrypted data opens only with the same key, and changes are detected", () => {
  const stored = encryptBuffer(plain, key);
  assert.ok(isEncrypted(stored) && !stored.includes(plain));
  assert.deepEqual(decryptBuffer(stored, key), plain);
  assert.throws(() => decryptBuffer(stored, otherKey));
  const changed = Buffer.from(stored);
  changed[changed.length - 1] ^= 1;
  assert.throws(() => decryptBuffer(changed, key));
  assert.equal(dataKey(""), null);
  assert.throws(() => dataKey("short"), /at least 32/);
});

test("files are encrypted on disk, older files still open, and a lost key gives a clear error", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "medsync-test-"));
  try {
    const older = await new PrivateFileStore(dir, "docs").save("org", plain, "pdf");
    const store = new PrivateFileStore(dir, "docs", key);
    const saved = await store.save("org", plain, "pdf");
    assert.ok(isEncrypted(fs.readFileSync(path.join(dir, saved))));
    assert.deepEqual(await store.read(saved), plain);
    assert.deepEqual(await store.read(older), plain);
    await assert.rejects(new PrivateFileStore(dir, "docs").read(saved), /DATA_ENCRYPTION_KEY/);
    await assert.rejects(new PrivateFileStore(dir, "docs", otherKey).read(saved), /can't be opened/);
    await assert.rejects(store.read("../outside.txt"), /Invalid file|missing/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** Keys service with stand-in settings, saved keys and organizations. */
function credentials({ env = {}, rows = {}, orgs = ["a"] }) {
  const prisma = {
    integrationConnection: { findUnique: async ({ where }) => rows[where.organizationId_type.organizationId] ?? null },
    organization: { count: async ({ where }) => (where.slug ? orgs.filter((id) => id === where.id && id === where.slug).length : orgs.filter((id) => id !== where.id.not).length) },
  };
  const service = new PracticeCredentials(prisma, { get: (name) => env[name] });
  service.logger.error = () => undefined;
  return service;
}
const server = { STRIPE_SECRET_KEY: "sk_test_server", STRIPE_WEBHOOK_SECRET: "whsec_server", DATA_ENCRYPTION_KEY: "k".repeat(40) };

test("a practice uses its own keys; the server's are used only when practices can't be mixed up", async () => {
  const saved = { encryptedConfig: encryptBuffer(Buffer.from(JSON.stringify({ secretKey: "sk_test_own", webhookSecret: "whsec_own" })), key).toString("base64") };
  const own = await credentials({ env: server, rows: { a: saved }, orgs: ["a", "b"] }).stripe("a");
  assert.deepEqual([own.account, own.keys.secretKey], ["a", "sk_test_own"]);

  assert.equal((await credentials({ env: server }).stripe("a")).account, "server");
  assert.equal(await credentials({ env: server, orgs: ["a", "b"] }).stripe("a"), null);
  const named = credentials({ env: { ...server, INTEGRATIONS_ORGANIZATION: "b" }, orgs: ["a", "b"] });
  assert.equal(await named.stripe("a"), null);
  assert.equal((await named.stripe("b")).account, "server");

  // Unreadable saved keys never fall back to another account.
  await assert.rejects(credentials({ env: { ...server, DATA_ENCRYPTION_KEY: "z".repeat(40) }, rows: { a: saved } }).stripe("a"), /can't be read/);
});

test("Stripe webhooks need a fresh signature made with that account's secret", () => {
  const stripe = new StripeService({ get: () => undefined });
  const body = Buffer.from('{"id":"evt_1"}');
  const now = 1_800_000_000_000;
  const header = (secret, time = now / 1000) => `t=${time},v1=${createHmac("sha256", secret).update(`${time}.${body}`).digest("hex")}`;
  assert.equal(stripe.verifyWebhook("one", body, header("one"), now), true);
  assert.equal(stripe.verifyWebhook("one", body, header("two"), now), false);
  assert.equal(stripe.verifyWebhook("one", body, header("one", now / 1000 - 301), now), false);
  assert.equal(stripe.verifyWebhook("one", Buffer.from("{}"), header("one"), now), false);
  assert.equal(stripe.verifyWebhook("", body, header(""), now), false);
});

test("notification emails follow each person's choice and contain no details", async () => {
  const mails = [];
  const created = [];
  const users = [
    { id: "1", email: "yes@example.test", preferences: { notifications: { billing: { inApp: true, email: true } } } },
    { id: "2", email: "no@example.test", preferences: { notifications: { billing: { inApp: true, email: false } } } },
    { id: "3", email: "email-only@example.test", preferences: { notifications: { billing: { inApp: false, email: true } } } },
  ];
  const prisma = { user: { findMany: async () => users }, notification: { createMany: async ({ data }) => created.push(...data.map((row) => row.userId)) } };
  const mail = { isConfigured: () => true, send: async (message) => mails.push(message) };
  const service = new NotificationService(prisma, mail, { get: (_name, fallback) => fallback });
  await service.notifyUser("org", "1", { type: "ONLINE_PAYMENT", title: "Payment from Jane Secret", body: "Diagnosis E11.9" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(mails.map((message) => message.to), ["yes@example.test", "email-only@example.test"]);
  assert.deepEqual(created, ["1", "2"]);
  assert.ok(!/Jane|Secret|E11|Payment from/.test(JSON.stringify(mails)));
  await service.notifyUser("org", "1", { type: "APPOINTMENT_REMINDER", title: "Reminder" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(mails.length, 2, "reminders send their own email");
});
