const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ContactService } = require("../dist/platform/contact/contact.service.js");
const { MailService } = require("../dist/platform/mail/mail.service.js");

const wait = () => new Promise((resolve) => setTimeout(resolve, 20));
const question = { name: " Ann Lee ", email: "Ann@Example.test", subject: "Hi\r\nBcc: x@example.test", message: "What does <b>MedSync</b> cost?" };

function setup({ inbox = "owner@example.test", ready = true } = {}) {
  const rows = [];
  const mails = [];
  const state = { down: false };
  const prisma = {
    contactMessage: {
      create: async ({ data }) => {
        const row = { id: String(rows.length + 1), emailedAt: null, createdAt: new Date(), ...data };
        rows.push(row);
        return row;
      },
      update: async ({ where, data }) => Object.assign(rows.find((row) => row.id === where.id), data),
      findMany: async () => rows.filter((row) => !row.emailedAt),
    },
  };
  const mail = {
    canSendContact: () => ready,
    sendContact: async (message) => {
      await wait();
      if (state.down) throw new Error("down");
      mails.push(message);
    },
  };
  const service = new ContactService(prisma, mail, { get: () => inbox });
  service.logger.warn = () => undefined;
  return { service, rows, mails, state };
}

test("a question is saved and emailed once, with a reply address and nothing unsafe", async () => {
  const { service, rows, mails } = setup();
  await service.receive(question);
  await service.retry(); // overlaps the first try
  await wait();
  await wait();
  await service.retry();
  assert.equal(mails.length, 1);
  assert.ok(rows[0].emailedAt);
  assert.deepEqual([mails[0].to, mails[0].replyTo], ["owner@example.test", "ann@example.test"]);
  assert.ok(!/[\r\n]/.test(mails[0].subject));
  assert.match(mails[0].html, /&lt;b&gt;MedSync/);
});

test("a question that can't be emailed is kept and sent later", async () => {
  const { service, rows, mails, state } = setup();
  state.down = true;
  await service.receive(question);
  await wait();
  await wait();
  assert.equal(rows[0].emailedAt, null);
  state.down = false;
  await service.retry();
  assert.equal(mails.length, 1);
});

test("without email settings it's still saved, and spam bots are ignored", async () => {
  const { service, rows, mails } = setup({ ready: false });
  await service.receive(question);
  await service.receive({ ...question, website: "http://spam.example" });
  await service.retry();
  assert.equal(rows.length, 1);
  assert.equal(mails.length, 0);
});

test("SMTP sends only website questions unless it's allowed to send everything", async () => {
  const mail = (env) => {
    const service = new MailService({ get: (name, fallback) => env[name] ?? fallback });
    service.sendWithSmtp = async () => "smtp";
    service.sendWithResend = async () => "resend";
    return service;
  };
  const smtp = { SMTP_USER: "me@example.test", SMTP_PASS: "abcd efgh" };
  const resend = { RESEND_API_KEY: "re_x", MAIL_FROM: "a@example.test" };
  assert.deepEqual([mail({}).isConfigured(), mail({}).canSendContact()], [false, false]);
  assert.deepEqual([mail(smtp).isConfigured(), mail(smtp).canSendContact()], [false, true]);
  await assert.rejects(mail(smtp).send({}), /not configured/);
  assert.equal(await mail({ ...smtp, SMTP_USE_FOR: "all" }).send({}), "smtp");
  assert.equal(await mail({ ...smtp, ...resend }).send({}), "resend");
  assert.equal(await mail({ ...smtp, ...resend }).sendContact({}), "smtp");
  assert.equal(await mail(resend).sendContact({}), "resend");
});
