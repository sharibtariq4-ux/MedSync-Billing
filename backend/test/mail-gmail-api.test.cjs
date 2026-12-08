const { test } = require("node:test");
const assert = require("node:assert/strict");
const { MailService } = require("../dist/platform/mail/mail.service.js");

const GMAIL = { GMAIL_CLIENT_ID: "client-id", GMAIL_CLIENT_SECRET: "client-secret", GMAIL_REFRESH_TOKEN: "refresh-token", GMAIL_SENDER: "clinic@example.test", SMTP_USE_FOR: "all" };
const message = { to: "Biller@Example.test", subject: "Your code", text: "Your code is 123456.", html: "<p>Your code is 123456.</p>" };

/** A MailService over fake settings and a fake Google, recording requests and log lines. */
function setup(settings, google) {
  const service = new MailService({ get: (key, fallback) => settings[key] ?? fallback });
  const logs = [];
  service.logger.log = (line) => logs.push(line);
  service.logger.error = (line) => logs.push(line);
  const calls = [];
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return google(String(url), init, calls);
  };
  return { service, logs, calls, restore: () => (global.fetch = realFetch) };
}
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const token = () => json(200, { access_token: "access-1", expires_in: 3600 });

test("Gmail API settings count as a mailbox: app emails only with SMTP_USE_FOR=all", () => {
  const { service, restore } = setup({ ...GMAIL, SMTP_USE_FOR: "" }, () => json(500, {}));
  try {
    assert.equal(service.canSendContact(), true);
    assert.equal(service.isConfigured(), false);
  } finally {
    restore();
  }
  const all = setup(GMAIL, () => json(500, {}));
  try {
    assert.equal(all.service.isConfigured(), true);
  } finally {
    all.restore();
  }
});

test("sends over HTTPS: refreshes a token once, posts the message, and logs nothing private", async () => {
  const { service, logs, calls, restore } = setup(GMAIL, (url) => (url.includes("oauth2") ? token() : json(200, { id: "abc" })));
  try {
    await service.send(message);
    await service.send(message);
    const tokenCalls = calls.filter((call) => call.url.includes("oauth2"));
    const sends = calls.filter((call) => call.url.includes("gmail.googleapis.com"));
    assert.equal(tokenCalls.length, 1, "the access token is reused until it expires");
    assert.equal(sends.length, 2);
    assert.equal(sends[0].init.headers.Authorization, "Bearer access-1");
    const raw = Buffer.from(JSON.parse(sends[0].init.body).raw, "base64url").toString("utf8");
    assert.match(raw, /^To: Biller@example\.test/im);
    assert.match(raw, /^From: MedSync Billing <clinic@example\.test>/m);
    assert.match(raw, /123456/);
    const form = new URLSearchParams(tokenCalls[0].init.body);
    assert.equal(form.get("grant_type"), "refresh_token");
    assert.equal(form.get("refresh_token"), "refresh-token");
    assert.ok(logs.every((line) => !/example\.test|123456|refresh-token|client-secret|access-1/i.test(line)), logs.join("\n"));
  } finally {
    restore();
  }
});

test("a revoked permission fails clearly: an error for the user, a hint in the log, no fake success", async () => {
  const { service, logs, calls, restore } = setup(GMAIL, (url) => (url.includes("oauth2") ? json(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." }) : json(200, {})));
  try {
    await assert.rejects(service.send(message), (error) => error.getStatus() === 503 && /couldn't send the email/.test(error.message));
    assert.equal(calls.filter((call) => call.url.includes("gmail.googleapis.com")).length, 0);
    assert.match(logs.join("\n"), /invalid_grant.*run the Gmail setup again/);
  } finally {
    restore();
  }
});

test("Gmail refusing the message is an error, with only the reason code logged", async () => {
  const { service, logs, restore } = setup(GMAIL, (url) =>
    url.includes("oauth2") ? token() : json(429, { error: { status: "RESOURCE_EXHAUSTED", errors: [{ reason: "dailyLimitExceeded", message: "Limit for Biller@Example.test" }] } }),
  );
  try {
    await assert.rejects(service.send(message), (error) => error.getStatus() === 503);
    assert.match(logs.join("\n"), /429 dailyLimitExceeded/);
    assert.ok(!/example\.test/i.test(logs.join("\n")));
  } finally {
    restore();
  }
});

test("an expired access token is replaced once, then the email goes", async () => {
  let sends = 0;
  let tokens = 0;
  const { service, restore } = setup(GMAIL, (url) => {
    if (url.includes("oauth2")) return json(200, { access_token: `access-${++tokens}`, expires_in: 3600 });
    sends += 1;
    return sends === 1 ? json(401, { error: { status: "UNAUTHENTICATED" } }) : json(200, { id: "ok" });
  });
  try {
    await service.send(message);
    assert.equal(tokens, 2);
    assert.equal(sends, 2);
  } finally {
    restore();
  }
});

test("Gmail API is preferred over SMTP when both are set (SMTP is blocked on some hosts)", async () => {
  const { service, calls, restore } = setup({ ...GMAIL, SMTP_USER: "box@example.test", SMTP_PASS: "app password" }, (url) => (url.includes("oauth2") ? token() : json(200, { id: "x" })));
  try {
    await service.sendContact(message);
    assert.ok(calls.some((call) => call.url.includes("gmail.googleapis.com")));
  } finally {
    restore();
  }
});
