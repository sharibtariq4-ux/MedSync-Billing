/**
 * Adds a small, realistic sample practice to the development organization so the
 * workspaces have something believable to show: six patients with insurance, past
 * visits with vitals and signed notes, claims at different stages (paid, in process,
 * denied, waiting for review), and a few appointments in the coming week.
 *
 *   npm run seed:sample            add the sample (skipped if it's already there)
 *   npm run seed:sample -- --reset remove the sample and add it again
 *
 * Every person, address, phone number (555-01xx) and member ID is made up. Payer
 * names and electronic payer IDs are real so the billing screens look right; check
 * them against your clearinghouse's payer list before sending real claims.
 * Run `npm run seed:demo` first: visits are assigned to the demo doctor.
 * Refuses to run when NODE_ENV=production. scripts/seed-public-demo.cjs also uses loadSample()
 * for the public demo hospital, with the dates moved to around today.
 */
const { PrismaClient, Prisma } = require("@prisma/client");

const D = (value) => new Prisma.Decimal(value);
const TAG = "sample-data";
const DAY_MS = 86_400_000;

/** Whole weeks (so weekdays stay the same) added to the past visits and to the coming week. */
const shift = { past: 0, upcoming: 0 };

/** Eastern time (EST, UTC-5) wall clock → Date, moved by shift.past. */
const et = (date, time = "09:00") => new Date(new Date(`${date}T${time}:00-05:00`).getTime() + shift.past * DAY_MS);

/** Moves the sample to now: every past visit before today, the coming week from tomorrow on. */
function useCurrentDates(now = new Date()) {
  const week = 7 * DAY_MS;
  const lastVisitEnds = new Date("2026-11-24T10:00:00-05:00").getTime();
  const firstUpcoming = new Date("2026-11-30T09:00:00-05:00").getTime();
  shift.past = 7 * Math.max(0, Math.floor((now.getTime() - lastVisitEnds) / week));
  shift.upcoming = 7 * Math.max(0, Math.ceil((now.getTime() + DAY_MS - firstUpcoming) / week));
}

const PAYERS = [
  { name: "Medicare Part B (Illinois)", type: "MEDICARE", payerCode: "06102", phone: "(877) 908-8431", timelyFilingDays: 365, claimsAddress: "National Government Services, PO Box 6475, Indianapolis, IN 46206" },
  { name: "Blue Cross and Blue Shield of Illinois", type: "COMMERCIAL", payerCode: "00621", phone: "(800) 972-8088", timelyFilingDays: 180, claimsAddress: "PO Box 805107, Chicago, IL 60680" },
  { name: "Aetna", type: "COMMERCIAL", payerCode: "60054", phone: "(888) 632-3862", timelyFilingDays: 90, claimsAddress: "PO Box 981106, El Paso, TX 79998" },
  { name: "UnitedHealthcare", type: "COMMERCIAL", payerCode: "87726", phone: "(877) 842-3210", timelyFilingDays: 90, claimsAddress: "PO Box 30555, Salt Lake City, UT 84130" },
];

/** Practice charges. Descriptions are the practice's own short wording. */
const FEES = [
  ["CPT", "99203", "New patient office visit, low complexity", "170.00"],
  ["CPT", "99204", "New patient office visit, moderate complexity", "255.00"],
  ["CPT", "99213", "Established patient office visit, low complexity", "135.00"],
  ["CPT", "99214", "Established patient office visit, moderate complexity", "195.00"],
  ["CPT", "99396", "Preventive visit, established patient, age 40-64", "250.00"],
  ["CPT", "93000", "Electrocardiogram with interpretation", "65.00"],
  ["CPT", "83036", "Hemoglobin A1c, point of care", "40.00"],
  ["CPT", "87880", "Rapid strep test", "35.00"],
  ["CPT", "36415", "Blood draw (venipuncture)", "15.00"],
  ["CPT", "90656", "Flu vaccine, preservative-free, 0.5 mL", "40.00"],
  ["HCPCS", "G0008", "Flu vaccine administration (Medicare)", "35.00"],
];

const PATIENTS = [
  {
    key: "peggy",
    firstName: "Margaret", lastName: "O'Connell", dateOfBirth: "1954-03-22", sex: "Female",
    phone: "(217) 555-0142", email: "margaret.oconnell@example.com",
    address: "1418 S Douglas Ave", city: "Springfield", region: "IL", postalCode: "62704",
    emergencyContactName: "Kevin O'Connell", emergencyContactRelationship: "Son", emergencyContactPhone: "(217) 555-0187",
    medicalHistory: "Hypertension (2011). Hyperlipidemia. Right knee osteoarthritis. Cataract surgery, left eye (2021).",
    allergies: "Penicillin (hives)",
    medications: "Lisinopril 20 mg daily; Atorvastatin 40 mg nightly; Acetaminophen 500 mg as needed",
    referralSource: "Doctor referral", referralDetail: "Dr. Alan Whitfield (cardiology)",
    policy: { payer: "Medicare Part B (Illinois)", planName: "Original Medicare Part B", memberId: "1EG4TE5MK73", groupNumber: null, relationship: "Self", effectiveFrom: "2019-03-01" },
  },
  {
    key: "daniel",
    firstName: "Daniel", lastName: "Kowalski", dateOfBirth: "1978-07-09", sex: "Male",
    phone: "(217) 555-0119", email: "dan.kowalski@example.com",
    address: "2207 Lindbergh Blvd", city: "Springfield", region: "IL", postalCode: "62704",
    emergencyContactName: "Renata Kowalski", emergencyContactRelationship: "Spouse", emergencyContactPhone: "(217) 555-0120",
    medicalHistory: "Type 2 diabetes (2020). Obesity. Mild sleep apnea, uses CPAP.",
    allergies: "No known drug allergies",
    medications: "Metformin 1000 mg twice daily; Empagliflozin 10 mg daily",
    referralSource: "Insurance directory",
    policy: { payer: "Blue Cross and Blue Shield of Illinois", planName: "Blue Choice PPO", memberId: "XOF884213907", groupNumber: "P41522", relationship: "Self", effectiveFrom: "2024-01-01" },
  },
  {
    key: "aisha",
    firstName: "Aisha", lastName: "Rahman", dateOfBirth: "1992-11-15", sex: "Female",
    phone: "(217) 555-0163", email: "aisha.rahman@example.com",
    address: "806 W Monroe St, Apt 3B", city: "Springfield", region: "IL", postalCode: "62701",
    emergencyContactName: "Samir Rahman", emergencyContactRelationship: "Brother", emergencyContactPhone: "(312) 555-0174",
    medicalHistory: "Generalized anxiety disorder. Migraines without aura.",
    allergies: "Sulfa drugs (rash)",
    medications: "Sertraline 50 mg daily",
    referralSource: "Online search",
    policy: { payer: "Aetna", planName: "Aetna Open Access Managed Choice", memberId: "W286415093", groupNumber: "868231-011", relationship: "Self", effectiveFrom: "2025-06-01" },
  },
  {
    key: "marcus",
    firstName: "Marcus", lastName: "Johnson", dateOfBirth: "1997-02-27", sex: "Male",
    phone: "(217) 555-0135", email: "marcus.j@example.com",
    address: "3115 Wabash Ave", city: "Springfield", region: "IL", postalCode: "62711",
    emergencyContactName: "Denise Johnson", emergencyContactRelationship: "Mother", emergencyContactPhone: "(217) 555-0136",
    medicalHistory: "No chronic conditions. Works in warehouse logistics.",
    allergies: "No known drug allergies",
    medications: "Ibuprofen 400 mg as needed",
    referralSource: "Friend or family", referralDetail: "Daniel Kowalski",
    policy: { payer: "UnitedHealthcare", planName: "UnitedHealthcare Choice Plus", memberId: "924718356", groupNumber: "0716654", relationship: "Self", effectiveFrom: "2025-01-01", effectiveTo: "2026-10-31" },
  },
  {
    key: "sofia",
    firstName: "Sofia", lastName: "Hernandez", dateOfBirth: "2018-05-04", sex: "Female",
    phone: "(217) 555-0151", email: "elena.hernandez@example.com",
    address: "512 N Grand Ave E", city: "Springfield", region: "IL", postalCode: "62702",
    emergencyContactName: "Elena Hernandez", emergencyContactRelationship: "Mother", emergencyContactPhone: "(217) 555-0151",
    medicalHistory: "Seasonal allergies. Immunizations up to date.",
    allergies: "Amoxicillin (rash, age 3)",
    medications: "Cetirizine 5 mg daily in spring",
    referralSource: "Friend or family",
    policy: { payer: "Blue Cross and Blue Shield of Illinois", planName: "Blue Choice PPO", memberId: "XOF552190468", groupNumber: "P38810", policyHolder: "Elena Hernandez", relationship: "Child", effectiveFrom: "2023-01-01" },
  },
  {
    key: "robert",
    firstName: "Robert", lastName: "Chen", dateOfBirth: "1965-09-30", sex: "Male",
    phone: "(217) 555-0178", email: "robert.chen65@example.com",
    address: "47 Lake Pointe Dr", city: "Springfield", region: "IL", postalCode: "62712",
    emergencyContactName: "Linda Chen", emergencyContactRelationship: "Spouse", emergencyContactPhone: "(217) 555-0179",
    medicalHistory: "Prediabetes (A1c 6.1% in 2025). Former smoker, quit 2010 (15 pack-years).",
    allergies: "No known drug allergies",
    medications: "None",
    referralSource: "Insurance directory",
    policy: { payer: "Blue Cross and Blue Shield of Illinois", planName: "Blue Precision HMO", memberId: "XOH730055812", groupNumber: "H20467", relationship: "Self", effectiveFrom: "2022-01-01" },
  },
];

/**
 * Past visits. dx: [code without dot, description]; px: [system, code, units, modifiers, pointers].
 * claim: how far billing got, with the payer's remittance where it paid.
 */
const VISITS = [
  {
    patient: "peggy", date: "2026-09-15", time: "10:00", visitType: "FOLLOW_UP", reason: "Blood pressure follow-up and flu shot",
    chiefComplaint: "Blood pressure check; wants flu vaccine.",
    note: "72-year-old woman with hypertension and hyperlipidemia for routine follow-up. Home readings 135-145/80-88. Taking lisinopril and atorvastatin daily, no missed doses. Denies chest pain, shortness of breath, headache or leg swelling. Some morning stiffness in the right knee.\n\nExam: alert, no distress. Heart regular rate and rhythm, no murmur. Lungs clear. No pedal edema. Right knee crepitus, no effusion.",
    assessment: "1. Essential hypertension, above goal today.\n2. Hyperlipidemia, on statin, LDL 92 in June.\n3. Needs seasonal flu vaccine.",
    plan: "Increase lisinopril to 40 mg daily. Low-sodium diet reviewed. Basic metabolic panel in 2 weeks to check potassium and kidney function. Flu vaccine given today, tolerated well. Return in 2 months for a BP check.",
    vitals: { systolic: 148, diastolic: 88, pulse: 76, respiratoryRate: 16, temperatureF: "98.1", spo2: 97, weightLb: "162.4", heightIn: "63.5", painScore: 2 },
    dx: [["I10", "Essential (primary) hypertension"], ["E785", "Hyperlipidemia, unspecified"], ["Z23", "Encounter for immunization"]],
    px: [["CPT", "99214", 1, [], [1, 2]], ["HCPCS", "G0008", 1, [], [3]], ["CPT", "90656", 1, [], [3]]],
    claim: {
      status: "PAID", submittedOn: "2026-09-16", reference: "22026260918345",
      remit: { on: "2026-10-01", check: "EFT 885104221", paid: "159.71", adjustment: "84.39", patientResponsibility: "25.90", group: "CO", reason: "45" },
    },
  },
  {
    patient: "daniel", date: "2026-10-14", time: "08:30", visitType: "FOLLOW_UP", reason: "Diabetes check",
    chiefComplaint: "Three-month diabetes follow-up.",
    note: "48-year-old man with type 2 diabetes. Started empagliflozin in July. Reports more energy, fewer evening snacks, walking 30 minutes 4 days a week. No hypoglycemia, no urinary symptoms. Last A1c 8.1% in July.\n\nExam: well appearing. Feet: sensation intact to monofilament both sides, pulses 2+, no ulcers or calluses.",
    assessment: "1. Type 2 diabetes without complications, improving. Point-of-care A1c 7.2% today (was 8.1%).\n2. Obesity, BMI 33, down 6 lb.",
    plan: "Continue metformin and empagliflozin. Annual eye exam due; referral given. Urine albumin and lipid panel drawn for the reference lab. Recheck A1c in 3 months.",
    vitals: { systolic: 132, diastolic: 84, pulse: 82, respiratoryRate: 16, temperatureF: "98.4", spo2: 96, weightLb: "236.0", heightIn: "71", painScore: 0 },
    dx: [["E119", "Type 2 diabetes mellitus without complications"], ["E6609", "Other obesity due to excess calories"]],
    px: [["CPT", "99214", 1, [], [1, 2]], ["CPT", "83036", 1, ["QW"], [1]], ["CPT", "36415", 1, [], [1]]],
    claim: {
      status: "PAID", submittedOn: "2026-10-15", reference: "BCBSIL-2026288-00412",
      remit: { on: "2026-10-29", check: "EFT 77301468", paid: "128.50", adjustment: "91.50", patientResponsibility: "30.00", group: "CO", reason: "45" },
      copayPaidAtDesk: "30.00",
    },
  },
  {
    patient: "aisha", date: "2026-11-06", time: "13:30", visitType: "NEW_PATIENT", reason: "New patient, establish care",
    chiefComplaint: "Establish care; anxiety medication refill.",
    note: "34-year-old woman new to the practice after moving from Chicago. Generalized anxiety for 6 years, well controlled on sertraline 50 mg for 2 years (GAD-7 today: 6). Migraines about twice a month, relieved by ibuprofen and rest. Sleeping 7 hours. Drinks socially, no tobacco.\n\nExam: well appearing, normal affect. Heart and lungs normal. Neuro: cranial nerves intact, normal gait.",
    assessment: "1. Generalized anxiety disorder, stable on sertraline.\n2. Migraine without aura, not intractable.",
    plan: "Continue sertraline 50 mg daily, 90-day refill sent. Headache diary; discussed triptan if attacks increase. Records requested from previous clinic. Follow up in 3 weeks to review records and headache diary.",
    vitals: { systolic: 118, diastolic: 74, pulse: 72, respiratoryRate: 14, temperatureF: "98.6", spo2: 99, weightLb: "138.2", heightIn: "65", painScore: 0 },
    dx: [["F411", "Generalized anxiety disorder"], ["G43009", "Migraine without aura, not intractable, without status migrainosus"]],
    px: [["CPT", "99204", 1, [], [1, 2]]],
    claim: { status: "IN_ADJUDICATION", submittedOn: "2026-11-09", reference: "AET-E26313-004718" },
  },
  {
    patient: "marcus", date: "2026-11-10", time: "16:00", visitType: "SICK_VISIT", reason: "Low back pain after lifting",
    chiefComplaint: "Low back pain for 5 days after lifting at work.",
    note: "29-year-old man with low back pain that began 5 days ago lifting boxes. Pain is in the lower lumbar area, does not radiate, worse when bending. No numbness, weakness, or bladder or bowel changes. No fever. Ibuprofen helps a little.\n\nExam: tenderness over the lower lumbar paraspinal muscles. Straight-leg raise negative both sides. Strength 5/5 and reflexes symmetric in the legs.",
    assessment: "Acute low back pain without sciatica, muscular strain. No red flags; imaging not needed.",
    plan: "Naproxen 500 mg twice daily with food for 7 days. Heat, gentle stretching, stay active. Work note for light duty for 1 week. Return if not better in 2-3 weeks or sooner for numbness or weakness.",
    vitals: { systolic: 126, diastolic: 78, pulse: 70, respiratoryRate: 14, temperatureF: "98.2", spo2: 99, weightLb: "184.6", heightIn: "70", painScore: 6 },
    dx: [["M5450", "Low back pain, unspecified"], ["S39012A", "Strain of muscle, fascia and tendon of lower back, initial encounter"]],
    px: [["CPT", "99203", 1, [], [1, 2]]],
    claim: {
      status: "DENIED", submittedOn: "2026-11-11", reference: "UHC-26315-889104",
      denial: { on: "2026-11-24", reasonCode: "27", groupCode: "CO", amount: "170.00", payerReason: "Expenses incurred after coverage terminated.", notes: "Coverage ended 10/31 when he changed jobs. Patient says his new employer plan started 11/1; ask for the new card at his next visit and rebill." },
    },
  },
  {
    patient: "peggy", date: "2026-11-18", time: "10:30", visitType: "FOLLOW_UP", reason: "BP recheck after medication change",
    chiefComplaint: "Blood pressure recheck; occasional fluttering in chest.",
    note: "Follow-up after increasing lisinopril to 40 mg. Labs on 9/30: potassium 4.6, creatinine 0.9. Home readings now 124-132/76-82. Reports two short episodes of fluttering in the chest last week, each under a minute, no dizziness or fainting.\n\nExam: heart regular, no murmur. Lungs clear. No edema. ECG: normal sinus rhythm at 72, normal intervals, no ST changes.",
    assessment: "1. Essential hypertension, now at goal.\n2. Palpitations, brief, normal ECG today.",
    plan: "Continue lisinopril 40 mg. Limit caffeine. If palpitations continue, wear a 14-day heart monitor. Return in 3 months.",
    vitals: { systolic: 128, diastolic: 78, pulse: 72, respiratoryRate: 16, temperatureF: "97.9", spo2: 98, weightLb: "160.8", heightIn: "63.5", painScore: 1 },
    dx: [["I10", "Essential (primary) hypertension"], ["R002", "Palpitations"]],
    px: [["CPT", "99213", 1, [], [1, 2]], ["CPT", "93000", 1, [], [2]]],
    claim: { status: "ACKNOWLEDGED", submittedOn: "2026-11-19", reference: "22026323104477" },
  },
  {
    patient: "sofia", date: "2026-11-20", time: "15:30", visitType: "SICK_VISIT", reason: "Sore throat and fever",
    chiefComplaint: "Sore throat and fever since yesterday.",
    note: "8-year-old girl brought by her mother with sore throat and fever to 101.8 F since yesterday. Mild headache and stomach ache. No cough or runny nose. Two classmates had strep last week.\n\nExam: tonsils red and swollen with white exudate. Tender swollen front neck lymph nodes. Ears and lungs normal. Rapid strep test positive.",
    assessment: "Streptococcal pharyngitis, confirmed by rapid test.",
    plan: "Amoxicillin allergy (rash), so cephalexin 20 mg/kg twice daily for 10 days. Fluids, acetaminophen for fever. Home from school until 12 hours after starting antibiotics and fever-free. School note given.",
    vitals: { systolic: 102, diastolic: 64, pulse: 112, respiratoryRate: 20, temperatureF: "101.4", spo2: 98, weightLb: "57.2", heightIn: "50", painScore: 5 },
    dx: [["J020", "Streptococcal pharyngitis"]],
    px: [["CPT", "99213", 1, [], [1]], ["CPT", "87880", 1, ["QW"], [1]]],
    claim: { status: "READY_FOR_REVIEW" },
  },
  {
    patient: "robert", date: "2026-11-24", time: "09:00", visitType: "ANNUAL_WELLNESS", reason: "Annual physical",
    chiefComplaint: "Annual physical.",
    note: "61-year-old man for his yearly physical. Feels well. Walks 3 miles most days. Former smoker (quit 2010, 15 pack-years). Colonoscopy 2021 normal. No family history of early heart disease.\n\nExam: normal general, HEENT, heart, lungs, abdomen, skin and neuro exam.",
    assessment: "1. Routine adult health exam, no abnormal findings.\n2. Prediabetes, last A1c 6.1%.",
    plan: "Fasting labs drawn today (A1c, lipid panel, metabolic panel). Eligible for low-dose CT lung cancer screening; patient will think about it. Shingles vaccine #2 due in January. Return in 1 year, sooner for lab follow-up.",
    vitals: { systolic: 124, diastolic: 80, pulse: 64, respiratoryRate: 14, temperatureF: "98.0", spo2: 98, weightLb: "176.0", heightIn: "68.5", painScore: 0 },
    dx: [["Z0000", "Encounter for general adult medical examination without abnormal findings"], ["R7303", "Prediabetes"]],
    px: [["CPT", "99396", 1, [], [1]], ["CPT", "36415", 1, [], [2]]],
    claim: null, // signed and waiting for the coder
  },
];

/** Coming week (Mon Nov 30 to Thu Dec 3, 2026), Eastern time. */
const UPCOMING = [
  { patient: "aisha", date: "2026-11-30", time: "09:00", minutes: 30, visitType: "FOLLOW_UP", reason: "Review records and headache diary", status: "CONFIRMED" },
  { patient: "marcus", date: "2026-11-30", time: "10:30", minutes: 20, visitType: "FOLLOW_UP", reason: "Back pain follow-up; bring new insurance card" },
  { patient: "daniel", date: "2026-12-01", time: "09:30", minutes: 15, visitType: "TELEHEALTH", reason: "Review lab results" },
  { patient: "peggy", date: "2026-12-02", time: "14:00", minutes: 30, visitType: "FOLLOW_UP", reason: "Palpitations follow-up" },
  { patient: "robert", date: "2026-12-03", time: "11:00", minutes: 15, visitType: "FOLLOW_UP", reason: "Discuss lab results and lung screening" },
];

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Sample data is for development databases only (NODE_ENV=production).");
  const slug = process.env.DEFAULT_PRACTICE_CODE;
  if (!slug) throw new Error("Set DEFAULT_PRACTICE_CODE in backend/.env to the development organization's code.");
  const prisma = new PrismaClient();
  try {
    const org = await prisma.organization.findUnique({ where: { slug } });
    if (!org) throw new Error(`No organization with code "${slug}".`);
    await loadSample(prisma, org, { reset: process.argv.includes("--reset") });
  } finally {
    await prisma.$disconnect();
  }
}

/**
 * Adds the sample to one organization. staff: the doctor, front desk and biller to use, by
 * member ID (defaults: the seed:demo accounts, found by email). currentDates: see useCurrentDates.
 */
async function loadSample(prisma, org, { reset = false, staff, currentDates = false } = {}) {
  if (currentDates) useCurrentDates();
  {
    const orgId = org.id;
    const find = (code, email) => prisma.user.findFirst({ where: { organizationId: orgId, ...(code ? { memberCode: code } : { email }) } });
    const doctorUser = await find(staff?.doctor, "demo.doctor@medsync.test");
    const frontUser = await find(staff?.frontDesk, "demo.reception@medsync.test");
    const billingUser = await find(staff?.biller, "demo.billing@medsync.test");
    if (!doctorUser || !frontUser || !billingUser) throw new Error("Run `npm run seed:demo` first (the sample uses the demo doctor, front desk and biller).");
    const provider = await prisma.provider.findFirst({ where: { organizationId: orgId, userId: doctorUser.id } });
    if (!provider) throw new Error("The demo doctor has no provider record; run `npm run seed:demo`.");

    const emails = PATIENTS.map((patient) => patient.email);
    const existing = await prisma.patient.findMany({ where: { organizationId: orgId, email: { in: emails } }, select: { id: true } });
    if (existing.length && !reset) {
      console.log(`The sample patients are already there. Use ${currentDates ? "--reset-data" : "`npm run seed:sample -- --reset`"} to recreate them.`);
      return;
    }
    if (existing.length) await removeSample(prisma, orgId, existing.map((patient) => patient.id));

    await prisma.$transaction(
      async (tx) => {
        /* Payers and fees: add what's missing, leave the practice's own edits alone. */
        const payerIds = {};
        for (const payer of PAYERS) {
          const row = await tx.payer.upsert({
            where: { organizationId_name: { organizationId: orgId, name: payer.name } },
            update: {},
            create: { organizationId: orgId, ...payer },
          });
          payerIds[payer.name] = row.id;
        }
        const fees = {};
        for (const [codeSystem, code, description, amount] of FEES) {
          const row = await tx.feeScheduleItem.upsert({
            where: { organizationId_codeSystem_code: { organizationId: orgId, codeSystem, code } },
            update: {},
            create: { organizationId: orgId, codeSystem, code, description, amount: D(amount) },
          });
          fees[`${codeSystem}:${code}`] = { amount: row.amount, description: row.description };
        }

        /* Patients and their insurance. */
        const patients = {};
        for (const { key, policy, dateOfBirth, ...fields } of PATIENTS) {
          const patient = await tx.patient.create({ data: { organizationId: orgId, ...fields, dateOfBirth: new Date(`${dateOfBirth}T00:00:00Z`) } });
          const created = await tx.insurancePolicy.create({
            data: {
              organizationId: orgId,
              patientId: patient.id,
              payerName: policy.payer,
              payerId: payerIds[policy.payer],
              planName: policy.planName,
              memberId: policy.memberId,
              groupNumber: policy.groupNumber,
              policyHolder: policy.policyHolder ?? `${fields.firstName} ${fields.lastName}`,
              relationship: policy.relationship,
              effectiveFrom: new Date(`${policy.effectiveFrom}T00:00:00Z`),
              effectiveTo: policy.effectiveTo ? new Date(`${policy.effectiveTo}T00:00:00Z`) : null,
              isPrimary: true,
              eligibilityStatus: policy.effectiveTo ? "INACTIVE" : "VERIFIED_ACTIVE",
            },
          });
          patients[key] = { ...patient, policy: created, payerId: payerIds[policy.payer], payerName: policy.payer };
        }

        /* Past visits: appointment, signed note, vitals, codes, and the claim. */
        for (const visit of VISITS) {
          const patient = patients[visit.patient];
          const startsAt = et(visit.date, visit.time);
          const minutes = visit.visitType === "NEW_PATIENT" || visit.visitType === "ANNUAL_WELLNESS" ? 45 : 30;
          const endsAt = new Date(startsAt.getTime() + minutes * 60_000);
          const at = (offsetMinutes) => new Date(startsAt.getTime() + offsetMinutes * 60_000);
          const appointment = await tx.appointment.create({
            data: {
              organizationId: orgId, patientId: patient.id, providerId: provider.id, createdById: frontUser.id,
              startsAt, endsAt, visitType: visit.visitType, reason: visit.reason, status: "COMPLETED",
              createdAt: new Date(startsAt.getTime() - 9 * 86_400_000),
              confirmedAt: new Date(startsAt.getTime() - 86_400_000), checkedInAt: at(-10), startedAt: at(0), completedAt: at(minutes),
            },
          });
          const signedAt = at(minutes + 40);
          const coded = Boolean(visit.claim);
          const encounter = await tx.encounter.create({
            data: {
              organizationId: orgId, appointmentId: appointment.id, patientId: patient.id, providerId: provider.id,
              serviceAt: startsAt, status: "SIGNED",
              chiefComplaint: visit.chiefComplaint, clinicalNote: visit.note, assessment: visit.assessment, plan: visit.plan,
              signedAt, signedById: doctorUser.id,
              codingStatus: coded ? "CODED" : "READY_FOR_CODING",
              codedAt: coded ? new Date(signedAt.getTime() + 20 * 3_600_000) : null,
              codedById: coded ? billingUser.id : null,
              createdAt: at(-5),
            },
          });
          await tx.encounterDiagnosis.createMany({
            data: visit.dx.map(([code, description], index) => ({ organizationId: orgId, encounterId: encounter.id, codeSystem: "ICD10CM", code, description, sequence: index + 1 })),
          });
          await tx.encounterProcedure.createMany({
            data: visit.px.map(([codeSystem, code, units, modifiers, pointers]) => ({
              organizationId: orgId, encounterId: encounter.id, codeSystem, code, description: fees[`${codeSystem}:${code}`].description,
              units: D(units), modifiers, diagnosisPointers: pointers,
            })),
          });
          await tx.vitalSigns.create({
            data: {
              organizationId: orgId, patientId: patient.id, encounterId: encounter.id, recordedById: doctorUser.id, recordedAt: at(-5),
              ...visit.vitals,
              temperatureF: D(visit.vitals.temperatureF), weightLb: D(visit.vitals.weightLb), heightIn: D(visit.vitals.heightIn),
            },
          });
          if (!visit.claim) continue;

          /* Claim from the coded visit, priced from the fee schedule. */
          const { claimSequence, claimPrefix } = await tx.organization.update({
            where: { id: orgId }, data: { claimSequence: { increment: 1 } }, select: { claimSequence: true, claimPrefix: true },
          });
          const lines = visit.px.map(([codeSystem, code, units, modifiers, pointers], index) => ({
            lineNumber: index + 1,
            serviceCodeSystem: codeSystem,
            serviceCode: code,
            description: fees[`${codeSystem}:${code}`].description,
            units: D(units),
            modifiers,
            placeOfService: visit.visitType === "TELEHEALTH" ? "10" : "11",
            chargeAmount: fees[`${codeSystem}:${code}`].amount.times(units),
            diagnosisCodes: pointers.map((pointer) => visit.dx[pointer - 1][0]),
          }));
          const billed = lines.reduce((total, line) => total.plus(line.chargeAmount), D(0));
          const created = new Date(signedAt.getTime() + 21 * 3_600_000);
          const submittedAt = visit.claim.submittedOn ? et(visit.claim.submittedOn, "11:15") : null;
          const claim = await tx.claim.create({
            data: {
              organizationId: orgId, patientId: patient.id, providerId: provider.id, encounterId: encounter.id,
              insurancePolicyId: patient.policy.id, payerId: patient.payerId, payerName: patient.payerName,
              claimNumber: `${claimPrefix}-${String(claimSequence).padStart(6, "0")}`,
              serviceDate: startsAt, status: visit.claim.status, billedAmount: billed,
              validationIssues: [], validatedAt: created,
              approvedAt: submittedAt, approvedById: submittedAt ? billingUser.id : null,
              submissionMethod: submittedAt ? "CLEARINGHOUSE" : null, submittedAt,
              externalReference: visit.claim.reference ?? null,
              assignedToId: billingUser.id,
              createdAt: created,
              lines: { createMany: { data: lines } },
            },
          });

          // Status history, oldest first.
          const events = [[null, "DRAFT", "SYSTEM", created, { note: "Created from coded encounter" }], ["DRAFT", "READY_FOR_REVIEW", "VALIDATION", created, { note: "Passed claim checks" }]];
          if (submittedAt) {
            events.push(["READY_FOR_REVIEW", "APPROVED", "USER", submittedAt, null]);
            events.push(["APPROVED", "SUBMITTED", "CLEARINGHOUSE", submittedAt, { note: "Sent in 837P batch" }]);
            events.push(["SUBMITTED", "ACKNOWLEDGED", "CLEARINGHOUSE", new Date(submittedAt.getTime() + 26 * 3_600_000), { note: "277CA: accepted by payer" }]);
          }
          const last = events[events.length - 1][1];
          if (visit.claim.status === "IN_ADJUDICATION") {
            events.push([last, "IN_ADJUDICATION", "CLEARINGHOUSE", new Date(submittedAt.getTime() + 6 * 86_400_000), { note: "276/277: claim is in process" }]);
          }
          if (visit.claim.status === "DENIED") {
            events.push([last, "DENIED", "REMITTANCE", et(visit.claim.denial.on, "07:00"), { reasonCode: visit.claim.denial.reasonCode }]);
          }
          if (visit.claim.status === "PAID") {
            events.push([last, "PAID", "PAYMENT", et(visit.claim.remit.on, "08:00"), null]);
          }
          for (const [fromStatus, toStatus, source, createdAt, details] of events) {
            await tx.claimStatusEvent.create({
              data: { organizationId: orgId, claimId: claim.id, fromStatus, toStatus, source, createdAt, externalReference: toStatus === "SUBMITTED" ? visit.claim.reference : null, details: details ?? undefined },
            });
          }

          if (visit.claim.denial) {
            const denial = visit.claim.denial;
            await tx.denial.create({
              data: {
                organizationId: orgId, claimId: claim.id, reasonCode: denial.reasonCode, groupCode: denial.groupCode,
                payerReason: denial.payerReason, deniedAmount: D(denial.amount), notes: denial.notes,
                appealDueAt: new Date(et(denial.on).getTime() + 180 * 86_400_000), recordedById: billingUser.id, assignedToId: billingUser.id,
                createdAt: et(denial.on, "09:30"),
              },
            });
          }

          if (visit.claim.remit) {
            const remit = visit.claim.remit;
            const paidOn = et(remit.on, "08:00");
            await tx.payment.create({
              data: {
                organizationId: orgId, reference: `SAMPLE-ERA-${remit.check.replace(/\D/g, "")}`, payerName: patient.payerName, payerId: patient.payerId,
                paymentDate: paidOn, method: "EFT", status: "POSTED", amount: D(remit.paid), source: "PAYER",
                notes: `${remit.check} (835 remittance)`, postedAt: paidOn, postedById: billingUser.id, createdAt: paidOn,
                allocations: {
                  create: [{
                    claimId: claim.id, amount: D(remit.paid), adjustment: D(remit.adjustment),
                    patientResponsibility: D(remit.patientResponsibility), adjustmentGroup: remit.group, adjustmentReason: remit.reason, createdAt: paidOn,
                  }],
                },
              },
            });
            if (visit.claim.copayPaidAtDesk) {
              const deskOn = et(remit.on, "12:00");
              await tx.payment.create({
                data: {
                  organizationId: orgId, reference: `SAMPLE-COPAY-${claim.claimNumber}`, payerName: `${patient.firstName} ${patient.lastName}`, patientId: patient.id,
                  paymentDate: deskOn, method: "CARD", status: "POSTED", amount: D(visit.claim.copayPaidAtDesk), source: "PATIENT",
                  notes: "Copay collected at check-in", postedAt: deskOn, postedById: billingUser.id, createdAt: deskOn,
                  allocations: { create: [{ claimId: claim.id, amount: D(visit.claim.copayPaidAtDesk), createdAt: deskOn }] },
                },
              });
            }
          }
        }

        /* The coming week. */
        for (const visit of UPCOMING) {
          const startsAt = new Date(et(visit.date, visit.time).getTime() + (shift.upcoming - shift.past) * DAY_MS);
          await tx.appointment.create({
            data: {
              organizationId: orgId, patientId: patients[visit.patient].id, providerId: provider.id, createdById: frontUser.id,
              startsAt, endsAt: new Date(startsAt.getTime() + visit.minutes * 60_000),
              visitType: visit.visitType, reason: visit.reason, status: visit.status ?? "SCHEDULED",
              confirmedAt: visit.status === "CONFIRMED" ? new Date() : null,
            },
          });
        }

        await tx.auditEvent.create({
          data: { organizationId: orgId, actorUserId: doctorUser.id, action: "SAMPLE_DATA_LOADED", entityType: "Organization", entityId: orgId, details: { source: TAG, patients: PATIENTS.length, visits: VISITS.length } },
        });
      },
      { timeout: 300_000, maxWait: 30_000 },
    );

    console.log(`Sample practice added to "${org.name}":`);
    for (const patient of PATIENTS) console.log(`  ${`${patient.firstName} ${patient.lastName}`.padEnd(20)} ${patient.policy.payer}`);
    console.log(`  ${VISITS.length} past visits with vitals and signed notes, ${VISITS.filter((v) => v.claim).length} claims, ${UPCOMING.length} appointments next week.`);
  }
}

/** Deletes the sample patients and everything hanging off them (claims, payments, visits). */
async function removeSample(prisma, orgId, patientIds) {
  await prisma.$transaction(
    async (tx) => {
      const claims = await tx.claim.findMany({ where: { organizationId: orgId, patientId: { in: patientIds } }, select: { id: true } });
      const claimIds = claims.map((claim) => claim.id);
      const allocations = await tx.paymentAllocation.findMany({ where: { organizationId: orgId, claimId: { in: claimIds } }, select: { paymentId: true } });
      const paymentIds = [...new Set(allocations.map((allocation) => allocation.paymentId))];
      await tx.paymentAllocation.deleteMany({ where: { organizationId: orgId, paymentId: { in: paymentIds } } });
      await tx.payment.deleteMany({ where: { organizationId: orgId, id: { in: paymentIds }, reference: { startsWith: "SAMPLE-" } } });
      await tx.denial.deleteMany({ where: { organizationId: orgId, claimId: { in: claimIds } } });
      await tx.claim.deleteMany({ where: { organizationId: orgId, id: { in: claimIds } } });
      // Statements and notices printed from the sample balances go with them.
      await tx.patientStatement.deleteMany({ where: { organizationId: orgId, patientId: { in: patientIds } } });
      // Intake forms sent automatically when a visit was booked for a sample patient.
      await tx.formSubmission.deleteMany({ where: { organizationId: orgId, patientId: { in: patientIds } } });
      await tx.vitalSigns.deleteMany({ where: { organizationId: orgId, patientId: { in: patientIds } } });
      await tx.encounter.deleteMany({ where: { organizationId: orgId, patientId: { in: patientIds } } });
      await tx.appointment.deleteMany({ where: { organizationId: orgId, patientId: { in: patientIds } } });
      await tx.insurancePolicy.deleteMany({ where: { organizationId: orgId, patientId: { in: patientIds } } });
      await tx.patient.deleteMany({ where: { organizationId: orgId, id: { in: patientIds } } });
    },
    { timeout: 300_000, maxWait: 30_000 },
  );
  console.log("Removed the previous sample.");
}

module.exports = { loadSample };

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message ?? error);
    process.exit(1);
  });
}
