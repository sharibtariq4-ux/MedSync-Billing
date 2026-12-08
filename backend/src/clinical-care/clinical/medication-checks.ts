// API › Clinical care › clinical · helper · used by: Doctor and Patient (health record)
/**
 * Simple safety prompts when a medication or allergy is added: the same name, or a
 * well-known related group (for example amoxicillin with a penicillin allergy).
 * This is not a drug-interaction checker. That needs a licensed drug database, and
 * finding no match here doesn't mean a medication is safe.
 */
const GROUPS: Array<{ name: string; words: string[] }> = [
  { name: "penicillins", words: ["penicillin", "penicillins", "amoxicillin", "augmentin", "ampicillin", "unasyn", "dicloxacillin", "nafcillin", "oxacillin", "piperacillin", "zosyn"] },
  { name: "sulfonamide antibiotics", words: ["sulfa", "sulfonamide", "sulfonamides", "sulfamethoxazole", "bactrim", "septra", "sulfadiazine"] },
  { name: "NSAIDs", words: ["nsaid", "nsaids", "aspirin", "ibuprofen", "advil", "motrin", "naproxen", "aleve", "ketorolac", "toradol", "meloxicam", "diclofenac", "indomethacin"] },
];
/** Words that don't identify a drug. */
const COMMON = new Set(["acid", "allergy", "allergies", "tablet", "tablets", "capsule", "oral", "sodium", "potassium", "calcium", "hydrochloride", "extended", "release", "antibiotics", "antibiotic", "drugs", "drug", "vitamin", "with", "and"]);

export function drugWords(name: string): string[] {
  return name.toLowerCase().split(/[^a-z]+/).filter((word) => word.length >= 4 && !COMMON.has(word));
}

/** Why these two may be related, or null. */
export function related(first: string, second: string): string | null {
  const a = drugWords(first);
  const b = drugWords(second);
  if (a.some((word) => b.includes(word))) return "same name";
  const group = GROUPS.find((candidate) => a.some((word) => candidate.words.includes(word)) && b.some((word) => candidate.words.includes(word)));
  return group ? `both are ${group.name}` : null;
}

type Entry = { kind: string; name: string; reaction?: string | null };

export function safetyWarnings(adding: Entry, active: Entry[]): string[] {
  const warnings: string[] = [];
  for (const item of active) {
    const why = related(adding.name, item.name);
    if (!why) continue;
    if (adding.kind === "MEDICATION" && item.kind === "ALLERGY") {
      warnings.push(`Recorded allergy to ${item.name}${item.reaction ? ` (${item.reaction})` : ""}: ${why}.`);
    } else if (adding.kind === "ALLERGY" && item.kind === "MEDICATION") {
      warnings.push(`The patient currently takes ${item.name}: ${why}.`);
    } else if (adding.kind === "MEDICATION" && item.kind === "MEDICATION") {
      warnings.push(`Possible duplicate: the patient already takes ${item.name} (${why}).`);
    }
  }
  return warnings;
}
