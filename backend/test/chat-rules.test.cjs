const { test } = require("node:test");
const assert = require("node:assert/strict");
const { canTalk, pairKey, peopleLock, visitLock } = require("../dist/practice-operations/chat/chat-rules.js");
const { permissionsForRole } = require("../dist/access/auth/permissions.js");
const { requirePhone } = require("../dist/platform/common/phone.js");
const { encryptNationalId, maskNationalId } = require("../dist/platform/common/national-id.js");
const { packageLimitMessage } = require("../dist/platform/common/package-limit.filter.js");

const ROLES = ["ADMIN", "DOCTOR", "RECEPTIONIST", "BILLING_SPECIALIST", "PATIENT"];

test("every pair of roles follows the chat list, either way round", () => {
  const allowed = {
    ADMIN: ROLES,
    DOCTOR: ["ADMIN", "DOCTOR", "RECEPTIONIST", "BILLING_SPECIALIST"],
    RECEPTIONIST: ["ADMIN", "DOCTOR", "PATIENT", "BILLING_SPECIALIST"],
    BILLING_SPECIALIST: ["ADMIN", "DOCTOR", "PATIENT", "RECEPTIONIST"],
    PATIENT: ["ADMIN", "RECEPTIONIST", "BILLING_SPECIALIST"],
  };
  for (const a of ROLES) {
    for (const b of ROLES) assert.equal(canTalk(a, b), allowed[a].includes(b), `${a} and ${b}`);
  }
  assert.equal(pairKey("b", "a"), pairKey("a", "b"));
});

test("an appointment chat opens only when confirmed and paid, and locks 24 hours after it ends", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const hours = (n) => new Date(now.getTime() + n * 3_600_000);
  const visit = { status: "CONFIRMED", endsAt: hours(5), completedAt: null, feeStatus: "PAID" };
  assert.equal(visitLock(visit, now), null);
  assert.equal(visitLock({ ...visit, feeStatus: null }, now), null, "no fee");
  assert.equal(visitLock({ ...visit, feeStatus: "VOID" }, now), null, "fee waived");
  assert.match(visitLock({ ...visit, feeStatus: "OPEN" }, now), /paid/);
  assert.match(visitLock({ ...visit, feeStatus: "MISSING" }, now), /paid/);
  assert.match(visitLock({ ...visit, status: "SCHEDULED" }, now), /confirms/);
  assert.match(visitLock({ ...visit, status: "CANCELLED" }, now), /cancelled/);
  assert.match(visitLock({ ...visit, status: "NO_SHOW" }, now), /missed/);
  assert.equal(visitLock({ ...visit, endsAt: hours(-24) }, now), null, "exactly 24 hours");
  assert.match(visitLock({ ...visit, endsAt: hours(-24.01) }, now), /24 hours/);
  assert.equal(visitLock({ ...visit, status: "COMPLETED", endsAt: hours(-30), completedAt: hours(-23) }, now), null, "counted from when it really ended");
});

test("off people and off pairs can't chat", () => {
  const on = { status: "ACTIVE", chatEnabled: true };
  assert.equal(peopleLock([on, on], false), null);
  assert.match(peopleLock([on, on], true), /turned this chat off/);
  assert.match(peopleLock([on, { ...on, chatEnabled: false }], false), /turned this chat off/);
  assert.match(peopleLock([on, { ...on, status: "INACTIVE" }], false), /isn't active/);
  assert.match(peopleLock([on], false), /isn't active/);
});

test("only a solo doctor also does the billing", () => {
  assert.ok(permissionsForRole("DOCTOR", "SOLO_DOCTOR").includes("claims.submit"));
  assert.ok(!permissionsForRole("DOCTOR", "HOSPITAL").includes("claims.submit"));
  assert.ok(!permissionsForRole("RECEPTIONIST", "SOLO_DOCTOR").includes("claims.submit"));
});

test("phone numbers must be valid for their country", () => {
  assert.equal(requirePhone("+92 300 1234567"), "+923001234567");
  assert.equal(requirePhone("+1 (212) 555-0123"), "+12125550123");
  for (const bad of ["03001234567", "+92 300 12", "+999123456789", "hello"]) assert.throws(() => requirePhone(bad), /valid phone number/);
});

test("ID card numbers are encrypted, and only the last four characters can be shown", () => {
  const key = "k".repeat(32);
  const stored = encryptNationalId("35202-1234567-1", key);
  assert.ok(!Buffer.from(stored, "base64").toString("latin1").includes("1234567"));
  assert.equal(maskNationalId(stored, key), "•••• 67-1");
  assert.equal(maskNationalId(stored, "x".repeat(32)), null, "wrong key");
  assert.throws(() => encryptNationalId("35202-1234567-1", ""), /DATA_ENCRYPTION_KEY/);
});

test("database limits become clear messages", () => {
  assert.match(packageLimitMessage(new Error("... MEDSYNC_LIMIT:RECEPTIONIST ...")), /^Upgrade Package to Add More Staff/);
  assert.match(packageLimitMessage(new Error("MEDSYNC_LIMIT:EXPIRED")), /expired/);
  assert.equal(packageLimitMessage(new Error("something else")), null);
});
