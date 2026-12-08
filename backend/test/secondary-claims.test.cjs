const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Prisma } = require("@prisma/client");
const { build837P } = require("../dist/revenue-cycle/billing/edi-837.js");
const { otherPayerLoops, lineAdjudication } = require("../dist/revenue-cycle/billing/edi-cob.js");
const { cobLines } = require("../dist/revenue-cycle/billing/cob-lines.js");
const { parse835 } = require("../dist/revenue-cycle/billing/edi-835.js");

const D = (value) => new Prisma.Decimal(value);
const lines = [
  { lineNumber: 1, serviceCode: "99213", modifiers: ["25"], chargeAmount: D(150) },
  { lineNumber: 2, serviceCode: "87880", modifiers: [], chargeAmount: D(40) },
];
const services = [
  { code: "87880", modifiers: [], charge: 40, paid: 16, units: 1, adjustments: [{ group: "CO", reason: "45", amount: 20 }, { group: "PR", reason: "2", amount: 4 }] },
  { code: "99213", modifiers: ["25"], charge: 150, paid: 80, units: 1, adjustments: [{ group: "CO", reason: "45", amount: 50 }, { group: "PR", reason: "2", amount: 20 }] },
];
const rolledUp = services.flatMap((service) => service.adjustments);

const medicare = {
  payerName: "Medicare", payerCode: "MCARE", payerType: "MEDICARE", payerSequence: "PRIMARY", memberId: "1EG4", groupNumber: null,
  policyHolder: null, relationship: "18", paidDate: "2026-11-02", paid: "96.00", adjustments: [],
};

function claim(otherInsurance) {
  return {
    claimNumber: "MSC-000001", payerSequence: "SECONDARY", frequencyCode: "1", claimType: "PROFESSIONAL", institutional: null,
    payerClaimNumber: null, priorAuthNumber: null, referringProvider: null, attachments: [], otherInsurance,
    payer: { name: "Acme Health", payerCode: "ACME1", type: "COMMERCIAL" },
    insured: { memberId: "M1", groupNumber: "G1", planName: null, firstName: "Ann", lastName: "Lee", relationship: "18" },
    patient: { firstName: "Ann", lastName: "Lee", dateOfBirth: new Date("1950-01-01"), sex: "F", address: "1 Main", city: "Albany", region: "NY", postalCode: "12207" },
    diagnoses: [{ letter: "A", code: "J02.9" }],
    lines: lines.map((line) => ({ lineNumber: line.lineNumber, serviceDate: new Date("2026-10-01"), placeOfService: "11", code: line.serviceCode, modifiers: line.modifiers, pointers: ["A"], charge: line.chargeAmount.toFixed(2), units: 1, ndc: null, revenueCode: "0510" })),
    totalCharges: "190.00",
    renderingProvider: { name: "Dr. Sam Roe", npi: "1234567893", taxonomy: null },
    billingProvider: { name: "Practice", address: "2 Main", city: "Albany", region: "NY", postalCode: "12207", npi: "1234567893", taxId: "123456789", taxonomy: null },
  };
}
const envelope = { submitterId: "S", submitterName: "P", contactName: "C", contactPhone: "5185550100", receiverId: "R", receiverName: "OA", controlNumber: 1, production: false };
const segments = (file) => file.split("~\n").filter(Boolean);

test("line payments are used when every line matches and balances", () => {
  const detail = cobLines({ adjustments: rolledUp, claimAdjustments: [], services }, lines, D(96));
  assert.deepEqual(detail.lines.map((line) => [line.lineNumber, line.paid]), [[1, "80.00"], [2, "16.00"]]);
});

test("totals are used instead when anything doesn't add up", () => {
  const ok = { adjustments: rolledUp, claimAdjustments: [], services };
  assert.equal(cobLines(ok, lines, D(95)), null, "posted total differs");
  assert.equal(cobLines({ ...ok, services: services.slice(1) }, lines, D(80)), null, "a line is missing");
  assert.equal(cobLines({ ...ok, services: [{ ...services[0], paid: 15 }, services[1]] }, lines, D(95)), null, "a line doesn't balance");
  assert.equal(cobLines({ adjustments: rolledUp }, lines, D(96)), null, "older remittance without line detail");
});

test("commercial after Medicare: each payer keeps its own type, and line payments are reported once", () => {
  const detail = cobLines({ adjustments: rolledUp, claimAdjustments: [], services }, lines, D(96));
  const out = segments(build837P([claim({ ...medicare, adjustments: rolledUp.map((row) => ({ ...row, amount: String(row.amount) })), ...detail })], envelope));
  const sbr = out.filter((segment) => segment.startsWith("SBR"));
  assert.equal(sbr[0].split("*")[9], "CI");
  assert.equal(sbr[1].split("*")[9], "MB");
  assert.deepEqual(out.filter((segment) => segment.startsWith("SVD")), ["SVD*MCARE*80*HC:99213:25**1", "SVD*MCARE*16*HC:87880**1"]);
  // Four adjustments in total, all after the first service line (none repeated for the whole claim).
  assert.equal(out.filter((segment) => segment.startsWith("CAS")).length, 4);
  assert.ok(out.findIndex((segment) => segment.startsWith("CAS")) > out.findIndex((segment) => segment.startsWith("LX")));
  assert.equal(out.filter((segment) => segment === "DTP*573*D8*20261102").length, 2);
  const start = out.findIndex((segment) => segment.startsWith("ST*"));
  const end = out.findIndex((segment) => segment.startsWith("SE*"));
  assert.equal(Number(out[end].split("*")[1]), end - start + 1);
});

test("without line detail the whole-claim adjustments and date are reported", () => {
  const out = segments(build837P([claim({ ...medicare, adjustments: [{ group: "CO", reason: "45", amount: "70.00" }] })], envelope));
  assert.ok(out.includes("CAS*CO*45*70"));
  assert.equal(out.filter((segment) => segment.startsWith("SVD")).length, 0);
  assert.equal(out.filter((segment) => segment === "DTP*573*D8*20261102").length, 1);
});

test("institutional claims use MA for Medicare and add the revenue code; tertiary claims list both payers", () => {
  const out = [];
  const seg = (...parts) => {
    while (parts.length > 1 && !parts.at(-1)) parts.pop();
    out.push(parts.join("*"));
  };
  const detail = cobLines({ adjustments: rolledUp, claimAdjustments: [], services }, lines, D(96));
  const second = { ...medicare, payerName: "Acme", payerCode: "ACME1", payerType: "COMMERCIAL", payerSequence: "SECONDARY", previous: { ...medicare, ...detail } };
  otherPayerLoops(seg, claim(second), { institutional: true });
  assert.deepEqual(out.filter((segment) => segment.startsWith("SBR")).map((segment) => [segment.split("*")[1], segment.split("*")[9]]), [["P", "MA"], ["S", "CI"]]);
  lineAdjudication(seg, claim(second), 1, "0510");
  assert.ok(out.includes("SVD*MCARE*80*HC:99213:25*0510*1"));
});

test("the 835 reader keeps whole-claim and line adjustments apart", () => {
  const isa = "ISA*00*          *00*          *ZZ*S              *ZZ*R              *261102*1200*^*00501*000000001*0*P*:~";
  const file = `${isa}GS*HP*S*R*20261102*1200*1*X*005010X221A1~ST*835*0001~BPR*I*90*C*ACH************20261102~TRN*1*T1*1~N1*PR*Medicare~CLP*MSC-000001*1*190*90*24**X~CAS*CO*253*6~SVC*HC:99213:25*150*80**1~CAS*CO*45*50~CAS*PR*2*20~SE*9*0001~`;
  const [remit] = parse835(file);
  assert.deepEqual(remit.claims[0].claimAdjustments, [{ group: "CO", reason: "253", amount: 6 }]);
  assert.equal(remit.claims[0].adjustments.length, 3);
  assert.equal(remit.claims[0].services[0].adjustments.length, 2);
});
