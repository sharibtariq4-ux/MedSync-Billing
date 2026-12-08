// API › Revenue cycle › billing · helper · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Built-in denial reason codes and their categories.
import { DenialCategory } from "@prisma/client";

/**
 * MedSync's starting map from common claim adjustment reason codes (CARC) to a
 * denial category. The wording is MedSync's own short summary, not the official
 * X12 code text; organizations can replace any entry or add codes in Billing
 * configuration.
 */
const C = DenialCategory;
export const BUILT_IN_REASON_CODES: Record<string, { category: DenialCategory; label: string }> = {
  "1": { category: C.OTHER, label: "Patient deductible (patient cost-sharing, not a payer denial)" },
  "2": { category: C.OTHER, label: "Patient coinsurance (patient cost-sharing, not a payer denial)" },
  "3": { category: C.OTHER, label: "Patient copay (patient cost-sharing, not a payer denial)" },
  "4": { category: C.CODING, label: "Modifier missing or doesn't fit the procedure" },
  "5": { category: C.CODING, label: "Procedure or bill type doesn't fit the place of service" },
  "6": { category: C.CODING, label: "Procedure doesn't fit the patient's age" },
  "7": { category: C.CODING, label: "Procedure doesn't fit the patient's sex" },
  "9": { category: C.CODING, label: "Diagnosis doesn't fit the patient's age" },
  "10": { category: C.CODING, label: "Diagnosis doesn't fit the patient's sex" },
  "11": { category: C.CODING, label: "Diagnosis doesn't support the procedure" },
  "16": { category: C.MISSING_INFO, label: "Claim is missing information or has billing errors" },
  "18": { category: C.DUPLICATE, label: "Duplicate claim or service" },
  "22": { category: C.ELIGIBILITY, label: "Another payer may be primary (coordination of benefits)" },
  "23": { category: C.OTHER, label: "Payment adjusted for what a prior payer paid" },
  "26": { category: C.ELIGIBILITY, label: "Service before coverage started" },
  "27": { category: C.ELIGIBILITY, label: "Service after coverage ended" },
  "29": { category: C.TIMELY_FILING, label: "Filing deadline passed" },
  "31": { category: C.ELIGIBILITY, label: "Payer can't identify the patient as a member" },
  "32": { category: C.ELIGIBILITY, label: "Dependent isn't eligible" },
  "33": { category: C.ELIGIBILITY, label: "Member has no dependent coverage" },
  "45": { category: C.OTHER, label: "Charge above the contracted or allowed amount" },
  "49": { category: C.MEDICAL_NECESSITY, label: "Routine or preventive service not covered" },
  "50": { category: C.MEDICAL_NECESSITY, label: "Payer considers the service not medically necessary" },
  "55": { category: C.MEDICAL_NECESSITY, label: "Payer considers the service experimental or investigational" },
  "96": { category: C.OTHER, label: "Non-covered charge" },
  "97": { category: C.BUNDLING, label: "Included in the payment for another service" },
  "107": { category: C.OTHER, label: "A related claim or service wasn't paid" },
  "109": { category: C.ELIGIBILITY, label: "Not covered by this payer; bill the correct payer" },
  "119": { category: C.OTHER, label: "Benefit maximum reached" },
  "125": { category: C.MISSING_INFO, label: "Submission or billing error" },
  "146": { category: C.CODING, label: "Diagnosis not valid on the date of service" },
  "151": { category: C.MEDICAL_NECESSITY, label: "Number or frequency of services not supported" },
  "167": { category: C.CODING, label: "Diagnosis isn't covered" },
  "170": { category: C.OTHER, label: "Not covered when billed by this type of provider" },
  "181": { category: C.CODING, label: "Procedure code not valid on the date of service" },
  "182": { category: C.CODING, label: "Modifier not valid on the date of service" },
  "185": { category: C.OTHER, label: "Rendering provider not eligible to perform the service" },
  "197": { category: C.AUTHORIZATION, label: "Prior authorization or precertification missing" },
  "198": { category: C.AUTHORIZATION, label: "Authorized amount or visits exceeded" },
  "204": { category: C.OTHER, label: "Not covered under the member's current plan" },
  "234": { category: C.BUNDLING, label: "Procedure isn't paid separately" },
  "236": { category: C.BUNDLING, label: "Procedure or modifier combination not allowed together" },
  "252": { category: C.MISSING_INFO, label: "More documentation needed" },
  B7: { category: C.OTHER, label: "Provider not certified for this service on this date" },
  B9: { category: C.ELIGIBILITY, label: "Patient is enrolled in hospice" },
  B15: { category: C.MEDICAL_NECESSITY, label: "Requires a qualifying service first" },
};

export const DENIAL_CATEGORY_LABELS: Record<DenialCategory, string> = {
  ELIGIBILITY: "Eligibility",
  AUTHORIZATION: "Authorization",
  CODING: "Coding",
  MEDICAL_NECESSITY: "Medical necessity",
  MISSING_INFO: "Missing information",
  TIMELY_FILING: "Timely filing",
  DUPLICATE: "Duplicate",
  BUNDLING: "Bundling",
  OTHER: "Other",
};

/** "CO-197", "co 197", "197" → "197"; "PR-B7" → "B7". Null when empty or malformed. */
export function normalizeReasonCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const code = raw.trim().toUpperCase().replace(/^(CO|PR|OA|PI|CR)[\s-]*/, "").replace(/^0+(?=\d)/, "");
  return /^[A-Z]?\d{1,4}$|^[A-Z]\d{0,3}$/.test(code) ? code : null;
}
