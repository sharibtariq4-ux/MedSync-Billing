// API › Clinical care › encounters · helper · used by: Doctor and Biller
/**
 * Code formats. ICD-10-CM and HCPCS are also checked against the loaded CMS code
 * sets; CPT is AMA-licensed, so it is only checked for shape and its description
 * comes from the practice.
 */
export const DIAGNOSIS_SYSTEMS = ["ICD10CM"] as const;
export const PROCEDURE_SYSTEMS = ["CPT", "HCPCS"] as const;
export type ProcedureSystem = (typeof PROCEDURE_SYSTEMS)[number];

/** CMS-1500 limits: 12 diagnoses per claim, 4 diagnosis pointers and 4 modifiers per line. */
export const MAX_DIAGNOSES = 12;
export const MAX_POINTERS = 4;
export const MAX_MODIFIERS = 4;

/** "e11.9" → "E119". */
export function normalizeCode(code: string): string {
  return code.replace(/[\s.]/g, "").toUpperCase();
}

/** "E119" → "E11.9"; other systems are shown as stored. */
export function displayCode(system: string, code: string): string {
  return system === "ICD10CM" && code.length > 3 ? `${code.slice(0, 3)}.${code.slice(3)}` : code;
}

export function isIcd10cmFormat(code: string): boolean {
  return /^[A-Z][0-9A-Z]{2,6}$/.test(code);
}

/** Category I (99213), Category II (1036F), Category III (0042T) and PLA (0001U) codes. */
export function isCptFormat(code: string): boolean {
  return /^(\d{5}|\d{4}[FTU])$/.test(code);
}

export function isHcpcsFormat(code: string): boolean {
  return /^[A-V]\d{4}$/.test(code);
}

export function isModifierFormat(modifier: string): boolean {
  return /^[0-9A-Z]{2}$/.test(modifier);
}
