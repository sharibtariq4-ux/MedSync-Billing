// API › Revenue cycle › billing · helper · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Codes and checks for institutional (UB-04) claims.
import { BadRequestException } from "@nestjs/common";
import { isIcd10cmFormat, normalizeCode } from "../../clinical-care/encounters/code-format";
import { isValidNpi } from "./billing-rules";

/**
 * Institutional claims (UB-04 paper form, 837I electronic): what facilities such as
 * rural health clinics, FQHCs, hospital outpatient departments and critical access
 * hospitals bill. Code lists follow the NUBC UB-04 data specifications; only the
 * codes a clinic or small facility commonly uses are offered as choices, but any
 * well-formed code can be entered.
 */

/** Type of bill, digits 2-3 (facility type + bill classification). The frequency digit comes from the claim. */
export const FACILITY_TYPES: Record<string, string> = {
  "11": "Hospital inpatient (Part A)",
  "12": "Hospital inpatient (Part B only)",
  "13": "Hospital outpatient",
  "14": "Hospital, non-patient (reference lab)",
  "18": "Hospital swing bed",
  "21": "Skilled nursing facility, inpatient",
  "22": "Skilled nursing facility, inpatient (Part B)",
  "23": "Skilled nursing facility, outpatient",
  "32": "Home health (Part B)",
  "34": "Home health, other",
  "71": "Rural health clinic (RHC)",
  "72": "Hospital-based or independent renal dialysis",
  "73": "Freestanding clinic",
  "74": "Outpatient rehabilitation facility (ORF)",
  "75": "Comprehensive outpatient rehabilitation facility (CORF)",
  "76": "Community mental health center",
  "77": "Federally qualified health center (FQHC)",
  "81": "Hospice (non-hospital based)",
  "82": "Hospice (hospital based)",
  "83": "Ambulatory surgery center (hospital outpatient)",
  "85": "Critical access hospital",
};

export const ADMISSION_TYPES: Record<string, string> = {
  "1": "Emergency",
  "2": "Urgent",
  "3": "Elective",
  "4": "Newborn",
  "5": "Trauma",
  "9": "Information not available",
};

/** Point of origin for admission or visit (UB-04 FL 15). */
export const ADMISSION_SOURCES: Record<string, string> = {
  "1": "Non-health care facility (home, physician referral)",
  "2": "Clinic or physician's office",
  "4": "Transfer from a hospital",
  "5": "Transfer from a SNF, ICF or assisted living",
  "6": "Transfer from another health care facility",
  "8": "Court or law enforcement",
  "9": "Information not available",
  D: "Transfer within the same hospital (separate claim)",
  E: "Transfer from an ambulatory surgery center",
  F: "Transfer from hospice",
};

/** Patient discharge status (UB-04 FL 17). */
export const PATIENT_STATUSES: Record<string, string> = {
  "01": "Discharged home or self-care (routine)",
  "02": "Discharged to a short-term hospital",
  "03": "Discharged to a skilled nursing facility",
  "04": "Discharged to an intermediate care facility",
  "05": "Discharged to a designated cancer center or children's hospital",
  "06": "Discharged home with home health care",
  "07": "Left against medical advice",
  "09": "Admitted as an inpatient to this hospital",
  "20": "Expired",
  "21": "Discharged to court or law enforcement",
  "30": "Still a patient",
  "43": "Discharged to a federal hospital",
  "50": "Hospice, home",
  "51": "Hospice, medical facility",
  "62": "Discharged to an inpatient rehabilitation facility",
  "63": "Discharged to a long-term care hospital",
  "65": "Discharged to a psychiatric hospital",
};

export type InstitutionalDetails = {
  facilityCode: string;
  statementFrom: string;
  statementTo: string;
  admissionDate: string | null;
  admissionHour: string | null;
  dischargeHour: string | null;
  admissionType: string | null;
  admissionSource: string | null;
  patientStatus: string;
  /** ICD-10-CM without the dot. */
  admittingDiagnosis: string | null;
  reasonForVisit: string[];
  conditionCodes: string[];
  occurrenceCodes: Array<{ code: string; date: string }>;
  valueCodes: Array<{ code: string; amount: string }>;
  operatingProvider: { name: string; npi: string } | null;
  /* Inpatient details. Missing on claims saved before these were added. */
  /** 3-digit diagnosis-related group. */
  drg?: string | null;
  /** ICD-10-PCS, principal procedure first. */
  procedures?: Array<{ code: string; date: string }>;
  occurrenceSpans?: Array<{ code: string; from: string; to: string }>;
  /** Present on admission, by ICD-10-CM code without the dot. */
  presentOnAdmission?: Record<string, PoaIndicator>;
};

/** Y yes, N no, U not documented, W can't be determined. Codes exempt from reporting are left out. */
export const POA_INDICATORS = ["Y", "N", "U", "W"] as const;
export type PoaIndicator = (typeof POA_INDICATORS)[number];
const DRG_TYPES = ["11"];

export type InstitutionalInput = Partial<Omit<InstitutionalDetails, "valueCodes">> & {
  valueCodes?: Array<{ code: string; amount: string | number }>;
};

/** Inpatient bill types need admission date/hour, admission type and source, and an admitting diagnosis. */
export function isInpatient(facilityCode: string): boolean {
  return ["11", "12", "18", "21", "22", "41", "42", "61", "62", "65", "66", "86"].includes(facilityCode);
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HOUR = /^([01]\d|2[0-3])$/;
const validDate = (value: string) => DATE.test(value) && !Number.isNaN(new Date(`${value}T12:00:00Z`).getTime()) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;

export const MAX_CONDITION_CODES = 11;
export const MAX_OCCURRENCE_CODES = 8;
export const MAX_VALUE_CODES = 12;
export const MAX_REASON_FOR_VISIT = 3;
export const MAX_PROCEDURES = 6;
export const MAX_OCCURRENCE_SPANS = 4;

/** Starting details when a claim is switched to institutional: the visit date and a routine discharge. */
export function defaultInstitutional(serviceDate: Date, facilityCode = "13"): InstitutionalDetails {
  const day = serviceDate.toISOString().slice(0, 10);
  return {
    facilityCode,
    statementFrom: day,
    statementTo: day,
    admissionDate: null,
    admissionHour: null,
    dischargeHour: null,
    admissionType: null,
    admissionSource: null,
    patientStatus: "01",
    admittingDiagnosis: null,
    reasonForVisit: [],
    conditionCodes: [],
    occurrenceCodes: [],
    valueCodes: [],
    operatingProvider: null,
    drg: null,
    procedures: [],
    occurrenceSpans: [],
    presentOnAdmission: {},
  };
}

/** Checks and cleans what the biller entered. Throws a readable error for anything malformed. */
export function normalizeInstitutional(input: InstitutionalInput, base: InstitutionalDetails): InstitutionalDetails {
  // Fields left out (undefined) keep their saved value; null clears an optional field.
  const provided = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
  const merged = { ...base, ...provided } as InstitutionalInput & InstitutionalDetails;
  const out = { ...base };

  const facility = String(merged.facilityCode ?? "").trim();
  if (!/^[1-8]\d$/.test(facility)) throw new BadRequestException("Choose the type of bill (facility type), for example 13 for hospital outpatient or 71 for a rural health clinic.");
  out.facilityCode = facility;

  for (const key of ["statementFrom", "statementTo"] as const) {
    const value = String(merged[key] ?? "").trim();
    if (!validDate(value)) throw new BadRequestException("Enter the statement period (from and through dates).");
    out[key] = value;
  }
  if (out.statementTo < out.statementFrom) throw new BadRequestException("The statement period ends before it starts.");

  const admissionDate = String(merged.admissionDate ?? "").trim();
  if (admissionDate && !validDate(admissionDate)) throw new BadRequestException("The admission date isn't a valid date.");
  if (admissionDate && admissionDate > out.statementFrom) throw new BadRequestException("The admission date can't be after the statement period starts.");
  out.admissionDate = admissionDate || null;

  for (const key of ["admissionHour", "dischargeHour"] as const) {
    const raw = String(merged[key] ?? "").trim();
    const value = raw.length === 1 ? `0${raw}` : raw;
    if (value && !HOUR.test(value)) throw new BadRequestException(`The ${key === "admissionHour" ? "admission" : "discharge"} hour is 00 to 23.`);
    out[key] = value || null;
  }

  const admissionType = String(merged.admissionType ?? "").trim();
  if (admissionType && !(admissionType in ADMISSION_TYPES)) throw new BadRequestException("Choose a valid admission type.");
  out.admissionType = admissionType || null;

  const source = String(merged.admissionSource ?? "").trim().toUpperCase();
  if (source && !/^[0-9A-Z]$/.test(source)) throw new BadRequestException("The point of origin is one letter or digit.");
  out.admissionSource = source || null;

  const status = String(merged.patientStatus ?? "").trim();
  if (!/^\d{2}$/.test(status)) throw new BadRequestException("Choose the patient's discharge status (01 for a routine outpatient visit).");
  out.patientStatus = status;

  const icd = (value: string, label: string) => {
    const code = normalizeCode(value);
    if (!isIcd10cmFormat(code)) throw new BadRequestException(`${label}: "${value}" isn't an ICD-10-CM code.`);
    return code;
  };
  out.admittingDiagnosis = merged.admittingDiagnosis?.trim() ? icd(merged.admittingDiagnosis, "Admitting diagnosis") : null;
  const reasons = (merged.reasonForVisit ?? []).map((code) => code.trim()).filter(Boolean);
  if (reasons.length > MAX_REASON_FOR_VISIT) throw new BadRequestException(`Enter at most ${MAX_REASON_FOR_VISIT} reason-for-visit diagnoses.`);
  out.reasonForVisit = [...new Set(reasons.map((code) => icd(code, "Reason for visit")))];

  const conditions = (merged.conditionCodes ?? []).map((code) => code.trim().toUpperCase()).filter(Boolean);
  if (conditions.length > MAX_CONDITION_CODES) throw new BadRequestException(`A UB-04 holds ${MAX_CONDITION_CODES} condition codes.`);
  if (conditions.some((code) => !/^[0-9A-Z]{2}$/.test(code))) throw new BadRequestException("Condition codes are 2 letters or digits (for example 07 or A1).");
  out.conditionCodes = [...new Set(conditions)];

  const occurrences = (merged.occurrenceCodes ?? []).filter((row) => row.code?.trim() || row.date?.trim());
  if (occurrences.length > MAX_OCCURRENCE_CODES) throw new BadRequestException(`A UB-04 holds ${MAX_OCCURRENCE_CODES} occurrence codes.`);
  out.occurrenceCodes = occurrences.map((row) => {
    const code = row.code.trim().toUpperCase();
    if (!/^[0-9A-Z]{2}$/.test(code)) throw new BadRequestException("Occurrence codes are 2 letters or digits (for example 11 for onset of symptoms).");
    if (!validDate(row.date?.trim() ?? "")) throw new BadRequestException(`Occurrence code ${code} needs a date.`);
    return { code, date: row.date.trim() };
  });

  const spans = (merged.occurrenceSpans ?? []).filter((row) => row.code?.trim() || row.from?.trim() || row.to?.trim());
  if (spans.length > MAX_OCCURRENCE_SPANS) throw new BadRequestException(`A UB-04 holds ${MAX_OCCURRENCE_SPANS} occurrence spans.`);
  out.occurrenceSpans = spans.map((row) => {
    const code = row.code.trim().toUpperCase();
    if (!/^[0-9A-Z]{2}$/.test(code)) throw new BadRequestException("Occurrence span codes are 2 letters or digits (for example 74).");
    const [from, to] = [row.from?.trim() ?? "", row.to?.trim() ?? ""];
    if (!validDate(from) || !validDate(to)) throw new BadRequestException(`Occurrence span ${code} needs from and through dates.`);
    if (to < from) throw new BadRequestException(`Occurrence span ${code} ends before it starts.`);
    return { code, from, to };
  });

  const drg = String(merged.drg ?? "").trim();
  if (drg && !/^\d{3}$/.test(drg)) throw new BadRequestException("A DRG is 3 digits, for example 470.");
  out.drg = drg || null;

  const procedures = (merged.procedures ?? []).filter((row) => row.code?.trim() || row.date?.trim());
  if (procedures.length > MAX_PROCEDURES) throw new BadRequestException(`A UB-04 holds ${MAX_PROCEDURES} procedures.`);
  out.procedures = procedures.map((row) => {
    const code = row.code.trim().toUpperCase();
    // ICD-10-PCS never uses the letters I or O.
    if (!/^[0-9A-HJ-NP-Z]{7}$/.test(code)) throw new BadRequestException(`"${row.code}" isn't an ICD-10-PCS code (7 letters and digits, never I or O).`);
    if (!validDate(row.date?.trim() ?? "")) throw new BadRequestException(`Procedure ${code} needs a date.`);
    return { code, date: row.date.trim() };
  });

  out.presentOnAdmission = Object.fromEntries(
    Object.entries(merged.presentOnAdmission ?? {}).filter(([, value]) => value).map(([code, value]) => {
      if (!POA_INDICATORS.includes(value)) throw new BadRequestException("Present on admission is Y, N, U or W.");
      return [icd(code, "Present on admission"), value];
    }),
  );

  const values = (merged.valueCodes ?? []).filter((row) => String(row.code ?? "").trim() || String(row.amount ?? "").trim());
  if (values.length > MAX_VALUE_CODES) throw new BadRequestException(`A UB-04 holds ${MAX_VALUE_CODES} value codes.`);
  out.valueCodes = values.map((row) => {
    const code = String(row.code).trim().toUpperCase();
    if (!/^[0-9A-Z]{2}$/.test(code)) throw new BadRequestException("Value codes are 2 letters or digits (for example 01 or A1).");
    const value = Number(row.amount);
    if (!Number.isFinite(value) || value < 0 || value > 99_999_999) throw new BadRequestException(`Value code ${code} needs an amount.`);
    return { code, amount: value.toFixed(2) };
  });

  const operating = merged.operatingProvider;
  if (operating && operating.name?.trim()) {
    const npi = String(operating.npi ?? "").replace(/\D/g, "");
    if (!isValidNpi(npi)) throw new BadRequestException("Enter the operating physician's 10-digit NPI.");
    out.operatingProvider = { name: operating.name.trim().replace(/\s+/g, " ").slice(0, 120), npi };
  } else {
    out.operatingProvider = null;
  }
  return out;
}

/** Problems an institutional claim would be rejected for. Each is a scrubber error unless noted. */
export function institutionalProblems(
  details: InstitutionalDetails | null,
  claim: {
    serviceDate: Date;
    lines: Array<{ lineNumber: number; serviceCode: string; revenueCode: string | null }>;
    encounter?: { diagnoses: Array<{ code: string }> } | null;
  },
): Array<{ level: "error" | "warning"; message: string }> {
  const issues: Array<{ level: "error" | "warning"; message: string }> = [];
  if (!details) return [{ level: "error", message: "Enter the institutional claim details (type of bill, statement period, patient status)." }];
  const day = claim.serviceDate.toISOString().slice(0, 10);
  if (day < details.statementFrom || day > details.statementTo) {
    issues.push({ level: "error", message: `The date of service (${day}) is outside the statement period.` });
  }
  if (isInpatient(details.facilityCode)) {
    if (!details.admissionDate || !details.admissionHour) issues.push({ level: "error", message: "Inpatient claims need the admission date and hour." });
    if (!details.admissionType || !details.admissionSource) issues.push({ level: "error", message: "Inpatient claims need the admission type and point of origin." });
    if (!details.admittingDiagnosis) issues.push({ level: "error", message: "Inpatient claims need an admitting diagnosis." });
    if (details.patientStatus !== "30" && !details.dischargeHour) issues.push({ level: "error", message: "Enter the discharge hour (the patient status isn't \"still a patient\")." });
    if (DRG_TYPES.includes(details.facilityCode) && !details.drg) {
      issues.push({ level: "warning", message: "No DRG is entered. Payers that pay by DRG may require it or work it out themselves." });
    }
    const missing = (claim.encounter?.diagnoses ?? []).filter((diagnosis) => !details.presentOnAdmission?.[diagnosis.code.replace(/\./g, "")]);
    if (missing.length) {
      issues.push({ level: "warning", message: `Present on admission is blank for ${missing.map((diagnosis) => diagnosis.code).join(", ")}. Leave it blank only for codes that are exempt.` });
    }
    if (details.procedures?.length && !details.operatingProvider) issues.push({ level: "error", message: "Add the operating physician: the claim lists procedures." });
  } else if (details.procedures?.length) {
    issues.push({ level: "error", message: "ICD-10-PCS procedures are for inpatient claims only. Outpatient services use CPT or HCPCS lines." });
  } else if (["1", "2", "5"].includes(details.admissionType ?? "") && !details.reasonForVisit.length) {
    issues.push({ level: "error", message: "Unscheduled outpatient visits (emergency, urgent or trauma) need a reason-for-visit diagnosis." });
  }
  for (const procedure of details.procedures ?? []) {
    // Payers accept procedures up to three days before admission.
    const earliest = new Date(`${details.admissionDate ?? details.statementFrom}T12:00:00Z`);
    earliest.setUTCDate(earliest.getUTCDate() - 3);
    if (procedure.date > details.statementTo || procedure.date < earliest.toISOString().slice(0, 10)) {
      issues.push({ level: "error", message: `Procedure ${procedure.code} (${procedure.date}) is outside this stay.` });
    }
  }
  if (!details.admissionSource) issues.push({ level: "warning", message: "Most payers expect the point of origin (UB-04 box 15), usually 1 or 2 for a clinic visit." });
  for (const line of claim.lines) {
    if (!line.revenueCode) issues.push({ level: "error", message: `Line ${line.lineNumber} (${line.serviceCode}): add a revenue code.` });
    else if (!/^0\d{3}$/.test(line.revenueCode)) issues.push({ level: "error", message: `Line ${line.lineNumber}: revenue codes are 4 digits starting with 0.` });
  }
  return issues;
}

/**
 * A sensible revenue code for a service, used to fill lines when a claim becomes
 * institutional. The biller should confirm it against the payer's billing guide.
 */
export function suggestRevenueCode(codeSystem: string, code: string, facilityCode: string): string | null {
  const clinic = facilityCode === "71" || facilityCode === "77" ? "0521" : facilityCode === "76" ? "0900" : "0510";
  if (codeSystem === "HCPCS") {
    if (/^G00(08|09|10)$/.test(code)) return "0771";
    if (/^[JQ]/.test(code)) return "0636";
    if (/^G04(6[6-9]|70)$/.test(code)) return "0521";
    return null;
  }
  if (!/^\d{5}$/.test(code)) return null;
  const n = Number(code);
  if (n >= 99281 && n <= 99285) return "0450";
  if (n >= 99202 && n <= 99215) return clinic;
  if (n >= 99381 && n <= 99397) return clinic;
  if (n >= 90460 && n <= 90474) return "0771";
  if (n >= 90476 && n <= 90756) return "0636";
  if (n === 36415 || n === 36416) return "0300";
  if (n >= 80047 && n <= 84999) return "0301";
  if (n >= 85002 && n <= 85999) return "0305";
  if (n >= 86000 && n <= 86999) return "0302";
  if (n >= 87003 && n <= 87999) return "0306";
  if (n >= 88000 && n <= 89999) return "0310";
  if (n >= 93000 && n <= 93010) return "0730";
  if (n >= 70010 && n <= 76499) return "0320";
  if (n >= 76506 && n <= 76999) return "0402";
  if (n >= 97010 && n <= 97799) return "0420";
  if (n >= 90785 && n <= 90899) return "0900";
  if (n >= 10004 && n <= 69990) return "0510";
  return null;
}

/** Type of bill as printed in UB-04 box 4: leading 0, facility code, frequency. */
export function typeOfBill(details: InstitutionalDetails, frequencyCode: string): string {
  return `0${details.facilityCode}${frequencyCode}`;
}
