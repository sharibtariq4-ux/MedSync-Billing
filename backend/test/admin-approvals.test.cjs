/** Stage 13 helpers: why an ID can't be used, what doesn't match the expected person, and the CNIC mask. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { idProblem, expectedMismatch } = require("../dist/access/accounts/enrollment.service.js");
const { maskCnic } = require("../dist/platform/common/national-id.js");

const want = { organizationId: "h1", role: "DOCTOR" };
const row = (extra = {}) => ({ organizationId: "h1", role: "DOCTOR", status: "AVAILABLE", expiresAt: new Date(Date.now() + 86_400_000), ...extra });

test("an ID is checked for hospital, role, use, cancellation and expiry, with a clear message for each", () => {
  assert.equal(idProblem(row(), want), null);
  assert.equal(idProblem(row({ expiresAt: null }), want), null, "older IDs without an expiry still work");
  assert.match(idProblem(null, want), /couldn't find that ID/);
  assert.match(idProblem(row({ organizationId: "h2" }), want), /different hospital/);
  assert.equal(idProblem(row({ role: "RECEPTIONIST" }), want), "That is a Receptionist ID. Use the Receptionist sign-up form.");
  assert.match(idProblem(row({ status: "CLAIMED" }), want), /already used/);
  assert.match(idProblem(row({ status: "DELETED" }), want), /cancelled/);
  const now = new Date();
  assert.match(idProblem(row({ expiresAt: now }), want, now), /expired/);
});

test("only the details the Admin entered are compared, ignoring case, spaces and phone formatting", () => {
  const given = { firstName: "Ali", lastName: "Khan", phone: "+92 300 1234567" };
  assert.deepEqual(expectedMismatch({ firstName: null, lastName: null, phone: null }, given), []);
  assert.deepEqual(expectedMismatch({ firstName: " ali ", lastName: "KHAN", phone: "03001234567" }, given), []);
  assert.deepEqual(expectedMismatch({ firstName: "Ahmed", lastName: "Khan", phone: "03009999999" }, given), ["first name", "phone"]);
});

test("a CNIC shows only its first five and last digit", () => {
  assert.equal(maskCnic("35202-1234567-1"), "35202-*****-1");
  assert.equal(maskCnic("3520212345671"), "35202-*****-1");
  assert.equal(maskCnic("AB123456"), "AB*****6", "other ID numbers keep two letters and the last one");
  assert.equal(maskCnic(null), null);
});
