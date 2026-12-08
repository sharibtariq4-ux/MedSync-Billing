const { test } = require("node:test");
const assert = require("node:assert/strict");
const { defer, lastValueFrom, of } = require("rxjs");
const { MailService } = require("../dist/platform/mail/mail.service.js");
const { SmsService } = require("../dist/platform/sms/sms.service.js");
const { DemoWorkInterceptor, isDemoWork, runAsDemo, DEMO_NO_MESSAGES } = require("../dist/platform/common/demo-mode.js");

const MAILBOX = { GMAIL_CLIENT_ID: "client-id", GMAIL_CLIENT_SECRET: "client-secret", GMAIL_REFRESH_TOKEN: "refresh-token", GMAIL_SENDER: "clinic@example.test", SMTP_USE_FOR: "all" };
const message = { to: "someone@example.test", subject: "Hello", text: "Hello.", html: "<p>Hello.</p>" };

/** Fails the test if anything tries to reach the network. */
function noNetwork() {
  const realFetch = global.fetch;
  const calls = [];
  global.fetch = async (url) => {
    calls.push(String(url));
    throw new Error("No network calls are allowed here.");
  };
  return { calls, restore: () => (global.fetch = realFetch) };
}

test("Demo work never sends email: not configured, and send refuses before any request", async () => {
  const mail = new MailService({ get: (key, fallback) => MAILBOX[key] ?? fallback });
  const network = noNetwork();
  try {
    assert.equal(mail.isConfigured(), true);
    await runAsDemo(true, async () => {
      assert.equal(isDemoWork(), true);
      assert.equal(mail.isConfigured(), false);
      await assert.rejects(() => mail.send(message), (error) => error.getStatus() === 503 && error.message === DEMO_NO_MESSAGES);
    });
    assert.equal(isDemoWork(), false);
    assert.equal(mail.isConfigured(), true);
    assert.deepEqual(network.calls, []);
  } finally {
    network.restore();
  }
});

test("Demo work never sends texts, even with Twilio keys", async () => {
  const credentials = { twilio: async () => ({ keys: { accountSid: "AC1", authToken: "secret", fromNumber: "+15550001111" } }) };
  const sms = new SmsService({ get: (key, fallback) => fallback }, credentials);
  const network = noNetwork();
  try {
    assert.equal(await sms.isConfigured("org"), true);
    await runAsDemo(true, async () => {
      assert.equal(await sms.isConfigured("org"), false);
      await assert.rejects(() => sms.send("org", "+12175550100", "Hi"), (error) => error.getStatus() === 503 && error.message === DEMO_NO_MESSAGES);
    });
    assert.deepEqual(network.calls, []);
  } finally {
    network.restore();
  }
});

test("runAsDemo(false) leaves ordinary work alone", () => {
  assert.equal(runAsDemo(false, () => isDemoWork()), false);
});

test("The interceptor runs a demo account's request handler as demo work, and nobody else's", async () => {
  const interceptor = new DemoWorkInterceptor();
  const context = (user) => ({ switchToHttp: () => ({ getRequest: () => ({ user }) }) });
  // The handler runs when the stream is subscribed to, like a Nest route handler.
  const handler = { handle: () => defer(async () => isDemoWork()) };
  assert.equal(await lastValueFrom(interceptor.intercept(context({ isDemo: true }), handler)), true);
  assert.equal(await lastValueFrom(interceptor.intercept(context({}), handler)), false);
  assert.equal(await lastValueFrom(interceptor.intercept(context(undefined), { handle: () => of(isDemoWork()) })), false);
});
