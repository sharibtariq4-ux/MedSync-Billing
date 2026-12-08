const { test } = require("node:test");
const assert = require("node:assert/strict");
require("reflect-metadata");
const { Reflector } = require("@nestjs/core");
const { AccessTokenGuard } = require("../dist/access/auth/access-token.guard.js");
const { AllowWithoutTwoFactor } = require("../dist/access/auth/allow-without-two-factor.decorator.js");

const { AllowBeforePasswordChange } = require("../dist/access/auth/allow-before-password-change.decorator.js");

class Open {}
AllowWithoutTwoFactor()(Open);
class Normal {}
class FirstPassword {}
AllowBeforePasswordChange()(FirstPassword);

function run({ role = "DOCTOR", required = true, enabled = false, controller = Normal, mustChangePassword = false }) {
  const request = { headers: { authorization: "Bearer token" } };
  const record = {
    id: "u", organizationId: "o", email: "x@example.com", role, mustChangePassword,
    totpEnabledAt: enabled ? new Date() : null, organization: { requireTwoFactor: required, accountType: "HOSPITAL" },
    memberCode: "DOC-2001", isSuperAdmin: false, primaryUserId: null, primaryUser: null,
  };
  const guard = new AccessTokenGuard(
    { verifyAsync: async () => ({ sub: "u", organizationId: "o", sid: "s" }) },
    { getOrThrow: () => "secret" },
    { user: { findFirst: async () => record } },
    new Reflector(),
  );
  const context = { switchToHttp: () => ({ getRequest: () => request }), getHandler: () => function handler() {}, getClass: () => controller };
  return guard.canActivate(context).then((allowed) => ({ allowed, user: request.user }));
}

test("staff without required two-step sign-in are refused", async () => {
  await assert.rejects(run({}), /requires two-step sign-in/);
  await assert.rejects(run({ role: "ADMIN" }), /requires two-step sign-in/);
});

test("they can still reach what they need to set it up", async () => {
  assert.equal((await run({ controller: Open })).allowed, true);
});

test("after a starter-key sign-in, only the choose-a-password routes work", async () => {
  await assert.rejects(run({ role: "PATIENT", mustChangePassword: true }), /Choose your own password/);
  await assert.rejects(run({ enabled: true, mustChangePassword: true }), /Choose your own password/);
  assert.equal((await run({ role: "PATIENT", mustChangePassword: true, controller: FirstPassword })).allowed, true);
});

test("everyone else is unaffected, and two-step details don't leak into the request", async () => {
  assert.equal((await run({ enabled: true })).allowed, true);
  assert.equal((await run({ role: "PATIENT" })).allowed, true);
  const { user } = await run({ required: false });
  assert.deepEqual(Object.keys(user).sort(), ["accountId", "accountType", "email", "id", "isSuperAdmin", "memberCode", "organizationId", "permissions", "role", "sessionId"]);
});
