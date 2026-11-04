/**
 * Wording that may describe a medical or mental-health emergency. Checked on the
 * server before MedBot replies to a patient, so emergency guidance appears even if
 * the AI provider is slow or unavailable. Deliberately broad: a false positive
 * only shows the guidance; a miss could delay care.
 */
const EMERGENCY_PATTERNS: RegExp[] = [
  /\bchest (pain|pressure|tightness)\b/i,
  /\b(can'?t|cannot|unable to|hard to|trouble|struggling to) breathe?\b/i,
  /\b(short(ness)? of breath|difficulty breathing|not breathing|stopped breathing|choking)\b/i,
  /\b(heart attack|stroke|seizure|unconscious|passed out|fainted|collapsed|unresponsive)\b/i,
  /\b(face|arm) (is )?(drooping|numb)\b|\bslurred speech\b/i,
  /\b(severe|heavy|uncontrollable|won'?t stop) bleeding\b|\bbleeding (heavily|a lot|won'?t stop)\b/i,
  /\b(overdos(e|ed|ing)|poison(ed|ing)?|swallowed (pills|bleach))\b/i,
  /\b(anaphyla\w*|throat (is )?(closing|swelling)|severe allergic reaction)\b/i,
  /\b(suicid\w*|kill (myself|me)|end (my|it) (life|all)|want to die|self[- ]harm|hurt(ing)? myself)\b/i,
  /\b(emergency|911|ambulance)\b/i,
];

export function looksLikeEmergency(text: string): boolean {
  return EMERGENCY_PATTERNS.some((pattern) => pattern.test(text));
}

export const EMERGENCY_GUIDANCE =
  "If this is a medical emergency, call 911 (or your local emergency number) now or go to the nearest emergency room. " +
  "If you are thinking about suicide or self-harm, call or text 988 (Suicide & Crisis Lifeline, US) right now. " +
  "MedBot can't assess symptoms or give medical advice.";
