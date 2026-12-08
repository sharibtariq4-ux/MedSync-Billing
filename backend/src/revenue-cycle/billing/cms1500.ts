// API › Revenue cycle › billing · helper · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: The CMS-1500 paper claim form: cleans the boxes and lists any that are missing.
import { BadRequestException } from "@nestjs/common";

/**
 * CMS-1500 (02/12) boxes that MedSync doesn't keep anywhere else. The rest of the form comes from
 * the patient, insurance, provider, encounter and claim records (see claim-form.ts), so the paper
 * form and the 837P always agree. Box numbers follow the NUCC 1500 Claim Form Reference Instruction Manual.
 */
export type PaperForm = {
  /** 10a-c: is the condition related to employment, an auto accident (with the state) or another accident? */
  employment?: boolean;
  autoAccident?: boolean;
  autoAccidentState?: string;
  otherAccident?: boolean;
  /** 10d: claim codes (condition codes), when the payer asks for them. */
  claimCodes?: string;
  /** 11a: insured's date of birth and sex, when the insured isn't the patient. */
  insuredDateOfBirth?: string;
  insuredSex?: "M" | "F" | "";
  /** 11b: other claim ID (qualifier Y4: property and casualty claim number). */
  otherClaimId?: string;
  /** 14: date of current illness, injury or pregnancy (qualifier 431 onset or 484 last menstrual period). */
  currentIllnessDate?: string;
  currentIllnessQualifier?: "431" | "484";
  /** 15: other date, with its qualifier. */
  otherDate?: string;
  otherDateQualifier?: "454" | "304" | "453" | "439" | "455" | "471" | "090" | "091" | "444";
  /** 16: dates the patient can't work. */
  unableToWorkFrom?: string;
  unableToWorkTo?: string;
  /** 18: hospitalization dates related to these services. */
  hospitalizedFrom?: string;
  hospitalizedTo?: string;
  /** 19: additional claim information, as the payer requires. */
  additionalInfo?: string;
  /** 20: outside lab and its charges. */
  outsideLab?: boolean;
  outsideLabCharges?: string;
  /** 22: resubmission code (7 replacement, 8 void) and the payer's original reference number. */
  resubmissionCode?: "" | "7" | "8";
  originalReference?: string;
  /** 24A "to" date and 24C emergency indicator, per service line number. */
  lines?: Record<string, { toDate?: string; emergency?: boolean }>;
  /** 27: accept assignment. */
  acceptAssignment?: boolean;
  /** 31: date the physician or supplier signed. */
  signedDate?: string;
  /** 32: service facility, when it isn't the billing provider's address. */
  facility?: { name?: string; address?: string; city?: string; region?: string; postalCode?: string; npi?: string; otherId?: string };
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : undefined);
const flag = (value: unknown) => (typeof value === "boolean" ? value : undefined);
function date(value: unknown, label: string) {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !DATE.test(value) || Number.isNaN(new Date(`${value}T00:00:00Z`).getTime())) throw new BadRequestException(`${label}: enter a valid date.`);
  return value;
}
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]) => (typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : undefined);

/** Cleans what the biller typed: known boxes only, trimmed, dates checked. */
export function cleanPaperForm(input: Record<string, unknown>): PaperForm {
  const lines: PaperForm["lines"] = {};
  if (input.lines && typeof input.lines === "object") {
    for (const [key, value] of Object.entries(input.lines as Record<string, Record<string, unknown>>).slice(0, 50)) {
      if (!/^\d{1,3}$/.test(key) || !value || typeof value !== "object") continue;
      lines[key] = { toDate: date(value.toDate, `Line ${key} "to" date`), emergency: flag(value.emergency) };
    }
  }
  const facility = input.facility && typeof input.facility === "object" ? (input.facility as Record<string, unknown>) : null;
  const form: PaperForm = {
    employment: flag(input.employment),
    autoAccident: flag(input.autoAccident),
    autoAccidentState: text(input.autoAccidentState, 2)?.toUpperCase(),
    otherAccident: flag(input.otherAccident),
    claimCodes: text(input.claimCodes, 19),
    insuredDateOfBirth: date(input.insuredDateOfBirth, "Box 11a"),
    insuredSex: oneOf(input.insuredSex, ["M", "F", ""] as const),
    otherClaimId: text(input.otherClaimId, 30),
    currentIllnessDate: date(input.currentIllnessDate, "Box 14"),
    currentIllnessQualifier: oneOf(input.currentIllnessQualifier, ["431", "484"] as const),
    otherDate: date(input.otherDate, "Box 15"),
    otherDateQualifier: oneOf(input.otherDateQualifier, ["454", "304", "453", "439", "455", "471", "090", "091", "444"] as const),
    unableToWorkFrom: date(input.unableToWorkFrom, "Box 16 (from)"),
    unableToWorkTo: date(input.unableToWorkTo, "Box 16 (to)"),
    hospitalizedFrom: date(input.hospitalizedFrom, "Box 18 (from)"),
    hospitalizedTo: date(input.hospitalizedTo, "Box 18 (to)"),
    additionalInfo: text(input.additionalInfo, 71),
    outsideLab: flag(input.outsideLab),
    outsideLabCharges: text(input.outsideLabCharges, 12),
    resubmissionCode: oneOf(input.resubmissionCode, ["", "7", "8"] as const),
    originalReference: text(input.originalReference, 30),
    lines,
    acceptAssignment: flag(input.acceptAssignment),
    signedDate: date(input.signedDate, "Box 31 date"),
    facility: facility
      ? {
          name: text(facility.name, 60), address: text(facility.address, 55), city: text(facility.city, 30),
          region: text(facility.region, 2)?.toUpperCase(), postalCode: text(facility.postalCode, 10), npi: text(facility.npi, 10), otherId: text(facility.otherId, 17),
        }
      : undefined,
  };
  if (form.autoAccident && !form.autoAccidentState) throw new BadRequestException("Box 10b: enter the state where the auto accident happened.");
  if (form.outsideLabCharges && !/^\d{1,8}(\.\d{1,2})?$/.test(form.outsideLabCharges)) throw new BadRequestException("Box 20: enter the outside lab charges as an amount, such as 125.00.");
  if (form.facility?.npi && !/^\d{10}$/.test(form.facility.npi)) throw new BadRequestException("Box 32a: an NPI has 10 digits.");
  for (const [from, to, box] of [[form.unableToWorkFrom, form.unableToWorkTo, "16"], [form.hospitalizedFrom, form.hospitalizedTo, "18"]] as const) {
    if (from && to && from > to) throw new BadRequestException(`Box ${box}: the "to" date is before the "from" date.`);
  }
  if (form.resubmissionCode && !form.originalReference) throw new BadRequestException("Box 22: a replacement or void needs the payer's original reference number.");
  return JSON.parse(JSON.stringify(form)) as PaperForm;
}

type FormForChecks = {
  insured: { memberId: string | null; firstName: string; lastName: string; relationship: string };
  patient: { firstName: string; lastName: string; dateOfBirth: Date | string | null; sex: string; address: string | null; city: string | null; region: string | null; postalCode: string | null };
  payer: { name: string | null };
  diagnoses: Array<{ code: string }>;
  lines: Array<{ lineNumber: number; code: string; pointers: string[]; charge: string; units: number; placeOfService: string; renderingNpi: string | null }>;
  billingProvider: { name: string; npi: string | null; taxId: string | null; address: string | null; city: string | null; postalCode: string | null };
  renderingProvider: { name: string };
  referringProvider: { name: string; npi: string | null } | null;
  paper: PaperForm;
};

/**
 * Boxes a payer needs filled in before it will accept the claim. These are the required boxes
 * from the NUCC instructions; individual payers can ask for more.
 */
export function cms1500Problems(form: FormForChecks): Array<{ box: string; message: string }> {
  const problems: Array<{ box: string; message: string }> = [];
  const need = (ok: unknown, box: string, message: string) => { if (!ok) problems.push({ box, message }); };
  need(form.payer.name, "Header", "Choose the insurance company (payer).");
  need(form.insured.memberId, "1a", "Insured's ID number is missing (from the patient's insurance).");
  need(form.patient.lastName && form.patient.firstName, "2", "Patient's name is missing.");
  need(form.patient.dateOfBirth, "3", "Patient's date of birth is missing.");
  need(form.patient.sex === "M" || form.patient.sex === "F", "3", "Patient's sex is missing.");
  need(form.insured.lastName, "4", "Insured's name is missing (set the policy holder on the insurance).");
  need(form.patient.address && form.patient.city && form.patient.postalCode, "5", "Patient's address, city and ZIP code are needed.");
  if (form.insured.relationship !== "18") need(form.paper.insuredDateOfBirth, "11a", "Insured's date of birth is needed when the insured isn't the patient.");
  need(form.diagnoses.length, "21", "Add at least one ICD-10 diagnosis to the visit.");
  if (form.diagnoses.length > 12) problems.push({ box: "21", message: "A CMS-1500 holds 12 diagnoses. Keep the 12 that these services treat." });
  if (form.referringProvider) need(/^\d{10}$/.test(form.referringProvider.npi ?? ""), "17b", "The referring provider needs a 10-digit NPI.");
  need(form.lines.length, "24", "Add at least one service line.");
  for (const line of form.lines) {
    const at = `24 line ${line.lineNumber}`;
    need(line.code, at, `Line ${line.lineNumber}: CPT/HCPCS code is missing.`);
    need(line.pointers.length, at, `Line ${line.lineNumber}: point it to a diagnosis (24E).`);
    need(Number(line.charge) > 0, at, `Line ${line.lineNumber}: the charge must be more than 0.`);
    need(line.units > 0, at, `Line ${line.lineNumber}: units must be more than 0.`);
    need(/^\d{2}$/.test(line.placeOfService), at, `Line ${line.lineNumber}: place of service (24B) needs a 2-digit code.`);
    need(/^\d{10}$/.test(line.renderingNpi ?? ""), at, `Line ${line.lineNumber}: the rendering provider's NPI (24J) is missing.`);
  }
  need(form.billingProvider.taxId, "25", "Federal tax ID (EIN) is missing. Add it in Hospital Settings.");
  need(form.renderingProvider.name, "31", "Signing physician is missing.");
  need(form.billingProvider.address && form.billingProvider.city && form.billingProvider.postalCode, "33", "Billing provider's address is missing. Add it in Hospital Settings.");
  need(/^\d{10}$/.test(form.billingProvider.npi ?? ""), "33a", "Billing provider's NPI is missing. Add it in Hospital Settings.");
  return problems;
}
