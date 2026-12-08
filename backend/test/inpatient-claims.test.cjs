const { test } = require("node:test");
const assert = require("node:assert/strict");
const { build837I } = require("../dist/revenue-cycle/billing/edi-837i.js");
const { defaultInstitutional, institutionalProblems, normalizeInstitutional } = require("../dist/revenue-cycle/billing/institutional.js");

const base = { ...defaultInstitutional(new Date("2026-10-01T12:00:00Z"), "11"), statementTo: "2026-10-05" };
const input = {
  admissionDate: "2026-10-01", admissionHour: "08", dischargeHour: "14", admissionType: "3", admissionSource: "1", admittingDiagnosis: "M17.11",
  drg: "470",
  procedures: [{ code: "0srd0j9", date: "2026-10-02" }, { code: "3E0T3BZ", date: "2026-10-02" }],
  occurrenceSpans: [{ code: "74", from: "2026-10-03", to: "2026-10-04" }],
  presentOnAdmission: { "M17.11": "Y", E119: "W" },
  operatingProvider: { name: "Sam Roe", npi: "1234567893" },
};
const claim = (encounter = { diagnoses: [{ code: "M1711" }, { code: "E119" }] }) => ({ serviceDate: new Date("2026-10-01"), lines: [{ lineNumber: 1, serviceCode: "", revenueCode: "0120" }], encounter });

test("inpatient details are cleaned, and older saved claims still work", () => {
  const details = normalizeInstitutional(input, base);
  assert.equal(details.procedures[0].code, "0SRD0J9");
  assert.deepEqual(details.presentOnAdmission, { M1711: "Y", E119: "W" });
  const { drg, procedures, occurrenceSpans, presentOnAdmission, ...older } = base;
  assert.deepEqual(normalizeInstitutional({}, older).procedures, []);
});

test("mistakes are refused with a clear message", () => {
  const refuse = (patch, message) => assert.throws(() => normalizeInstitutional({ ...input, ...patch }, base), message);
  refuse({ drg: "47" }, /3 digits/);
  refuse({ procedures: [{ code: "0SRD0JO", date: "2026-10-02" }] }, /ICD-10-PCS/);
  refuse({ procedures: [{ code: "0SRD0J9", date: "" }] }, /needs a date/);
  refuse({ occurrenceSpans: [{ code: "74", from: "2026-10-04", to: "2026-10-03" }] }, /ends before/);
  refuse({ presentOnAdmission: { M1711: "X" } }, /Y, N, U or W/);
});

test("claim checks cover present on admission, the operating physician and procedure dates", () => {
  const details = normalizeInstitutional(input, base);
  assert.deepEqual(institutionalProblems(details, claim()), []);
  const messages = (patch, encounter) => institutionalProblems({ ...details, ...patch }, claim(encounter)).map((issue) => issue.message).join(" | ");
  assert.match(messages({ presentOnAdmission: { M1711: "Y" } }), /blank for E119/);
  assert.match(messages({ operatingProvider: null }), /operating physician/);
  assert.match(messages({ procedures: [{ code: "0SRD0J9", date: "2026-09-20" }] }), /outside this stay/);
  assert.equal(messages({ procedures: [{ code: "0SRD0J9", date: "2026-09-28" }] }), "", "three days before admission is accepted");
  assert.match(messages({ drg: null }), /No DRG/);
  assert.match(messages({ facilityCode: "13" }), /inpatient claims only/);
});

test("the 837I carries them in the required order, and outpatient files leave them out", () => {
  const build = (patch = {}) => {
    const details = { ...normalizeInstitutional(input, base), inpatient: true, typeOfBill: "0111", facilityLabel: null, ...patch };
    const view = {
      claimNumber: "MSC-1", payerSequence: "PRIMARY", frequencyCode: "1", claimType: "INSTITUTIONAL", institutional: details,
      payerClaimNumber: null, priorAuthNumber: null, referringProvider: null, attachments: [], otherInsurance: null, medicalRecordNumber: "1",
      payer: { name: "Medicare", payerCode: "MCARE", type: "MEDICARE" },
      insured: { memberId: "M1", groupNumber: null, planName: null, firstName: "Ann", lastName: "Lee", relationship: "18" },
      patient: { firstName: "Ann", lastName: "Lee", dateOfBirth: new Date("1950-01-01"), sex: "F", address: "1 Main", city: "Albany", region: "NY", postalCode: "12207" },
      diagnoses: [{ code: "M17.11" }, { code: "E11.9" }, { code: "Z79.4" }],
      lines: [{ lineNumber: 1, serviceDate: new Date("2026-10-01"), code: "", modifiers: [], charge: "5000.00", units: 4, ndc: null, revenueCode: "0120" }],
      totalCharges: "5000.00",
      renderingProvider: { name: "Dr. Kim Poe", npi: "1234567893", taxonomy: null },
      billingProvider: { name: "Hospital", address: "2 Main", city: "Albany", region: "NY", postalCode: "12207", npi: "1234567893", taxId: "123456789", taxonomy: null },
    };
    return build837I([view], { submitterId: "S", submitterName: "P", contactName: "C", contactPhone: "5185550100", receiverId: "R", receiverName: "OA", controlNumber: 1, production: false })
      .split("~\n").filter((segment) => segment.startsWith("HI*"));
  };
  assert.deepEqual(build(), [
    "HI*ABK:M1711:::::::Y",
    "HI*ABJ:M1711",
    "HI*DR:470",
    "HI*ABF:E119:::::::W*ABF:Z794",
    "HI*BBR:0SRD0J9:D8:20261002",
    "HI*BBQ:3E0T3BZ:D8:20261002",
    "HI*BI:74:RD8:20261003-20261004",
  ]);
  const outpatient = build({ inpatient: false, admittingDiagnosis: null, facilityCode: "13" }).join();
  assert.ok(!/DR:|BBR|BBQ|:::::::/.test(outpatient));
});
