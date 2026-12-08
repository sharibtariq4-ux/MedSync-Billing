/**
 * Fills one sandbox hospital with a fictional Pakistani practice, so every portal has something
 * believable to show: three doctors, two front desk staff, two billers, an administrator, thirteen
 * patients with insurance, past visits with signed notes, claims at every stage, insurance and
 * patient payments, statements, a payment plan, upcoming appointments, today's waiting queue,
 * group sessions, the waitlist, follow-ups, tasks, prior authorizations, messages and leave requests.
 *
 *   node --env-file=.env scripts/seed-pakistan-demo.cjs --hospital MEDSYNC-974            preview only
 *   node --env-file=.env scripts/seed-pakistan-demo.cjs --hospital MEDSYNC-974 --apply    do it
 *   (npm run seed:pk-demo -- --hospital MEDSYNC-974 [--apply])
 *
 * Options:
 *   --name "..."     also rename the hospital
 *   --production     needed as well when NODE_ENV=production (only after the owner has approved
 *                    the preview for that database)
 *
 * What it changes, all inside the one hospital and in one transaction (all or nothing):
 * 1. Clears the hospital's records: patients and everything about them, appointments, visits,
 *    claims, payments, statements, payers, fees, products, tasks, group sessions, leave and
 *    timesheets. Hospital setup (locations, rooms, templates, rules, settings) stays.
 * 2. Keeps every real person untouched: accounts whose email is not a test address
 *    (@medsync.test, @example.com), and charts that belong to them. It stops if any record
 *    to be cleared belongs to a kept chart.
 * 3. Retires leftover test accounts (@medsync.test that are not demo accounts): they are marked
 *    removed and signed out, not deleted, so the audit trail keeps their names.
 * 4. Switches the hospital to Pakistani rupees and Pakistan time (Asia/Karachi).
 * 5. Resets the demo accounts (password Demo-Password-123) and adds the demo data.
 *
 * Every person, address, phone number, member ID and insurer here is made up. Patient emails use
 * example.com, which never delivers, and no patient is opted in to text messages.
 * Refuses unless the hospital is a sandbox (demo data only). The public demo hospital has its own
 * script (seed-public-demo.cjs).
 */
const { PrismaClient, Prisma, UserRole, UserStatus } = require("@prisma/client");
const { hash } = require("bcryptjs");

const D = (value) => new Prisma.Decimal(value);
const DEMO_PASSWORD = "Demo-Password-123";
const ZONE = "Asia/Karachi";
const TAG = "pakistan-demo";
const TEST_DOMAINS = ["medsync.test", "example.com", "example.org", "example.net"];
const isTestEmail = (email) => Boolean(email) && TEST_DOMAINS.includes(String(email).split("@")[1]?.toLowerCase());

/* ---------- Dates: everything is placed around today, in Pakistan time (UTC+5, no daylight saving). ---------- */

const todayPk = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
function addDays(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const isSunday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
/** A working day (Monday to Saturday) `days` from today; Sundays move away from today. */
function workday(days) {
  let date = addDays(todayPk, days);
  if (days !== 0 && isSunday(date)) date = addDays(date, days < 0 ? -1 : 1);
  return date;
}
/** Pakistan wall clock → Date. */
const pk = (date, time = "09:00") => new Date(`${date}T${time}:00+05:00`);
const dayStart = (date) => new Date(`${date}T00:00:00Z`);

/* ---------- The practice ---------- */

const HOURS = [{ start: "09:00", end: "17:00" }];
const WEEK = { monday: HOURS, tuesday: HOURS, wednesday: HOURS, thursday: HOURS, friday: HOURS, saturday: [{ start: "09:00", end: "13:00" }] };

const STAFF = [
  { key: "admin", role: UserRole.ADMIN, code: "ADM-9001", email: "demo.admin@medsync.test", firstName: "Nadia", lastName: "Rehman", jobTitle: "Hospital Administrator" },
  { key: "ahmed", role: UserRole.DOCTOR, code: "DOC-9001", email: "demo.doctor@medsync.test", firstName: "Ahmed", lastName: "Raza", jobTitle: "Family Physician", provider: { specialty: "Family Medicine", qualifications: "MBBS, FCPS (Family Medicine)", experienceYears: 12 } },
  { key: "sadia", role: UserRole.DOCTOR, code: "DOC-9002", email: "demo.doctor2@medsync.test", firstName: "Sadia", lastName: "Karim", jobTitle: "Consultant Physician", provider: { specialty: "Internal Medicine", qualifications: "MBBS, FCPS (Medicine)", experienceYears: 15 } },
  { key: "faisal", role: UserRole.DOCTOR, code: "DOC-9003", email: "demo.doctor3@medsync.test", firstName: "Faisal", lastName: "Nawaz", jobTitle: "Orthopaedic Surgeon", provider: { specialty: "Orthopaedics", qualifications: "MBBS, FCPS (Orthopaedics)", experienceYears: 10 } },
  { key: "saad", role: UserRole.BILLING_SPECIALIST, code: "BILL-9001", email: "demo.billing@medsync.test", firstName: "Saad", lastName: "Hassan", jobTitle: "Billing Specialist" },
  { key: "amna", role: UserRole.BILLING_SPECIALIST, code: "BILL-9002", email: "demo.billing2@medsync.test", firstName: "Amna", lastName: "Farooq", jobTitle: "Billing Specialist" },
  { key: "mehwish", role: UserRole.RECEPTIONIST, code: "REC-9001", email: "demo.reception@medsync.test", firstName: "Mehwish", lastName: "Akhtar", jobTitle: "Front Desk" },
  { key: "imranS", role: UserRole.RECEPTIONIST, code: "REC-9002", email: "demo.reception2@medsync.test", firstName: "Imran", lastName: "Saleem", jobTitle: "Front Desk" },
  { key: "hira", role: UserRole.PATIENT, code: "PAT-9001", email: "demo.patient@medsync.test", firstName: "Hira", lastName: "Shahid", jobTitle: null },
];

/** Fictional insurers. */
const PAYERS = [
  { key: "indus", name: "Indus Health Takaful", type: "COMMERCIAL", payerCode: "IHT01", phone: "+92 21 0000 4410", timelyFilingDays: 90, claimsAddress: "Plot 7, Shahrah-e-Faisal, Karachi 75350" },
  { key: "margalla", name: "Margalla General Insurance", type: "COMMERCIAL", payerCode: "MGI02", phone: "+92 51 0000 2210", timelyFilingDays: 60, claimsAddress: "Office 4, Jinnah Avenue, Blue Area, Islamabad 44000" },
  { key: "ravi", name: "Ravi Life & Health Assurance", type: "COMMERCIAL", payerCode: "RLH03", phone: "+92 42 0000 7730", timelyFilingDays: 120, claimsAddress: "22 Main Boulevard, Gulberg III, Lahore 54660" },
  { key: "fehf", name: "Federal Employees Health Fund", type: "OTHER_GOVERNMENT", payerCode: "FEHF4", phone: "+92 51 0000 9100", timelyFilingDays: 180, claimsAddress: "Block C, Sector G-5/2, Islamabad 44000" },
];

/** Hospital charges in rupees. */
const FEES = [
  ["CPT", "99203", "New patient consultation", "3500.00"],
  ["CPT", "99204", "New patient consultation, detailed", "5000.00"],
  ["CPT", "99213", "Follow-up consultation", "2500.00"],
  ["CPT", "99214", "Follow-up consultation, detailed", "3500.00"],
  ["CPT", "99396", "Annual health check, age 40-64", "8000.00"],
  ["CPT", "93000", "ECG with report", "1500.00"],
  ["CPT", "83036", "HbA1c test", "2200.00"],
  ["CPT", "87880", "Rapid strep test", "1200.00"],
  ["CPT", "36415", "Blood sample collection", "300.00"],
  ["CPT", "85025", "Complete blood count (CBC)", "900.00"],
  ["CPT", "80061", "Lipid profile", "2500.00"],
  ["CPT", "84443", "Thyroid test (TSH)", "1800.00"],
  ["CPT", "73610", "X-ray ankle, 3 views", "2000.00"],
  ["CPT", "73562", "X-ray knee, 3 views", "2000.00"],
  ["CPT", "20610", "Knee joint injection", "6000.00"],
  ["CPT", "94010", "Spirometry (lung function test)", "3000.00"],
];

const PATIENTS = [
  { key: "hira", account: true, firstName: "Hira", lastName: "Shahid", dateOfBirth: "1993-04-18", sex: "Female", phone: "+92 300 0000101", email: "demo.patient@medsync.test",
    address: "House 21, Block C, Model Town", city: "Lahore", region: "Punjab", postalCode: "54700", emergencyContactName: "Shahid Mahmood", emergencyContactRelationship: "Father", emergencyContactPhone: "+92 300 0000102",
    medicalHistory: "Iron deficiency anaemia (2024). Seasonal allergic rhinitis.", allergies: "No known drug allergies", medications: "Ferrous sulphate 200 mg daily; Loratadine 10 mg as needed", referralSource: "Online search",
    policy: { payer: "indus", planName: "Indus Family Care Gold", memberId: "IHT-4471-0921", groupNumber: "LHR-2210", effectiveFrom: "2024-01-01", eligibility: "VERIFIED_ACTIVE" } },
  { key: "imran", firstName: "Muhammad Imran", lastName: "Qureshi", dateOfBirth: "1962-08-03", sex: "Male", phone: "+92 301 0000203", email: "imran.qureshi@example.com",
    address: "House 5, Street 12, Gulberg III", city: "Lahore", region: "Punjab", postalCode: "54660", emergencyContactName: "Farah Imran", emergencyContactRelationship: "Spouse", emergencyContactPhone: "+92 301 0000204",
    medicalHistory: "Type 2 diabetes (2015). Hypertension (2017). Non-smoker.", allergies: "Penicillin (rash)", medications: "Metformin 1000 mg twice daily; Amlodipine 5 mg daily; Sitagliptin 50 mg daily", referralSource: "Doctor referral", referralDetail: "Dr. Kamran Butt (cardiology)",
    policy: { payer: "indus", planName: "Indus Corporate Silver", memberId: "IHT-1180-5532", groupNumber: "CORP-0457", effectiveFrom: "2022-07-01", eligibility: "VERIFIED_ACTIVE" } },
  { key: "ayesha", firstName: "Ayesha", lastName: "Siddiqui", dateOfBirth: "1990-12-09", sex: "Female", phone: "+92 321 0000305", email: "ayesha.siddiqui@example.com",
    address: "Flat 3B, Sea View Apartments, Clifton Block 2", city: "Karachi", region: "Sindh", postalCode: "75600", emergencyContactName: "Omar Siddiqui", emergencyContactRelationship: "Brother", emergencyContactPhone: "+92 321 0000306",
    medicalHistory: "Asthma since childhood. Allergic to dust.", allergies: "Aspirin (wheezing)", medications: "Salbutamol inhaler as needed; Budesonide-formoterol inhaler twice daily", referralSource: "Friend or family",
    policy: { payer: "margalla", planName: "Margalla Health Plus", memberId: "MGI-77-302195", groupNumber: "KHI-118", effectiveFrom: "2023-03-01", eligibility: "VERIFIED_ACTIVE" } },
  { key: "bilal", firstName: "Bilal Ahmed", lastName: "Khan", dateOfBirth: "1985-06-21", sex: "Male", phone: "+92 333 0000407", email: "bilal.khan@example.com",
    address: "House 48, Street 9, F-10/2", city: "Islamabad", region: "Islamabad Capital Territory", postalCode: "44000", emergencyContactName: "Sana Bilal", emergencyContactRelationship: "Spouse", emergencyContactPhone: "+92 333 0000408",
    medicalHistory: "No chronic conditions. Desk job, long hours sitting.", allergies: "No known drug allergies", medications: "None", referralSource: "Insurance directory",
    policy: { payer: "margalla", planName: "Margalla Employee Shield", memberId: "MGI-55-118204", groupNumber: "ISB-560", effectiveFrom: "2023-01-01", endedDaysAgo: 40, eligibility: "INACTIVE" } },
  { key: "fatima", firstName: "Fatima Zahra", lastName: "Malik", dateOfBirth: "1996-02-14", sex: "Female", phone: "+92 345 0000509", email: "fatima.malik@example.com",
    address: "House 112, Satellite Town, Block D", city: "Rawalpindi", region: "Punjab", postalCode: "46300", emergencyContactName: "Zahid Malik", emergencyContactRelationship: "Father", emergencyContactPhone: "+92 345 0000510",
    medicalHistory: "Hypothyroidism (2022).", allergies: "No known drug allergies", medications: "Levothyroxine 75 mcg daily", referralSource: "Online search",
    policy: { payer: "ravi", planName: "Ravi Care Standard", memberId: "RLH-300-44871", groupNumber: null, effectiveFrom: "2024-05-01", eligibility: "VERIFIED_ACTIVE" } },
  { key: "hamza", firstName: "Hamza", lastName: "Tariq", dateOfBirth: "2015-09-27", sex: "Male", phone: "+92 302 0000611", email: "tariq.mehmood@example.com",
    address: "House 9, Street 4, Phase 5, DHA", city: "Lahore", region: "Punjab", postalCode: "54792", emergencyContactName: "Tariq Mehmood", emergencyContactRelationship: "Father", emergencyContactPhone: "+92 302 0000611",
    medicalHistory: "Recurrent tonsillitis. Vaccinations up to date.", allergies: "No known drug allergies", medications: "None", referralSource: "Friend or family",
    policy: { payer: "fehf", planName: "FEHF Family Cover", memberId: "FEHF-9021-3346", groupNumber: "BPS-17", policyHolder: "Tariq Mehmood", relationship: "Child", effectiveFrom: "2020-01-01", eligibility: "VERIFIED_ACTIVE" } },
  { key: "zainab", firstName: "Zainab", lastName: "Hussain", dateOfBirth: "1958-01-30", sex: "Female", phone: "+92 306 0000713", email: "zainab.hussain@example.com",
    address: "House 31, Officers Colony, Multan Cantt", city: "Multan", region: "Punjab", postalCode: "60000", emergencyContactName: "Ali Hussain", emergencyContactRelationship: "Son", emergencyContactPhone: "+92 306 0000714",
    medicalHistory: "Osteoarthritis of both knees, right worse. Hypertension (2010).", allergies: "Sulfa drugs (rash)", medications: "Paracetamol 1 g as needed; Losartan 50 mg daily; Glucosamine daily", referralSource: "Doctor referral", referralDetail: "Dr. Naveed Anjum (Multan)",
    policy: { payer: "ravi", planName: "Ravi Senior Care", memberId: "RLH-100-20915", groupNumber: null, effectiveFrom: "2021-02-01", eligibility: "VERIFIED_ACTIVE" } },
  { key: "usman", firstName: "Usman Ghani", lastName: "Chaudhry", dateOfBirth: "1978-11-11", sex: "Male", phone: "+92 300 0000815", email: "usman.chaudhry@example.com",
    address: "House 77, Madina Town, Susan Road", city: "Faisalabad", region: "Punjab", postalCode: "38000", emergencyContactName: "Rukhsana Usman", emergencyContactRelationship: "Spouse", emergencyContactPhone: "+92 300 0000816",
    medicalHistory: "Newly found high blood sugar at a work health camp. Smoker, 10 cigarettes a day.", allergies: "No known drug allergies", medications: "None", referralSource: "Walk-in",
    policy: null },
  { key: "sana", firstName: "Sana", lastName: "Iqbal Butt", dateOfBirth: "1988-07-05", sex: "Female", phone: "+92 331 0000917", email: "sana.butt@example.com",
    address: "House 15, Paris Road", city: "Sialkot", region: "Punjab", postalCode: "51310", emergencyContactName: "Iqbal Butt", emergencyContactRelationship: "Father", emergencyContactPhone: "+92 331 0000918",
    medicalHistory: "Migraine since age 20, worse with poor sleep.", allergies: "No known drug allergies", medications: "Naproxen 500 mg as needed", referralSource: "Online search",
    policy: { payer: "ravi", planName: "Ravi Care Standard", memberId: "RLH-300-51302", groupNumber: null, effectiveFrom: "2025-01-01", eligibility: "NOT_CHECKED" } },
  { key: "ali", firstName: "Ali Raza", lastName: "Shah", dateOfBirth: "1999-03-16", sex: "Male", phone: "+92 315 0001019", email: "ali.shah@example.com",
    address: "House 6, Street 3, Phase 3, Hayatabad", city: "Peshawar", region: "Khyber Pakhtunkhwa", postalCode: "25100", emergencyContactName: "Raza Shah", emergencyContactRelationship: "Father", emergencyContactPhone: "+92 315 0001020",
    medicalHistory: "Plays club cricket. No chronic conditions.", allergies: "No known drug allergies", medications: "None", referralSource: "Friend or family",
    policy: { payer: "margalla", planName: "Margalla Health Plus", memberId: "MGI-77-40991", groupNumber: "PSH-221", effectiveFrom: "2025-08-01", eligibility: "INFORMATION_REQUIRED" } },
  { key: "rabia", firstName: "Rabia", lastName: "Anwar", dateOfBirth: "1972-10-22", sex: "Female", phone: "+92 322 0001121", email: "rabia.anwar@example.com",
    address: "House A-14, Block 13-D, Gulshan-e-Iqbal", city: "Karachi", region: "Sindh", postalCode: "75300", emergencyContactName: "Anwar Ali", emergencyContactRelationship: "Spouse", emergencyContactPhone: "+92 322 0001122",
    medicalHistory: "Hypertension (2016). High cholesterol.", allergies: "No known drug allergies", medications: "Amlodipine 10 mg daily; Rosuvastatin 10 mg nightly", referralSource: "Insurance directory",
    policy: { payer: "indus", planName: "Indus Family Care Gold", memberId: "IHT-4471-3388", groupNumber: "KHI-2210", effectiveFrom: "2023-09-01", eligibility: "VERIFIED_ACTIVE" } },
  { key: "kashif", firstName: "Kashif Mehmood", lastName: "Awan", dateOfBirth: "1968-04-02", sex: "Male", phone: "+92 334 0001223", email: "kashif.awan@example.com",
    address: "House 210, Street 40, G-9/4", city: "Islamabad", region: "Islamabad Capital Territory", postalCode: "44090", emergencyContactName: "Nabila Kashif", emergencyContactRelationship: "Spouse", emergencyContactPhone: "+92 334 0001224",
    medicalHistory: "COPD. Former smoker, quit 2019 (30 pack-years).", allergies: "No known drug allergies", medications: "Tiotropium inhaler daily; Salbutamol inhaler as needed", referralSource: "Doctor referral",
    policy: { payer: "fehf", planName: "FEHF Employee Cover", memberId: "FEHF-4410-1187", groupNumber: "BPS-19", effectiveFrom: "2018-06-01", eligibility: "VERIFIED_ACTIVE" } },
  { key: "maryam", firstName: "Maryam", lastName: "Noor", dateOfBirth: "2001-05-28", sex: "Female", phone: "+92 309 0001325", email: "maryam.noor@example.com",
    address: "House 66, Block R-1, Johar Town", city: "Lahore", region: "Punjab", postalCode: "54782", emergencyContactName: "Noor Ahmed", emergencyContactRelationship: "Father", emergencyContactPhone: "+92 309 0001326",
    medicalHistory: "Anxiety during exams. Poor sleep.", allergies: "No known drug allergies", medications: "None", referralSource: "Online search",
    policy: { payer: "indus", planName: "Indus Student Care", memberId: "IHT-6602-7710", groupNumber: "UNI-08", effectiveFrom: "2025-09-01", eligibility: "VERIFIED_ACTIVE" } },
];

/**
 * Past visits. dx: [code without dot, description]; px: [code, units, pointers]. claim: how far billing
 * got. remit: the insurer's payment (paid + adjustment + patientShare = billed). desk: what the patient
 * paid at the desk. batch: remits with the same batch arrive as one bank transfer.
 */
const VISITS = [
  { key: "v1", patient: "imran", doctor: "ahmed", daysAgo: 62, time: "10:00", visitType: "FOLLOW_UP", reason: "Diabetes and blood pressure review",
    chief: "Routine diabetes and blood pressure check.", note: "63-year-old man with type 2 diabetes and hypertension. Home sugars 140-180 fasting. Takes medicines regularly. No chest pain, breathlessness or foot problems. Walks 20 minutes after dinner.\n\nExam: BP 146/90. Heart and lungs normal. Feet: sensation normal, pulses felt, no ulcers.",
    assessment: "1. Type 2 diabetes, not at target. HbA1c 8.2% today.\n2. Hypertension, above target.", plan: "Add sitagliptin 50 mg daily. Low-salt, low-sugar diet reviewed. Eye check due. Recheck in 2 months.",
    vitals: { systolic: 146, diastolic: 90, pulse: 80, respiratoryRate: 16, temperatureF: "98.2", spo2: 97, weightLb: "189.6", heightIn: "67", painScore: 0 },
    dx: [["E119", "Type 2 diabetes mellitus without complications"], ["I10", "Essential (primary) hypertension"]], px: [["99214", 1, [1, 2]], ["83036", 1, [1]], ["36415", 1, [1]]],
    claim: { status: "PAID", submittedAfter: 1, reference: "IHT-CLM-260914-0031", remit: { after: 14, paid: "4800.00", adjustment: "600.00", patientShare: "600.00", ref: "IBFT 700145533" }, desk: { amount: "600.00", method: "CASH", after: 0 } } },
  { key: "v2", patient: "ayesha", doctor: "sadia", daysAgo: 55, time: "11:30", visitType: "SICK_VISIT", reason: "Wheezing and cough for 4 days",
    chief: "Wheezing and night cough for 4 days.", note: "34-year-old woman with asthma. Cough and wheeze for 4 days after a dust storm. Using salbutamol 4-5 times a day. No fever.\n\nExam: mild expiratory wheeze both sides. SpO2 96%. Spirometry: FEV1 72% predicted, improves 15% after salbutamol.",
    assessment: "Asthma flare, moderate, triggered by dust.", plan: "Prednisolone 30 mg daily for 5 days. Continue preventer inhaler, check technique. Mask outdoors on dusty days. Review in 2 weeks.",
    vitals: { systolic: 118, diastolic: 76, pulse: 92, respiratoryRate: 20, temperatureF: "98.6", spo2: 96, weightLb: "132.0", heightIn: "64", painScore: 2 },
    dx: [["J4541", "Moderate persistent asthma with (acute) exacerbation"]], px: [["99213", 1, [1]], ["94010", 1, [1]]],
    claim: { status: "PAID", submittedAfter: 1, reference: "MGI-26-118042", remit: { after: 16, paid: "4400.00", adjustment: "550.00", patientShare: "550.00", ref: "IBFT 811920017" } } },
  { key: "v3", patient: "hira", doctor: "ahmed", daysAgo: 48, time: "12:00", visitType: "NEW_PATIENT", reason: "New patient, tiredness",
    chief: "Feeling tired for 2 months.", note: "33-year-old woman new to the hospital. Tired for 2 months, heavy periods. Eats little red meat. No weight loss or fever.\n\nExam: mild pallor. Heart and lungs normal. CBC today: Hb 10.4 g/dL, low MCV.",
    assessment: "Iron deficiency anaemia, mild.", plan: "Ferrous sulphate 200 mg daily with orange juice. Diet advice. Repeat CBC in 6 weeks. Gynaecology referral if periods stay heavy.",
    vitals: { systolic: 110, diastolic: 70, pulse: 84, respiratoryRate: 14, temperatureF: "98.4", spo2: 99, weightLb: "121.0", heightIn: "63", painScore: 0 },
    dx: [["D509", "Iron deficiency anemia, unspecified"]], px: [["99204", 1, [1]], ["85025", 1, [1]], ["36415", 1, [1]]],
    claim: { status: "PAID", submittedAfter: 1, reference: "IHT-CLM-261002-0108", remit: { atDaysAgo: 8, paid: "4960.00", adjustment: "620.00", patientShare: "620.00", ref: "IBFT 700198820", batch: "indus-bulk" } } },
  { key: "v4", patient: "zainab", doctor: "faisal", daysAgo: 41, time: "10:30", visitType: "NEW_PATIENT", reason: "Knee pain, both knees",
    chief: "Pain in both knees for 3 years, right worse.", note: "68-year-old woman with knee pain, worse on stairs and after prayer. Stiff for 15 minutes in the morning. No swelling or fever.\n\nExam: crepitus both knees, right medial joint line tender, no effusion. X-ray: medial joint space narrowing, right more than left.",
    assessment: "Osteoarthritis of both knees, right worse.", plan: "Physiotherapy exercises. Weight loss advice. Paracetamol regularly. Consider steroid injection to the right knee if no better in 4 weeks.",
    vitals: { systolic: 138, diastolic: 84, pulse: 74, respiratoryRate: 16, temperatureF: "98.0", spo2: 97, weightLb: "167.0", heightIn: "61", painScore: 6 },
    dx: [["M170", "Bilateral primary osteoarthritis of knee"]], px: [["99204", 1, [1]], ["73562", 1, [1]]],
    claim: { status: "PARTIALLY_PAID", submittedAfter: 2, reference: "RLH-2026-334410", remit: { after: 18, paid: "3500.00", adjustment: "700.00", patientShare: "2800.00", ref: "IBFT 552013877", group: "PR", reason: "1" } } },
  { key: "v5", patient: "kashif", doctor: "sadia", daysAgo: 35, time: "09:30", visitType: "FOLLOW_UP", reason: "COPD review",
    chief: "Breathing review; more breathless in the cold.", note: "58-year-old man with COPD. More breathless climbing stairs this month. No fever or change in sputum. Uses inhalers daily.\n\nExam: reduced air entry at bases, no crackles. Spirometry: FEV1 58% predicted, similar to last year.",
    assessment: "COPD, stable, moderate.", plan: "Continue tiotropium. Pulmonary rehab exercises. Flu vaccine due. Review in 3 months.",
    vitals: { systolic: 132, diastolic: 82, pulse: 86, respiratoryRate: 18, temperatureF: "98.4", spo2: 94, weightLb: "176.0", heightIn: "69", painScore: 0 },
    dx: [["J449", "Chronic obstructive pulmonary disease, unspecified"]], px: [["99214", 1, [1]], ["94010", 1, [1]]],
    claim: { status: "PAID", submittedAfter: 1, reference: "FEHF-26-77120", remit: { after: 20, paid: "5200.00", adjustment: "650.00", patientShare: "650.00", ref: "IBFT 900033412" }, desk: { amount: "650.00", method: "CARD", after: 21 } } },
  { key: "v6", patient: "bilal", doctor: "faisal", daysAgo: 30, time: "16:00", visitType: "SICK_VISIT", reason: "Low back pain",
    chief: "Low back pain for 1 week.", note: "40-year-old man with low back pain after lifting a water cooler. No leg pain, numbness or bladder change.\n\nExam: lumbar muscles tender, straight-leg raise negative, strength and reflexes normal.",
    assessment: "Acute low back strain without sciatica.", plan: "Naproxen 500 mg twice daily with food for 7 days. Heat and gentle stretching. Back exercise sheet given.",
    vitals: { systolic: 124, diastolic: 80, pulse: 72, respiratoryRate: 14, temperatureF: "98.2", spo2: 99, weightLb: "181.0", heightIn: "70", painScore: 6 },
    dx: [["S39012A", "Strain of muscle, fascia and tendon of lower back, initial encounter"]], px: [["99203", 1, [1]]],
    claim: { status: "DENIED", submittedAfter: 1, reference: "MGI-26-120117", denial: { after: 12, reasonCode: "27", groupCode: "CO", amount: "3500.00", payerReason: "Expenses incurred after coverage terminated.", notes: "His employer plan ended when he changed jobs. Ask for the new insurance card at his next visit and send the claim to the new insurer." } } },
  { key: "v7", patient: "fatima", doctor: "sadia", daysAgo: 26, time: "14:00", visitType: "FOLLOW_UP", reason: "Thyroid follow-up",
    chief: "Thyroid medicine review.", note: "30-year-old woman with hypothyroidism on levothyroxine 75 mcg. Feels well, energy better. TSH today pending.\n\nExam: no goitre. Pulse regular.",
    assessment: "Hypothyroidism, clinically controlled.", plan: "Continue levothyroxine 75 mcg. Will adjust dose if TSH is out of range.",
    vitals: { systolic: 112, diastolic: 72, pulse: 70, respiratoryRate: 14, temperatureF: "98.4", spo2: 99, weightLb: "128.0", heightIn: "62", painScore: 0 },
    dx: [["E039", "Hypothyroidism, unspecified"]], px: [["99213", 1, [1]], ["84443", 1, [1]]],
    claim: { status: "IN_ADJUDICATION", submittedAfter: 1, reference: "RLH-2026-338892" } },
  { key: "v8", patient: "rabia", doctor: "ahmed", daysAgo: 21, time: "11:00", visitType: "FOLLOW_UP", reason: "Blood pressure and cholesterol",
    chief: "Blood pressure and cholesterol follow-up.", note: "54-year-old woman with hypertension and high cholesterol. Home BP 130-138/80-86. No side effects from rosuvastatin.\n\nExam: BP 134/84. Heart normal. Lipid profile drawn.",
    assessment: "1. Hypertension, near target.\n2. High cholesterol, on statin.", plan: "Continue current medicines. Walk 30 minutes daily. Review lipids at next visit.",
    vitals: { systolic: 134, diastolic: 84, pulse: 76, respiratoryRate: 16, temperatureF: "98.1", spo2: 98, weightLb: "158.0", heightIn: "62", painScore: 0 },
    dx: [["I10", "Essential (primary) hypertension"], ["E785", "Hyperlipidemia, unspecified"]], px: [["99214", 1, [1, 2]], ["80061", 1, [2]], ["36415", 1, [2]]],
    claim: { status: "PAID", submittedAfter: 1, reference: "IHT-CLM-261029-0217", remit: { atDaysAgo: 8, paid: "5040.00", adjustment: "630.00", patientShare: "630.00", ref: "IBFT 700198820", batch: "indus-bulk" }, desk: { amount: "630.00", method: "CASH", atDaysAgo: 0 } } },
  { key: "v9", patient: "hamza", doctor: "sadia", daysAgo: 14, time: "17:00", visitType: "SICK_VISIT", reason: "Sore throat and fever",
    chief: "Sore throat and fever since yesterday.", note: "11-year-old boy brought by his father. Fever 101 F, painful swallowing. No cough.\n\nExam: red swollen tonsils with white patches, tender neck glands. Rapid strep test positive.",
    assessment: "Streptococcal tonsillitis.", plan: "Amoxicillin for 10 days. Paracetamol for fever, plenty of fluids. Home from school for 2 days.",
    vitals: { systolic: 104, diastolic: 66, pulse: 110, respiratoryRate: 20, temperatureF: "101.0", spo2: 98, weightLb: "79.0", heightIn: "56", painScore: 5 },
    dx: [["J020", "Streptococcal pharyngitis"]], px: [["99213", 1, [1]], ["87880", 1, [1]]],
    claim: { status: "ACKNOWLEDGED", submittedAfter: 1, reference: "FEHF-26-80344", pendingRemit: { paid: "2960.00", adjustment: "370.00", patientShare: "370.00", ref: "IBFT 900051208" } } },
  { key: "v10", patient: "ali", doctor: "faisal", daysAgo: 12, time: "18:00", visitType: "SICK_VISIT", reason: "Ankle injury at cricket",
    chief: "Twisted right ankle while fielding.", note: "26-year-old man twisted his right ankle 1 day ago. Can walk with pain. Swelling on the outer side.\n\nExam: swelling and tenderness over the lateral ligament, no bone tenderness at the malleoli. X-ray: no fracture.",
    assessment: "Sprain of the right ankle, lateral ligament.", plan: "Rest, ice, compression bandage, elevation. Ibuprofen for 5 days. Physiotherapy referral. Return to cricket in 3-4 weeks.",
    vitals: { systolic: 120, diastolic: 76, pulse: 74, respiratoryRate: 14, temperatureF: "98.4", spo2: 99, weightLb: "154.0", heightIn: "69", painScore: 5 },
    dx: [["S93401A", "Sprain of unspecified ligament of right ankle, initial encounter"]], px: [["99203", 1, [1]], ["73610", 1, [1]]],
    claim: { status: "REJECTED", submittedAfter: 1, reference: "MGI-26-121560", rejection: "Rejected by the clearinghouse: subscriber ID not found. Check the member ID on the insurance card (MGI-77-40991) and send again." } },
  { key: "v11", patient: "sana", doctor: "ahmed", daysAgo: 9, time: "15:00", visitType: "NEW_PATIENT", reason: "Headaches",
    chief: "Headaches twice a week for 3 months.", note: "38-year-old woman with throbbing one-sided headaches, light sensitivity, nausea. Worse with poor sleep. No warning signs.\n\nExam: normal neurological exam, normal fundi.",
    assessment: "Migraine without aura.", plan: "Headache diary. Sleep routine. Sumatriptan 50 mg at onset. Propranolol if more than 4 attacks a month.",
    vitals: { systolic: 116, diastolic: 74, pulse: 72, respiratoryRate: 14, temperatureF: "98.4", spo2: 99, weightLb: "136.0", heightIn: "63", painScore: 3 },
    dx: [["G43009", "Migraine without aura, not intractable, without status migrainosus"]], px: [["99204", 1, [1]]],
    claim: { status: "SUBMITTED", submittedAfter: 1, reference: "RLH-2026-341007" } },
  { key: "v12", patient: "maryam", doctor: "sadia", daysAgo: 6, time: "10:00", visitType: "NEW_PATIENT", reason: "Anxiety and poor sleep",
    chief: "Feeling anxious before exams, poor sleep.", note: "25-year-old university student. Worry, fast heartbeat and poor sleep for 2 months before final exams. No low mood or self-harm thoughts.\n\nExam: anxious but well. Thyroid normal. GAD-7 score 11.",
    assessment: "Generalized anxiety, moderate.", plan: "Counselling referral (university service). Breathing exercises and sleep routine. Review in 4 weeks; consider medicine if no better.",
    vitals: { systolic: 118, diastolic: 74, pulse: 96, respiratoryRate: 16, temperatureF: "98.6", spo2: 99, weightLb: "117.0", heightIn: "62", painScore: 0 },
    dx: [["F411", "Generalized anxiety disorder"]], px: [["99204", 1, [1]]],
    claim: { status: "APPROVED" } },
  { key: "v13", patient: "imran", doctor: "ahmed", daysAgo: 4, time: "10:00", visitType: "FOLLOW_UP", reason: "Diabetes recheck",
    chief: "Diabetes recheck after adding sitagliptin.", note: "Fasting sugars now 120-140. No low sugars. BP at home 128-134/80.\n\nExam: BP 132/82. Feet normal.",
    assessment: "1. Type 2 diabetes, improving. HbA1c 7.4% today (was 8.2%).\n2. Hypertension, at target.", plan: "Continue current medicines. Repeat HbA1c in 3 months. Eye check booked.",
    vitals: { systolic: 132, diastolic: 82, pulse: 76, respiratoryRate: 16, temperatureF: "98.2", spo2: 98, weightLb: "185.0", heightIn: "67", painScore: 0 },
    dx: [["E119", "Type 2 diabetes mellitus without complications"], ["I10", "Essential (primary) hypertension"]], px: [["99213", 1, [1, 2]], ["83036", 1, [1]]],
    claim: { status: "READY_FOR_REVIEW" } },
  { key: "v14", patient: "hira", doctor: "ahmed", daysAgo: 3, time: "12:30", visitType: "FOLLOW_UP", reason: "Review blood count",
    chief: "Review after 6 weeks of iron tablets.", note: "Feeling much better, more energy. Taking iron daily, mild constipation.\n\nExam: no pallor.",
    assessment: "Iron deficiency anaemia, improving.", plan: "Continue iron for 3 more months. Repeat CBC then.",
    vitals: { systolic: 112, diastolic: 72, pulse: 76, respiratoryRate: 14, temperatureF: "98.4", spo2: 99, weightLb: "122.0", heightIn: "63", painScore: 0 },
    dx: [["D509", "Iron deficiency anemia, unspecified"]], px: [["99213", 1, [1]]],
    claim: { status: "READY_FOR_REVIEW" } },
  { key: "v15", patient: "usman", doctor: "ahmed", daysAgo: 2, time: "11:30", visitType: "NEW_PATIENT", reason: "High blood sugar at work health camp",
    chief: "Sugar 260 at a work health camp.", note: "48-year-old man, smoker. Thirst and passing urine at night for 2 months. Random sugar 260 at a camp.\n\nExam: BMI 29. BP 138/88. Feet normal.",
    assessment: "New type 2 diabetes. Smoker.", plan: "Metformin 500 mg twice daily, increase in 2 weeks. Diet and walking advice. Stop-smoking advice given. HbA1c and lipids at next visit. Diabetes education class booked.",
    vitals: { systolic: 138, diastolic: 88, pulse: 82, respiratoryRate: 16, temperatureF: "98.4", spo2: 97, weightLb: "195.0", heightIn: "68", painScore: 0 },
    dx: [["E119", "Type 2 diabetes mellitus without complications"], ["F17210", "Nicotine dependence, cigarettes, uncomplicated"]], px: [["99204", 1, [1, 2]]],
    claim: null },
  { key: "v16", patient: "zainab", doctor: "faisal", daysAgo: 1, time: "11:00", visitType: "PROCEDURE", reason: "Right knee injection",
    chief: "Right knee still painful despite exercises.", note: "Knee pain still 6/10 after 5 weeks of exercises. Consent taken for injection.\n\nProcedure: right knee steroid injection, sterile technique, no complications.",
    assessment: "Osteoarthritis right knee, steroid injection given.", plan: "Rest for 24 hours. Continue exercises. Review in 4 weeks.",
    vitals: { systolic: 136, diastolic: 82, pulse: 72, respiratoryRate: 16, temperatureF: "98.0", spo2: 97, weightLb: "166.0", heightIn: "61", painScore: 6 },
    dx: [["M1711", "Unilateral primary osteoarthritis, right knee"]], px: [["99213", 1, [1]], ["20610", 1, [1]]],
    claim: null },
];

/** Other past appointments that didn't happen. */
const MISSED = [
  { patient: "usman", doctor: "ahmed", daysAgo: 10, time: "09:30", visitType: "NEW_PATIENT", reason: "Sugar check", status: "NO_SHOW" },
  { patient: "sana", doctor: "ahmed", daysAgo: 18, time: "15:30", visitType: "NEW_PATIENT", reason: "Headaches", status: "CANCELLED", cancellationReason: "Travelling to Karachi, will book again." },
];

/** Today and the coming days. today: checked in → in the waiting queue. */
const UPCOMING = [
  { patient: "rabia", doctor: "ahmed", inDays: 0, time: "09:30", minutes: 20, visitType: "FOLLOW_UP", reason: "Review lipid profile", status: "CHECKED_IN", queue: true },
  { patient: "ali", doctor: "faisal", inDays: 0, time: "10:00", minutes: 20, visitType: "FOLLOW_UP", reason: "Ankle sprain follow-up", status: "CHECKED_IN", queue: true },
  { patient: "maryam", doctor: "sadia", inDays: 0, time: "10:30", minutes: 30, visitType: "FOLLOW_UP", reason: "Anxiety follow-up", status: "CONFIRMED" },
  { patient: "kashif", doctor: "sadia", inDays: 0, time: "11:30", minutes: 20, visitType: "FOLLOW_UP", reason: "Flu vaccine and inhaler check", status: "SCHEDULED" },
  { patient: "hamza", doctor: "ahmed", inDays: 0, time: "12:00", minutes: 15, visitType: "FOLLOW_UP", reason: "Throat check after antibiotics", status: "SCHEDULED" },
  { patient: "hira", doctor: "ahmed", inDays: 1, time: "11:00", minutes: 20, visitType: "FOLLOW_UP", reason: "Iron tablets side effects", status: "CONFIRMED" },
  { patient: "bilal", doctor: "faisal", inDays: 2, time: "09:30", minutes: 20, visitType: "FOLLOW_UP", reason: "Back pain review; bring new insurance card", status: "SCHEDULED" },
  { patient: "ayesha", doctor: "sadia", inDays: 3, time: "15:00", minutes: 20, visitType: "FOLLOW_UP", reason: "Asthma control check", status: "CONFIRMED" },
  { patient: "fatima", doctor: "sadia", inDays: 5, time: "10:00", minutes: 15, visitType: "FOLLOW_UP", reason: "TSH result", status: "SCHEDULED" },
  { patient: "sana", doctor: "ahmed", inDays: 7, time: "12:00", minutes: 20, visitType: "FOLLOW_UP", reason: "Migraine diary review", status: "SCHEDULED" },
  { patient: "imran", doctor: "ahmed", inDays: 9, time: "09:00", minutes: 20, visitType: "FOLLOW_UP", reason: "Eye check report", status: "SCHEDULED" },
];

const GROUP_SESSIONS = [
  { doctor: "sadia", title: "Diabetes education class", description: "Food, exercise, home sugar checks and foot care, in Urdu and English. Bring your glucometer.", inDays: 3, time: "16:00", minutes: 60, capacity: 12, attendees: [["hira", "CONFIRMED"], ["imran", "SCHEDULED"], ["usman", "SCHEDULED"]] },
  { doctor: "faisal", title: "Back and knee exercise group", description: "A physiotherapist-led session of safe exercises for back and knee pain.", inDays: 6, time: "17:00", minutes: 60, capacity: 8, attendees: [["zainab", "SCHEDULED"], ["bilal", "SCHEDULED"]] },
  { doctor: "ahmed", title: "Healthy heart talk", description: "Blood pressure, cholesterol and a heart-healthy Pakistani diet.", inDays: -10, time: "16:00", minutes: 60, capacity: 20, attendees: [["rabia", "COMPLETED"], ["imran", "COMPLETED"]] },
];

async function main() {
  const args = process.argv.slice(2);
  const option = (name) => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : undefined; };
  const code = option("--hospital");
  const apply = args.includes("--apply");
  const newName = option("--name");
  if (!code) throw new Error("Say which hospital: --hospital <hospital code>.");
  if (process.env.NODE_ENV === "production" && !args.includes("--production")) {
    throw new Error("NODE_ENV=production: add --production as well, and only after the owner has approved the preview for this database.");
  }

  const prisma = new PrismaClient();
  try {
    const host = (process.env.DATABASE_URL || "").replace(/\/\/[^@]*@/, "//").replace(/\?.*/, "");
    const org = await prisma.organization.findFirst({ where: { OR: [{ joinCode: code }, { slug: code }] } });
    if (!org) throw new Error(`No hospital with code "${code}".`);
    if (!org.isSandbox) throw new Error(`"${org.name}" is not a sandbox hospital, so it may hold real records. Nothing was changed.`);
    if (org.isPublicDemo) throw new Error(`"${org.name}" is the public demo hospital; use seed-public-demo.cjs for it.`);
    if (org.accountType === "PLATFORM") throw new Error("That is the platform workspace, not a hospital.");

    const plan = await makePlan(prisma, org);
    printPlan(plan, { host, org, newName, apply });
    if (plan.blockers.length) throw new Error("Stopped: " + plan.blockers.join(" "));
    if (!apply) {
      console.log("\nPreview only: nothing was changed. Run again with --apply to do it.");
      return;
    }
    await prisma.$transaction(async (tx) => {
      await clear(tx, org, plan);
      await seed(tx, org, plan, { newName });
    }, { timeout: 600_000, maxWait: 30_000 });
    console.log(`\nDone. "${newName ?? org.name}" now holds the Pakistani demo practice.`);
    printLogins(org);
  } finally {
    await prisma.$disconnect();
  }
}

/* ---------- 1. What would change ---------- */

/** Setup that stays, plus tables that go with their parent on their own (cascade). Every other table that belongs to a hospital is cleared. */
const KEEP = new Set([
  "User", "Session", "Department", "Provider", "Location", "Room", "Subscription", "MemberId", "StarterKey", "LoginEvent", "AuditEvent",
  "IntegrationConnection", "AutomationSetting", "AutomationRun", "AutomationMarker", "DenialReasonCode", "ClaimRule", "CaseWorkflow",
  "FormTemplate", "NoteTemplate", "LetterTemplate", "NotePhrase", "KioskDevice", "CalendarFeed", "Purchase", "AgencyConnection", "SignInQr",
  "EmailVerificationCode", "PasswordResetToken", "CompensationPlan", "SavedReport", "ChatRoom", "ChatMember", "ChatMessage", "ChatBlock",
  "AiConversation", "AiMessage", "AiAction", "Invitation", "Notification", "EnrollmentCode", "QueueInvite", "FamilyLink",
]);
const delegate = (model) => model[0].toLowerCase() + model.slice(1);

/** Tables to clear, children before the tables they point to. */
function clearOrder() {
  const models = Prisma.dmmf.datamodel.models.filter((m) => m.fields.some((f) => f.name === "organizationId") && !KEEP.has(m.name));
  const names = new Set(models.map((m) => m.name));
  const parents = new Map(models.map((m) => [m.name, new Set(m.fields.filter((f) => f.kind === "object" && f.relationFromFields?.length && names.has(f.type) && f.type !== m.name).map((f) => f.type))]));
  const order = [];
  const left = new Set(names);
  while (left.size) {
    const next = [...left].filter((name) => ![...left].some((other) => other !== name && parents.get(other).has(name)));
    if (!next.length) throw new Error("Couldn't order the tables to clear: " + [...left].join(", "));
    for (const name of next.sort()) { order.push(name); left.delete(name); }
  }
  return { order, patientTables: models.filter((m) => m.fields.some((f) => f.name === "patientId")).map((m) => m.name) };
}

async function makePlan(prisma, org) {
  const orgId = org.id;
  const users = await prisma.user.findMany({ where: { organizationId: orgId, deletedAt: null }, select: { id: true, role: true, memberCode: true, email: true, firstName: true, lastName: true, status: true, isSuperAdmin: true } });
  const demoEmails = new Set(STAFF.map((s) => s.email));
  const realUsers = users.filter((u) => !isTestEmail(u.email) || u.isSuperAdmin);
  const testUsers = users.filter((u) => isTestEmail(u.email) && !u.isSuperAdmin && !demoEmails.has(u.email));
  const realIds = new Set(realUsers.map((u) => u.id));

  const patients = await prisma.patient.findMany({ where: { organizationId: orgId }, select: { id: true, firstName: true, lastName: true, email: true, userId: true } });
  const keptPatients = patients.filter((p) => (p.userId ? realIds.has(p.userId) : Boolean(p.email) && !isTestEmail(p.email)));
  const keptIds = keptPatients.map((p) => p.id);

  const { order, patientTables } = clearOrder();
  const counts = {};
  for (const model of order) {
    const where = model === "Patient" ? { organizationId: orgId, id: { notIn: keptIds } } : { organizationId: orgId };
    counts[model] = await prisma[delegate(model)].count({ where });
  }
  // A kept chart's own records would be cleared with everything else, so stop instead.
  const blockers = [];
  if (keptIds.length) {
    for (const model of patientTables) {
      if (model === "Patient") continue;
      const n = await prisma[delegate(model)].count({ where: { organizationId: orgId, patientId: { in: keptIds } } });
      if (n) blockers.push(`${n} ${model} record(s) belong to a real person's chart.`);
    }
  }
  const testProviders = await prisma.provider.findMany({ where: { organizationId: orgId, userId: { in: testUsers.map((u) => u.id) } }, select: { id: true, fullName: true } });
  const notifications = await prisma.notification.count({ where: { organizationId: orgId, userId: { notIn: [...realIds] } } });
  const invitations = await prisma.invitation.count({ where: { organizationId: orgId, OR: [{ patientId: { not: null } }, { providerId: { in: testProviders.map((p) => p.id) } }] } });
  return { users, realUsers, testUsers, keptPatients, keptIds, order, counts, blockers, testProviders, notifications, invitations };
}

function printPlan(plan, { host, org, newName, apply }) {
  const masked = (email) => (isTestEmail(email) ? email : String(email).replace(/^(.).*?(@.*)$/, "$1***$2"));
  console.log(`Database: ${host}   NODE_ENV=${process.env.NODE_ENV ?? "(not set)"}`);
  console.log(`Hospital: ${org.name}  (code ${org.joinCode}, sandbox: yes)${apply ? "" : "   PREVIEW"}`);
  console.log(`\nKept as they are (real people):`);
  for (const u of plan.realUsers) console.log(`  account  ${u.role.padEnd(19)} ${String(u.memberCode).padEnd(11)} ${masked(u.email)}`);
  for (const p of plan.keptPatients) console.log(`  chart    ${p.firstName} ${p.lastName} ${masked(p.email)}`);
  console.log(`\nTest accounts to retire (marked removed and signed out, not deleted): ${plan.testUsers.length}`);
  for (const u of plan.testUsers) console.log(`  ${u.role.padEnd(19)} ${String(u.memberCode).padEnd(11)} ${u.firstName} ${u.lastName}  ${u.email}`);
  if (plan.testProviders.length) console.log(`  their provider profiles to delete: ${plan.testProviders.map((p) => p.fullName).join(", ")}`);
  console.log(`\nRecords to delete in this hospital:`);
  let total = 0;
  for (const model of plan.order) if (plan.counts[model]) { console.log(`  ${model.padEnd(24)} ${plan.counts[model]}`); total += plan.counts[model]; }
  if (plan.notifications) console.log(`  ${"Notification".padEnd(24)} ${plan.notifications}  (demo and test accounts only)`);
  if (plan.invitations) console.log(`  ${"Invitation".padEnd(24)} ${plan.invitations}  (for patients or retired doctors)`);
  console.log(`  total ${total + plan.notifications + plan.invitations} (chat rooms of deleted appointments go with them)`);
  console.log(`\nHospital settings: currency ${org.currency} -> PKR, time zone ${org.timezone} -> ${ZONE}, no-show fee 1000, late-cancel fee 500, made-up Islamabad address and phone${newName ? `, name -> "${newName}"` : ""}.`);
  console.log(`To add: ${STAFF.length} demo accounts (8 staff, 1 patient; password ${DEMO_PASSWORD}), ${PATIENTS.length} patients, ${PAYERS.length} insurers, ${FEES.length} fees, ${VISITS.length} past visits, ${VISITS.filter((v) => v.claim).length} claims,`);
  console.log(`        ${UPCOMING.length} upcoming appointments, ${GROUP_SESSIONS.length} group sessions, payments, statements, a payment plan, waitlist, follow-ups, tasks, prior authorizations, messages, leave requests.`);
  if (plan.blockers.length) console.log(`\nBLOCKED:\n  ${plan.blockers.join("\n  ")}`);
}

/* ---------- 2. Clear ---------- */

async function clear(tx, org, plan) {
  const orgId = org.id;
  const now = new Date();
  // Retire test accounts first: they free their places under the plan's staff limits.
  const testIds = plan.testUsers.map((u) => u.id);
  if (testIds.length) {
    await tx.session.deleteMany({ where: { userId: { in: testIds } } });
    await tx.user.updateMany({ where: { id: { in: testIds } }, data: { status: UserStatus.INACTIVE, deletedAt: now } });
  }
  await tx.notification.deleteMany({ where: { organizationId: orgId, userId: { notIn: plan.realUsers.map((u) => u.id) } } });
  await tx.invitation.deleteMany({ where: { organizationId: orgId, OR: [{ patientId: { not: null } }, { providerId: { in: plan.testProviders.map((p) => p.id) } }] } });
  // A corrected claim points at the claim it replaced; let go of that first.
  await tx.claim.updateMany({ where: { organizationId: orgId, primaryClaimId: { not: null } }, data: { primaryClaimId: null } });
  for (const model of plan.order) {
    const where = model === "Patient" ? { organizationId: orgId, id: { notIn: plan.keptIds } } : { organizationId: orgId };
    await tx[delegate(model)].deleteMany({ where });
  }
  if (plan.testProviders.length) await tx.provider.deleteMany({ where: { id: { in: plan.testProviders.map((p) => p.id) } } });
  // Fees on the hospital and providers are amounts too; they are set again in rupees below.
  await tx.provider.updateMany({ where: { organizationId: orgId }, data: { consultationFee: null } });
  await tx.organization.update({ where: { id: orgId }, data: { noShowFee: 0, lateCancelFee: 0 } });
}

/* ---------- 3. Seed ---------- */

async function seed(tx, org, plan, { newName }) {
  const orgId = org.id;
  await tx.organization.update({
    where: { id: orgId },
    data: {
      currency: "PKR", timezone: ZONE, noShowFee: D("1000.00"), lateCancelFee: D("500.00"), ...(newName ? { name: newName } : {}),
      // A made-up address and number; the hospital's email is left as it is.
      phone: "+92 51 0000 1000", streetAddress: "Plot 12, Jinnah Avenue, Blue Area", city: "Islamabad", region: "Islamabad Capital Territory", postalCode: "44000",
    },
  });

  /* Accounts */
  const passwordHash = await hash(DEMO_PASSWORD, 12);
  const now = new Date();
  const staff = {};
  const providers = {};
  for (const account of STAFF) {
    const existing = await tx.user.findUnique({ where: { loginEmail: account.email } });
    if (existing && existing.organizationId !== orgId) throw new Error(`${account.email} belongs to another hospital; nothing was changed.`);
    if (existing && existing.role !== account.role) throw new Error(`${account.email} has the role ${existing.role}; nothing was changed.`);
    const state = {
      passwordHash, status: UserStatus.ACTIVE, emailVerifiedAt: existing?.emailVerifiedAt ?? now, passwordChangedAt: now,
      failedLoginCount: 0, lockedUntil: null, blockedAt: null, accessOffBy: null, rejectedAt: null, deletedAt: null, chatEnabled: true,
      memberCode: account.code, firstName: account.firstName, lastName: account.lastName, jobTitle: account.jobTitle,
    };
    const user = existing
      ? await tx.user.update({ where: { id: existing.id }, data: state })
      : await tx.user.create({ data: { ...state, organizationId: orgId, email: account.email, role: account.role } });
    staff[account.key] = user;
    if (account.provider) {
      const fields = { fullName: `Dr. ${account.firstName} ${account.lastName}`, email: account.email, weeklySchedule: WEEK, availability: "AVAILABLE", ...account.provider };
      const linked = await tx.provider.findFirst({ where: { organizationId: orgId, userId: user.id } });
      providers[account.key] = linked
        ? await tx.provider.update({ where: { id: linked.id }, data: fields })
        : await tx.provider.create({ data: { organizationId: orgId, userId: user.id, ...fields } });
    }
  }

  /* Insurers and fees */
  const payers = {};
  for (const { key, ...payer } of PAYERS) payers[key] = await tx.payer.create({ data: { organizationId: orgId, ...payer } });
  const fees = {};
  for (const [codeSystem, code, description, amount] of FEES) {
    await tx.feeScheduleItem.create({ data: { organizationId: orgId, codeSystem, code, description, amount: D(amount) } });
    fees[code] = { codeSystem, description, amount: D(amount) };
  }

  /* Patients and their insurance */
  const patients = {};
  for (const { key, account, policy, dateOfBirth, ...fields } of PATIENTS) {
    const patient = await tx.patient.create({
      data: { organizationId: orgId, ...fields, ...(account ? { userId: staff.hira.id } : {}), dateOfBirth: new Date(`${dateOfBirth}T00:00:00Z`), createdAt: pk(addDays(todayPk, -90)) },
    });
    let insurance = null;
    if (policy) {
      insurance = await tx.insurancePolicy.create({
        data: {
          organizationId: orgId, patientId: patient.id, payerName: payers[policy.payer].name, payerId: payers[policy.payer].id,
          planName: policy.planName, memberId: policy.memberId, groupNumber: policy.groupNumber,
          policyHolder: policy.policyHolder ?? `${fields.firstName} ${fields.lastName}`, relationship: policy.relationship ?? "Self",
          effectiveFrom: new Date(`${policy.effectiveFrom}T00:00:00Z`), effectiveTo: policy.endedDaysAgo ? dayStart(addDays(todayPk, -policy.endedDaysAgo)) : null,
          isPrimary: true, eligibilityStatus: policy.eligibility,
        },
      });
    }
    patients[key] = { ...patient, insurance, payer: policy ? payers[policy.payer] : null };
  }

  /* Past visits: appointment, signed note, vitals, codes, then the claim and its money */
  const claimState = {}; // claim id -> { claim, patient, payerPaid, adjustments, patientShare, patientPaid }
  const batches = {};
  const appointments = {};
  for (const visit of VISITS) {
    const patient = patients[visit.patient];
    const provider = providers[visit.doctor];
    const date = workday(-visit.daysAgo);
    const startsAt = pk(date, visit.time);
    const minutes = visit.visitType === "NEW_PATIENT" ? 30 : 20;
    const at = (offset) => new Date(startsAt.getTime() + offset * 60_000);
    const appointment = await tx.appointment.create({
      data: {
        organizationId: orgId, patientId: patient.id, providerId: provider.id, createdById: staff.mehwish.id,
        startsAt, endsAt: at(minutes), visitType: visit.visitType, reason: visit.reason, status: "COMPLETED",
        createdAt: new Date(startsAt.getTime() - 6 * 86_400_000), confirmedAt: new Date(startsAt.getTime() - 86_400_000),
        checkedInAt: at(-15), startedAt: at(0), completedAt: at(minutes),
      },
    });
    appointments[visit.key] = appointment;
    const signedAt = at(minutes + 30);
    const coded = Boolean(visit.claim);
    const encounter = await tx.encounter.create({
      data: {
        organizationId: orgId, appointmentId: appointment.id, patientId: patient.id, providerId: provider.id, serviceAt: startsAt, status: "SIGNED",
        chiefComplaint: visit.chief, clinicalNote: visit.note, assessment: visit.assessment, plan: visit.plan,
        signedAt, signedById: staff[visit.doctor].id, codingStatus: coded ? "CODED" : "READY_FOR_CODING",
        codedAt: coded ? new Date(signedAt.getTime() + 18 * 3_600_000) : null, codedById: coded ? staff.saad.id : null, createdAt: at(-5),
      },
    });
    await tx.encounterDiagnosis.createMany({ data: visit.dx.map(([code, description], index) => ({ organizationId: orgId, encounterId: encounter.id, codeSystem: "ICD10CM", code, description, sequence: index + 1 })) });
    await tx.encounterProcedure.createMany({
      data: visit.px.map(([code, units, pointers]) => ({ organizationId: orgId, encounterId: encounter.id, codeSystem: fees[code].codeSystem, code, description: fees[code].description, units: D(units), modifiers: [], diagnosisPointers: pointers })),
    });
    await tx.vitalSigns.create({
      data: {
        organizationId: orgId, patientId: patient.id, encounterId: encounter.id, recordedById: staff[visit.doctor].id, recordedAt: at(-5), ...visit.vitals,
        temperatureF: D(visit.vitals.temperatureF), weightLb: D(visit.vitals.weightLb), heightIn: D(visit.vitals.heightIn),
      },
    });
    if (!visit.claim) continue;

    const spec = visit.claim;
    const { claimSequence, claimPrefix } = await tx.organization.update({ where: { id: orgId }, data: { claimSequence: { increment: 1 } }, select: { claimSequence: true, claimPrefix: true } });
    const lines = visit.px.map(([code, units, pointers], index) => ({
      lineNumber: index + 1, serviceCodeSystem: fees[code].codeSystem, serviceCode: code, description: fees[code].description, units: D(units), modifiers: [],
      placeOfService: "11", chargeAmount: fees[code].amount.times(units), diagnosisCodes: pointers.map((pointer) => visit.dx[pointer - 1][0]),
    }));
    const billed = lines.reduce((total, line) => total.plus(line.chargeAmount), D(0));
    const created = new Date(signedAt.getTime() + 20 * 3_600_000);
    const approved = spec.status !== "READY_FOR_REVIEW";
    const submittedAt = spec.submittedAfter ? pk(workday(-visit.daysAgo + spec.submittedAfter), "11:15") : null;
    const claim = await tx.claim.create({
      data: {
        organizationId: orgId, patientId: patient.id, providerId: provider.id, encounterId: encounter.id,
        insurancePolicyId: patient.insurance.id, payerId: patient.payer.id, payerName: patient.payer.name,
        claimNumber: `${claimPrefix}-${String(claimSequence).padStart(6, "0")}`, serviceDate: startsAt, status: spec.status, billedAmount: billed,
        validationIssues: [], validatedAt: created, approvedAt: approved ? (submittedAt ?? new Date(created.getTime() + 3_600_000)) : null, approvedById: approved ? staff.saad.id : null,
        submissionMethod: submittedAt ? "CLEARINGHOUSE" : null, submittedAt, externalReference: spec.reference ?? null,
        assignedToId: visit.patient === "ali" || visit.patient === "bilal" ? staff.saad.id : staff.amna.id, createdAt: created,
        lines: { createMany: { data: lines } },
      },
    });
    claimState[claim.id] = { claim, patient, payerPaid: D(0), adjustments: D(0), patientShare: D(0), patientPaid: D(0) };

    // Status history, oldest first.
    const events = [[null, "DRAFT", "SYSTEM", created, { note: "Created from coded visit" }], ["DRAFT", "READY_FOR_REVIEW", "VALIDATION", created, { note: "Passed claim checks" }]];
    if (approved) events.push(["READY_FOR_REVIEW", "APPROVED", "USER", submittedAt ?? new Date(created.getTime() + 3_600_000), null]);
    if (submittedAt) {
      events.push(["APPROVED", "SUBMITTED", "CLEARINGHOUSE", submittedAt, { note: "Sent in 837P batch" }]);
      if (spec.status === "REJECTED") events.push(["SUBMITTED", "REJECTED", "CLEARINGHOUSE", new Date(submittedAt.getTime() + 20 * 3_600_000), { note: spec.rejection }]);
      else if (spec.status !== "SUBMITTED") events.push(["SUBMITTED", "ACKNOWLEDGED", "CLEARINGHOUSE", new Date(submittedAt.getTime() + 26 * 3_600_000), { note: "277CA: accepted by insurer" }]);
    }
    const last = events[events.length - 1][1];
    if (spec.status === "IN_ADJUDICATION") events.push([last, "IN_ADJUDICATION", "CLEARINGHOUSE", new Date(submittedAt.getTime() + 6 * 86_400_000), { note: "276/277: claim is being processed" }]);
    const remitDate = spec.remit ? (spec.remit.atDaysAgo !== undefined ? workday(-spec.remit.atDaysAgo) : workday(-visit.daysAgo + spec.remit.after)) : null;
    if (spec.status === "PAID" || spec.status === "PARTIALLY_PAID") events.push([last, spec.status, "PAYMENT", pk(remitDate, "08:00"), null]);
    const deniedOn = spec.denial ? workday(-visit.daysAgo + spec.denial.after) : null;
    if (spec.status === "DENIED") events.push([last, "DENIED", "REMITTANCE", pk(deniedOn, "07:00"), { reasonCode: spec.denial.reasonCode }]);
    for (const [fromStatus, toStatus, source, createdAt, details] of events) {
      await tx.claimStatusEvent.create({ data: { organizationId: orgId, claimId: claim.id, fromStatus, toStatus, source, createdAt, externalReference: toStatus === "SUBMITTED" ? spec.reference : null, details: details ?? undefined } });
    }

    if (spec.denial) {
      await tx.denial.create({
        data: {
          organizationId: orgId, claimId: claim.id, reasonCode: spec.denial.reasonCode, groupCode: spec.denial.groupCode, payerReason: spec.denial.payerReason,
          deniedAmount: D(spec.denial.amount), notes: spec.denial.notes, appealDueAt: new Date(pk(deniedOn).getTime() + 60 * 86_400_000),
          recordedById: staff.saad.id, assignedToId: staff.saad.id, createdAt: pk(deniedOn, "09:30"),
        },
      });
    }

    if (spec.remit) {
      const allocation = { claimId: claim.id, amount: D(spec.remit.paid), adjustment: D(spec.remit.adjustment), patientResponsibility: D(spec.remit.patientShare), adjustmentGroup: spec.remit.group ?? "CO", adjustmentReason: spec.remit.reason ?? "45" };
      if (spec.remit.batch) {
        const batch = (batches[spec.remit.batch] ??= { date: remitDate, payer: patient.payer, ref: spec.remit.ref, allocations: [] });
        batch.allocations.push(allocation);
      } else {
        const paidOn = pk(remitDate, "08:00");
        await tx.payment.create({
          data: {
            organizationId: orgId, reference: `PKDEMO-ERA-${spec.remit.ref.replace(/\D/g, "")}`, payerName: patient.payer.name, payerId: patient.payer.id,
            paymentDate: paidOn, method: "EFT", status: "POSTED", amount: D(spec.remit.paid), source: "PAYER", notes: `${spec.remit.ref} (835 remittance)`,
            postedAt: paidOn, postedById: staff.amna.id, createdAt: paidOn, allocations: { create: [{ ...allocation, createdAt: paidOn }] },
          },
        });
      }
      const state = claimState[claim.id];
      state.payerPaid = state.payerPaid.plus(allocation.amount);
      state.adjustments = state.adjustments.plus(allocation.adjustment);
      state.patientShare = state.patientShare.plus(allocation.patientResponsibility);
    }
    if (spec.pendingRemit) {
      // The insurer's money arrived and is matched to the claim, but not posted yet ("Ready to post").
      const on = pk(workday(-1), "09:00");
      await tx.payment.create({
        data: {
          organizationId: orgId, reference: `PKDEMO-ERA-${spec.pendingRemit.ref.replace(/\D/g, "")}`, payerName: patient.payer.name, payerId: patient.payer.id,
          paymentDate: on, method: "EFT", status: "RECEIVED", amount: D(spec.pendingRemit.paid), source: "PAYER", notes: `${spec.pendingRemit.ref} (835 remittance)`, createdAt: on,
          allocations: { create: [{ claimId: claim.id, amount: D(spec.pendingRemit.paid), adjustment: D(spec.pendingRemit.adjustment), patientResponsibility: D(spec.pendingRemit.patientShare), adjustmentGroup: "CO", adjustmentReason: "45", createdAt: on }] },
        },
      });
    }
    if (spec.desk) {
      const deskDate = spec.desk.atDaysAgo !== undefined ? workday(-spec.desk.atDaysAgo) : workday(-visit.daysAgo + spec.desk.after);
      const on = pk(deskDate, "12:00");
      await tx.payment.create({
        data: {
          organizationId: orgId, reference: `PKDEMO-DESK-${claim.claimNumber}`, payerName: `${patient.firstName} ${patient.lastName}`, patientId: patient.id,
          paymentDate: on, method: spec.desk.method, status: "POSTED", amount: D(spec.desk.amount), source: "PATIENT",
          notes: spec.desk.method === "CASH" ? "Paid in cash at the front desk" : "Paid by card at the front desk",
          postedAt: on, postedById: staff.mehwish.id, createdAt: on, allocations: { create: [{ claimId: claim.id, amount: D(spec.desk.amount), createdAt: on }] },
        },
      });
      claimState[claim.id].patientPaid = claimState[claim.id].patientPaid.plus(D(spec.desk.amount));
    }
  }

  // One bank transfer from Indus Health Takaful that pays two claims.
  for (const batch of Object.values(batches)) {
    const on = pk(batch.date, "08:00");
    const total = batch.allocations.reduce((sum, a) => sum.plus(a.amount), D(0));
    await tx.payment.create({
      data: {
        organizationId: orgId, reference: `PKDEMO-ERA-${batch.ref.replace(/\D/g, "")}`, payerName: batch.payer.name, payerId: batch.payer.id, paymentDate: on,
        method: "EFT", status: "POSTED", amount: total, source: "PAYER", notes: `${batch.ref} (835 remittance, ${batch.allocations.length} claims)`,
        postedAt: on, postedById: staff.amna.id, createdAt: on, allocations: { create: batch.allocations.map((a) => ({ ...a, createdAt: on })) },
      },
    });
  }
  // Money from an insurer that hasn't been matched to claims yet ("Apply to claims").
  {
    const on = pk(workday(-2), "10:00");
    await tx.payment.create({
      data: {
        organizationId: orgId, reference: "PKDEMO-ERA-811940552", payerName: payers.margalla.name, payerId: payers.margalla.id, paymentDate: on,
        method: "EFT", status: "RECEIVED", amount: D("4400.00"), source: "PAYER", notes: "IBFT 811940552. Remittance advice not received yet; ask Margalla which claims this pays.", createdAt: on,
      },
    });
  }

  // Zainab pays her share in monthly instalments; the first one is paid.
  const zainabClaim = Object.values(claimState).find((s) => s.patient.id === patients.zainab.id);
  const planStart = workday(-12);
  await tx.paymentPlan.create({
    data: { organizationId: orgId, patientId: patients.zainab.id, totalAmount: D("2800.00"), installmentAmount: D("700.00"), frequency: "MONTHLY", startDate: pk(planStart, "12:00"), status: "ACTIVE", notes: "Four monthly instalments of Rs 700, paid in cash at the desk. No card on file.", createdById: staff.saad.id, createdAt: pk(planStart, "12:00") },
  });
  await tx.payment.create({
    data: {
      organizationId: orgId, reference: "PKDEMO-PLAN-ZAINAB-1", payerName: "Zainab Hussain", patientId: patients.zainab.id, paymentDate: pk(planStart, "12:30"),
      method: "CASH", status: "POSTED", amount: D("700.00"), source: "PATIENT", notes: "Payment plan, instalment 1 of 4", postedAt: pk(planStart, "12:30"), postedById: staff.mehwish.id, createdAt: pk(planStart, "12:30"),
      allocations: { create: [{ claimId: zainabClaim.claim.id, amount: D("700.00"), createdAt: pk(planStart, "12:30") }] },
    },
  });
  zainabClaim.patientPaid = zainabClaim.patientPaid.plus(D("700.00"));

  /* Statements, built the way the Patient Invoices page builds them */
  const issueStatement = async (patientKey, daysAgo, { status = "ISSUED", voidReason = null, amountOverride = null, viewed = false } = {}) => {
    const patient = patients[patientKey];
    const items = Object.values(claimState).filter((s) => s.patient.id === patient.id).map((s) => {
      const balance = s.patientShare.minus(s.patientPaid);
      return { s, balance };
    }).filter(({ balance }) => balance.gt(0) || amountOverride);
    const { statementSequence, claimPrefix } = await tx.organization.update({ where: { id: orgId }, data: { statementSequence: { increment: 1 } }, select: { statementSequence: true, claimPrefix: true } });
    const date = pk(workday(-daysAgo), "10:00");
    await tx.patientStatement.create({
      data: {
        organizationId: orgId, patientId: patient.id, statementNumber: `${claimPrefix}-S${String(statementSequence).padStart(6, "0")}`, statementDate: date,
        dueDate: new Date(date.getTime() + 30 * 86_400_000), amountDue: amountOverride ? D(amountOverride) : items.reduce((sum, { balance }) => sum.plus(balance), D(0)),
        items: items.map(({ s, balance }) => ({
          claimId: s.claim.id, claimNumber: s.claim.claimNumber, serviceDate: s.claim.serviceDate.toISOString(), provider: Object.values(providers).find((p) => p.id === s.claim.providerId).fullName,
          payerName: s.claim.payerName, billed: s.claim.billedAmount.toFixed(2), insurancePaid: s.payerPaid.toFixed(2), adjustments: s.adjustments.toFixed(2),
          patientResponsibility: s.patientShare.toFixed(2), patientPaid: (amountOverride ? D(0) : s.patientPaid).toFixed(2), balance: (amountOverride ? D(amountOverride) : balance).toFixed(2),
        })),
        status, voidReason, viewedAt: viewed ? new Date(date.getTime() + 86_400_000) : null, createdById: staff.saad.id, createdAt: date,
      },
    });
  };
  await issueStatement("zainab", 20, { status: "VOID", voidReason: "Replaced: a payment plan was set up.", amountOverride: "2800.00", viewed: true });
  await issueStatement("ayesha", 5);
  await issueStatement("hira", 6);
  await issueStatement("zainab", 3, { viewed: true });

  /* Appointments that didn't happen */
  for (const visit of MISSED) {
    const startsAt = pk(workday(-visit.daysAgo), visit.time);
    await tx.appointment.create({
      data: {
        organizationId: orgId, patientId: patients[visit.patient].id, providerId: providers[visit.doctor].id, createdById: staff.imranS.id,
        startsAt, endsAt: new Date(startsAt.getTime() + 30 * 60_000), visitType: visit.visitType, reason: visit.reason, status: visit.status,
        createdAt: new Date(startsAt.getTime() - 5 * 86_400_000),
        ...(visit.status === "CANCELLED" ? { cancelledAt: new Date(startsAt.getTime() - 86_400_000), cancellationReason: visit.cancellationReason } : {}),
      },
    });
  }

  /* Today and the coming days, with today's waiting queue */
  let sortKey = 1;
  for (const visit of UPCOMING) {
    const date = workday(visit.inDays);
    const startsAt = pk(date, visit.time);
    const checkedIn = visit.status === "CHECKED_IN";
    const appointment = await tx.appointment.create({
      data: {
        organizationId: orgId, patientId: patients[visit.patient].id, providerId: providers[visit.doctor].id, createdById: staff.mehwish.id,
        startsAt, endsAt: new Date(startsAt.getTime() + visit.minutes * 60_000), visitType: visit.visitType, reason: visit.reason, status: visit.status,
        bookedVia: visit.patient === "hira" ? "PORTAL" : "STAFF", createdAt: new Date(Math.min(Date.now(), startsAt.getTime()) - 4 * 86_400_000),
        confirmedAt: visit.status === "CONFIRMED" || checkedIn ? new Date(startsAt.getTime() - 86_400_000) : null,
        checkedInAt: checkedIn ? new Date(startsAt.getTime() - 10 * 60_000) : null,
      },
    });
    if (visit.queue) {
      await tx.queueEntry.create({
        data: { organizationId: orgId, patientId: patients[visit.patient].id, appointmentId: appointment.id, providerId: providers[visit.doctor].id, queueDate: date, sortKey: sortKey++, status: "WAITING", source: "STAFF", expectedAt: startsAt, joinedAt: new Date(startsAt.getTime() - 10 * 60_000), createdById: staff.mehwish.id },
      });
    }
  }

  /* Group sessions and the patients booked into them */
  for (const session of GROUP_SESSIONS) {
    const startsAt = pk(workday(session.inDays), session.time);
    const endsAt = new Date(startsAt.getTime() + session.minutes * 60_000);
    const row = await tx.groupSession.create({
      data: { organizationId: orgId, providerId: providers[session.doctor].id, title: session.title, description: session.description, startsAt, endsAt, capacity: session.capacity, createdById: staff.mehwish.id, createdAt: new Date(Math.min(Date.now(), startsAt.getTime()) - 10 * 86_400_000) },
    });
    for (const [patientKey, status] of session.attendees) {
      await tx.appointment.create({
        data: {
          organizationId: orgId, patientId: patients[patientKey].id, providerId: providers[session.doctor].id, createdById: patientKey === "hira" ? staff.hira.id : staff.mehwish.id,
          startsAt, endsAt, visitType: row.visitType, reason: session.title, status, groupSessionId: row.id, bookedVia: patientKey === "hira" ? "PORTAL" : "STAFF",
          ...(status === "CONFIRMED" ? { confirmedAt: new Date(Math.min(Date.now(), startsAt.getTime()) - 86_400_000) } : {}),
          ...(status === "COMPLETED" ? { checkedInAt: startsAt, startedAt: startsAt, completedAt: endsAt } : {}),
        },
      });
    }
  }

  /* Waitlist (front desk) */
  const waitlist = [
    { patient: "maryam", doctor: "sadia", visitType: "FOLLOW_UP", earliest: 0, latest: 10, times: "Mornings before 11", notes: "Exams start next week; wants an earlier follow-up if one opens." },
    { patient: "ali", doctor: "faisal", visitType: "FOLLOW_UP", earliest: 1, latest: 14, times: "After 5 pm (university classes)", notes: "Any doctor is fine for the ankle review." },
    { patient: "kashif", doctor: "sadia", visitType: "FOLLOW_UP", earliest: 0, latest: 7, times: "Any time", notes: "Called back: offered tomorrow 12:30, waiting for his answer.", offered: { inDays: 1, time: "12:30" } },
  ];
  for (const entry of waitlist) {
    await tx.waitlistEntry.create({
      data: {
        organizationId: orgId, patientId: patients[entry.patient].id, providerId: providers[entry.doctor].id, visitType: entry.visitType,
        earliestDate: dayStart(workday(entry.earliest)), latestDate: dayStart(workday(entry.latest)), preferredTimes: entry.times, notes: entry.notes,
        status: entry.offered ? "OFFERED" : "WAITING", offeredAt: entry.offered ? new Date() : null, offeredSlot: entry.offered ? pk(workday(entry.offered.inDays), entry.offered.time) : null,
        createdById: staff.mehwish.id, createdAt: pk(workday(-3), "13:00"),
      },
    });
  }

  /* Follow-ups the doctors asked for */
  const followUps = [
    { patient: "imran", doctor: "ahmed", visit: "v13", dueIn: 85, reason: "Repeat HbA1c in 3 months" },
    { patient: "zainab", doctor: "faisal", visit: "v16", dueIn: 27, reason: "Review right knee 4 weeks after injection" },
    { patient: "ayesha", doctor: "sadia", visit: "v2", dueIn: 3, reason: "Asthma control check", status: "SCHEDULED" },
    { patient: "hira", doctor: "ahmed", visit: "v14", dueIn: 88, reason: "Repeat CBC after 3 more months of iron" },
    { patient: "rabia", doctor: "ahmed", visit: "v8", dueIn: -1, reason: "Lipid profile review", status: "COMPLETED" },
  ];
  for (const f of followUps) {
    await tx.followUp.create({
      data: {
        organizationId: orgId, patientId: patients[f.patient].id, providerId: providers[f.doctor].id, appointmentId: appointments[f.visit].id,
        dueDate: dayStart(workday(f.dueIn)), reason: f.reason, status: f.status ?? "OPEN", createdById: staff[f.doctor].id,
        closedAt: f.status === "COMPLETED" ? new Date() : null,
      },
    });
  }

  /* Staff tasks */
  const tasks = [
    { title: "Call Margalla General about the rejected claim for Ali Raza Shah", details: "Clearinghouse says the subscriber ID is not found. Check the card and resend.", assignee: "saad", by: "amna", patient: "ali", dueIn: 1, priority: "HIGH" },
    { title: "Post the Federal Employees Health Fund payment", details: "IBFT 900051208 is matched to Hamza Tariq's claim and ready to post.", assignee: "amna", by: "saad", dueIn: 0, priority: "NORMAL" },
    { title: "Collect the new insurance card from Bilal Ahmed Khan", details: "His Margalla plan ended. He is booked in 2 days.", assignee: "mehwish", by: "saad", patient: "bilal", dueIn: 2, priority: "NORMAL" },
    { title: "Review HbA1c result for Muhammad Imran Qureshi", details: "7.4%, down from 8.2%.", assignee: "ahmed", by: "mehwish", patient: "imran", dueIn: 0, priority: "NORMAL" },
    { title: "Approve Dr. Faisal Nawaz's leave request", details: "Requested on the Time Off page.", assignee: "admin", by: "faisal", dueIn: 2, priority: "LOW" },
    { title: "Send the payment plan letter to Zainab Hussain", assignee: "saad", by: "saad", patient: "zainab", dueIn: -10, priority: "NORMAL", done: true },
  ];
  for (const t of tasks) {
    await tx.staffTask.create({
      data: {
        organizationId: orgId, title: t.title, details: t.details ?? null, assigneeId: staff[t.assignee].id, createdById: staff[t.by].id, patientId: t.patient ? patients[t.patient].id : null,
        dueDate: dayStart(workday(t.dueIn)), priority: t.priority, status: t.done ? "DONE" : "OPEN", completedAt: t.done ? pk(workday(t.dueIn), "15:00") : null, completedById: t.done ? staff[t.assignee].id : null,
      },
    });
  }

  /* Prior authorizations */
  await tx.priorAuthorization.create({ data: { organizationId: orgId, patientId: patients.zainab.id, policyId: patients.zainab.insurance.id, payerName: patients.zainab.payer.name, status: "REQUESTED", notes: "Second right knee injection (CPT 20610) if the first one helps. Sent with the X-ray report.", requestedAt: pk(workday(-1), "14:00"), createdById: staff.saad.id } });
  await tx.priorAuthorization.create({ data: { organizationId: orgId, patientId: patients.ali.id, policyId: patients.ali.insurance.id, payerName: patients.ali.payer.name, authNumber: "MGI-PA-55120", status: "APPROVED", visitsAuthorized: 8, startDate: dayStart(workday(-5)), endDate: dayStart(workday(55)), requestedAt: pk(workday(-10), "12:00"), decidedAt: pk(workday(-5), "16:00"), notes: "Physiotherapy for the ankle sprain, 8 sessions.", createdById: staff.saad.id } });

  /* Messages between the demo patient and the hospital */
  const thread = async (subject, category, messages, { closed = false } = {}) => {
    const lastAt = messages[messages.length - 1][2];
    const row = await tx.messageThread.create({
      data: { organizationId: orgId, patientId: patients.hira.id, subject, category, status: closed ? "CLOSED" : "OPEN", startedById: staff.hira.id, lastMessageAt: lastAt, patientReadAt: messages[messages.length - 1][0] === "hira" ? lastAt : null, staffReadAt: messages[messages.length - 1][0] === "hira" ? null : lastAt, createdAt: messages[0][2] },
    });
    for (const [from, body, createdAt] of messages) await tx.message.create({ data: { organizationId: orgId, threadId: row.id, senderId: staff[from].id, fromPatient: from === "hira", body, createdAt } });
  };
  await thread("Question about my bill", "BILLING", [
    ["hira", "Assalam o Alaikum. I got a statement for Rs 620. My insurance should cover the visit. Can you check?", pk(workday(-5), "19:10")],
    ["saad", "Walaikum Assalam Hira. Indus Health Takaful paid Rs 4,960 and left Rs 620 as your share under your plan. You can pay at the desk at your next visit.", pk(workday(-4), "10:05")],
    ["hira", "Thank you, I will pay tomorrow at my appointment.", pk(workday(-4), "12:40")],
  ]);
  await thread("Side effects from iron tablets", "CLINICAL", [
    ["hira", "The iron tablets are making me constipated. Is there anything I can do?", pk(workday(-1), "21:15")],
  ]);

  /* Leave requests */
  await tx.timeOff.create({ data: { organizationId: orgId, userId: staff.faisal.id, startDate: dayStart(workday(20)), endDate: dayStart(workday(24)), kind: "VACATION", reason: "Family wedding in Peshawar.", status: "PENDING" } });
  await tx.timeOff.create({ data: { organizationId: orgId, userId: staff.imranS.id, startDate: dayStart(workday(-15)), endDate: dayStart(workday(-14)), kind: "SICK", reason: "Fever.", status: "APPROVED", decidedById: staff.admin.id, decidedAt: pk(workday(-15), "09:00"), decisionNote: "Get well soon." } });

  /* Patient ratings */
  const review = (visit, data) => tx.review.create({ data: { organizationId: orgId, appointmentId: appointments[visit].id, patientId: appointments[visit].patientId, providerId: appointments[visit].providerId, requestedAt: appointments[visit].completedAt, ...data } });
  await review("v1", { rating: 5, comment: "Dr. Ahmed explained everything clearly and in Urdu. Very patient.", status: "COMPLETED", completedAt: new Date(appointments.v1.completedAt.getTime() + 86_400_000) });
  await review("v2", { rating: 4, comment: "Good doctor. The wait at reception was long.", status: "COMPLETED", completedAt: new Date(appointments.v2.completedAt.getTime() + 86_400_000) });
  await review("v9", { status: "REQUESTED" });

  await tx.auditEvent.create({ data: { organizationId: orgId, actorUserId: staff.admin.id, action: "SAMPLE_DATA_LOADED", entityType: "Organization", entityId: orgId, details: { source: TAG, patients: PATIENTS.length, visits: VISITS.length, retiredTestAccounts: plan.testUsers.length } } });
}

function printLogins(org) {
  console.log(`\nSign in at the website. Hospital code: ${org.joinCode}. Password for every account: ${DEMO_PASSWORD}`);
  for (const s of STAFF) console.log(`  ${s.role.padEnd(19)} ${s.code.padEnd(10)} ${s.email.padEnd(30)} ${s.firstName} ${s.lastName}${s.role === UserRole.ADMIN ? "   (admins type the ID and the email)" : ""}`);
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
