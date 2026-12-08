// API › AI assistant › ai · helper · used by: all portals (MedBot)
/**
 * Wording that may describe a medical or mental-health emergency, in English, Roman Urdu
 * and Urdu. Checked on the server before anything else, so the guidance never waits for
 * a lookup, an AI provider, a message limit or a paid plan. Deliberately broad: a false
 * alarm only shows the guidance; a miss could delay care.
 */

import { FIRST_AID, type FirstAidTopic } from "./assistant/first-aid";

/** Always stops the chat, however it's worded. */
const CRISIS: RegExp[] = [
  /\b(suicid\w*|kill (myself|me|himself|herself)|end (my|it) (life|all)|(want|wish|going) to die|wish i (was|were) dead|better off dead|self[- ]?harm\w*|(hurt(ing)?|cut(ting)?|burn(ing)?|harm(ing)?) (myself|himself|herself))\b/i,
  /\b(overdos(e|ed|ing)|poison(ed|ing)?|(swallowed|drank) (pills|tablets|bleach|acid|poison)|took too many (pills|tablets)|zeher|zehar|zehr)\b/i,
  /\b(khud ?kushi|khud ?khushi|marna chah\w*|mar jana chah\w*|jaan (dena|deni|de du\w*)|zindagi khat?am)\b/i,
  /خودکشی|خود کشی|مرنا چاہت|مر جانا چاہت|جان دے|جان لے لو|زندگی ختم|زہر/,
];

const EMERGENCY: RegExp[] = [
  /\bchest (pains?|pressure|tightness|hurts?|is (tight|hurting))\b|\b(pain|pressure|tightness|tight|heaviness) in (my|the|his|her) chest\b/i,
  /\b(can'?t|cannot|can not|unable to|hard to|trouble|struggling to|difficulty|not able to) (breathe?|breathing)\b/i,
  /\b(short(ness)? of breath|breathless\w*|not breathing|stopped breathing|choking|gasping|(lips|face) (is |are )?(turning )?blue|blue lips)\b/i,
  /\b(heart attacks?|strokes?|seizures?|convulsions?|having (a fit|fits)|unconscious|passed out|fainted|collapsed|unresponsive|(can'?t|won'?t|not) wak(e|ing) up)\b/i,
  /\b(face|arm|leg|mouth) (is |are |feels? |went )?(drooping|numb|weak|paraly[sz]ed)\b|\bslurred speech\b|\bsudden(ly)?( \w+){0,3} (weakness|numbness|confusion|vision loss|blind\w*|can'?t (see|speak|move))\b/i,
  /\bworst headache\b|\bstiff neck\b.*\bfever\b|\bfever\b.*\bstiff neck\b/i,
  /\b(severe|heavy|uncontroll\w+|non-?stop|won'?t stop|can'?t stop( the)?) bleeding\b|\bbleeding (heavily|a lot|badly|won'?t stop|and pregnant|while pregnant)\b|\bpregnan\w*\b.*\bbleeding\b/i,
  /\b(vomit\w*|cough\w*|throwing up) (up )?blood\b|\bblood in (my |the )?(vomit)\b/i,
  /\b(anaphyla\w*|(throat|tongue) (is )?(closing|swelling|swollen)|severe allergic reactions?)\b/i,
  /\b(snake ?bites?|bitten by a snake|electrocuted|electric shock|drown(ed|ing)|severe burns?|badly burn(ed|t)|gun ?shot|stabbed|hit by a (car|bus|bike|truck)|head injur(y|ies)|car accident|road accident)\b/i,
  /\b(emergenc(y|ies)(?! (contact|phone|details))|call 911|911|1122|ambulances?)\b/i,
  // Red flags from MedSync's first-aid guide.
  /\b(electrical|electric|chemical|acid) burns?\b|\bburn(s|ed|t)? (on|to) (my|the|his|her|their|a|our) (face|hands?|feet|genitals)\b/i,
  /\b(chemical|acid|bleach)\b.{0,30}\b(in|into) (my|the|his|her|their|an?) eyes?\b|\b(lost|losing|loss of) (my |his |her )?(vision|sight)\b/i,
  /\brash\b.{0,40}\b(does ?n[o']?t|doesn'?t|won'?t|not) (fade|go away under (a )?(glass|pressure))\b|\bnon-?blanching rash\b/i,
  /\b(swollen|swelling) (lips|tongue|throat)\b|\b(lips|tongue|throat) (is |are )?(swelling|swollen)\b/i,
  /\b(cardiac arrest|heart (has )?stopped|no pulse|start(ed)? cpr|need cpr)\b/i,
  // Roman Urdu
  /\b(seen[ae]y?|chh?aati|chati) (m[ae]i?n?|me|mein) (\w+ )?(dard|takleef|jalan|bojh|dabao)\b/i,
  /\b(sa+n?s|saans|sans) (\w+ ){0,3}(nahi|nahin|nhi|ruk|phool|takleef|mushkil|dushwari)\w*/i,
  /\b(dil ka daura|dil ka dora|heart attack|falij|faalij|be ?hosh\w*|mirgi|daur[ae] par\w*)\b/i,
  /\b(khoon|khun) (\w+ ){0,3}(band nahi|band nhi|nahi ruk|nhi ruk|beh raha|bah raha|ki ulti)\w*|\b(bohat|bahut|boht|bht|zyada) (khoon|khun)\b|\bkhoon ki ulti\b/i,
  /\b(saanp|sanp) (ne )?(kaat|kat)\w*|\bcurrent (lag|laga)\w*/i,
  // Urdu
  /(سینے|چھاتی) (میں|پر) ?\S* ?(درد|تکلیف|دباؤ|بوجھ)|سانس \S* ?\S* ?(نہیں|رک|پھول|تکلیف|مشکل|دشواری)/,
  /دل کا دورہ|فالج|بے ?ہوش|مرگی|دورہ پڑ|دورے پڑ/,
  /خون \S* ?\S* ?(بند نہیں|نہیں رک|بہہ رہا)|(بہت|زیادہ) خون|خون کی (الٹی|قے)|سانپ نے|کرنٹ لگ|ایمبولینس|ایمرجنسی/,
];

/** Only a general question, such as "What is a stroke?" or "How can strokes be prevented?" */
const LEARNING = /^(please )?(what (is|are|does|causes?)|define|explain|meaning of|tell me about|how (is|are|can|do|does) .*\b(prevent\w*|diagnos\w*|work)|(signs|symptoms|causes) of|information (on|about))\b/i;
/** Someone may be ill now. */
const PERSONAL = /\b(i|i'?m|i'?ve|im|me|my|mine|we|our|he|she|him|his|her|they|someone|somebody|baby|child|son|daughter|wife|husband|mother|father|mom|mum|dad|friend|patient|now|right now|today|suddenly|just|help|having|feel\w*|happening|urgent\w*|immediately)\b/i;

/**
 * STOP: show the guidance and nothing else.
 * INFO: a general question about an emergency. Show the guidance first, then the answer.
 */
export type EmergencyLevel = "STOP" | "INFO";

export function assessEmergency(text: string): EmergencyLevel | null {
  // Phones often type curly apostrophes, and extra spaces shouldn't hide a match.
  const message = text.replace(/[’‘`´]/g, "'").replace(/\s+/g, " ").trim();
  if (CRISIS.some((pattern) => pattern.test(message))) return "STOP";
  if (!EMERGENCY.some((pattern) => pattern.test(message))) return null;
  return LEARNING.test(message) && !PERSONAL.test(message) ? "INFO" : "STOP";
}

/** Someone may hurt themselves. Only crisis support is shown then, never first-aid steps. */
export function isSelfHarm(text: string): boolean {
  const message = text.replace(/[’‘`´]/g, "'").replace(/\s+/g, " ").trim();
  return [CRISIS[0], CRISIS[2], /خودکشی|خود کشی|مرنا چاہت|مر جانا چاہت|جان دے|جان لے لو|زندگی ختم/].some((pattern) => pattern.test(message));
}

/**
 * Which first-aid topic helps while waiting for the ambulance. Most specific first. Only clear
 * matches: a wrong set of steps is worse than none, so "can't breathe" alone shows none.
 */
const WHILE_YOU_WAIT: Array<[RegExp, string]> = [
  [/\b(not breathing|stopped breathing|isn'?t breathing|no pulse|cardiac arrest|heart (has )?stopped|cpr)\b|\bsa+n?s (nahi|nahin|nhi) (aa?|chal) (rahi|raha)\b/i, "FA-001"],
  [/\b(choking|chok(ed|es) on|food (is )?stuck|something stuck in (his|her|my|their) throat)\b/i, "FA-002"],
  [/\b(anaphyla\w*|epi-?pen|adrenaline|(throat|tongue|lips|face) (is |are )?(closing|swelling|swollen)|(swollen|swelling) (lips|tongue|throat)|severe allergic reactions?)\b/i, "FA-012"],
  [/\b(strokes?|face (is )?drooping|drooping face|slurred speech|falij|faalij)\b|\b(face|arm|leg) (is |went |feels? )?(numb|weak|paraly[sz]ed)\b|فالج/i, "FA-016"],
  [/\b(heart attacks?|dil ka dau?ra)\b|\bchest (pains?|pressure|tightness|hurts?)\b|\b(pain|pressure|tightness|heaviness) in (my|the|his|her) chest\b|\b(seen[ae]y?|chh?aati|chati) (m[ae]i?n?|me|mein) (\w+ )?(dard|dabao|bojh)\b|دل کا دورہ|(سینے|چھاتی) (میں|پر) ?\S* ?(درد|دباؤ|بوجھ)/i, "FA-017"],
  [/\b(seizures?|convulsions?|having (a fit|fits)|fitting|epilep\w*|mirgi)\b|\bdaur[ae] par\w*|مرگی|دورہ پڑ|دورے پڑ/i, "FA-015"],
  [/\b(poison(ed|ing)?|overdos(e|ed|ing)|swallowed (bleach|acid|chemicals?|poison|batter(y|ies))|drank (bleach|acid|poison|kerosene|petrol)|took too many (pills|tablets)|zeh?a?r)\b/i, "FA-018"],
  [/\b(severe|heavy|uncontroll\w+|non-?stop|won'?t stop|can'?t stop( the)?) bleeding\b|\bbleeding (heavily|a lot|badly|won'?t stop)\b|\b(deep cut|blood (is )?(spurting|pouring))\b|\b(khoon|khun) (\w+ ){0,3}(band nahi|band nhi|nahi ruk|nhi ruk|beh raha|bah raha)\w*|\b(bohat|bahut|boht|bht|zyada) (khoon|khun)\b/i, "FA-003"],
  [/\b(chemical|acid|bleach)\b.{0,30}\b(in|into) (my|the|his|her|their|an?) eyes?\b/i, "FA-024"],
  [/\b(severe burns?|badly burn(ed|t)|(chemical|acid) burns?|scald(ed|s)?|burn(s|ed|t)? (on|to) (my|the|his|her|their|a|our) (face|hands?|feet|genitals))\b/i, "FA-005"],
  [/\b(head injur(y|ies)|hit (my|his|her|their) head|banged (my|his|her|their) head|concussion)\b/i, "FA-020"],
  [/\b(asthma|wheez\w*|inhaler)\b/i, "FA-014"],
  [/\b(low (blood )?sugar|hypo(glycaemia|glycemia)?|sugar (is )?(very )?low)\b/i, "FA-021"],
  [/\b(heat ?stroke|sun ?stroke)\b/i, "FA-010"],
  [/\b(hypothermia)\b/i, "FA-011"],
  [/\b(fainted|passed out|fainting)\b/i, "FA-009"],
];

/** Babies need different CPR and choking steps, which the guide doesn't cover. */
const BABY = /\b(baby|babies|infant|newborn|toddler|under (1|one) (year|yr))\b|\b(bacha|bachay|bachi) (ne|ko)\b/i;

/** The first-aid topic for "while you wait for help", or null. Never for self-harm. */
export function emergencyFirstAid(text: string): FirstAidTopic | null {
  if (isSelfHarm(text)) return null;
  const message = text.replace(/[’‘`´]/g, "'").replace(/\s+/g, " ").trim();
  const match = WHILE_YOU_WAIT.find(([pattern]) => pattern.test(message));
  if (!match) return null;
  if (BABY.test(message) && (match[1] === "FA-001" || match[1] === "FA-002")) return null;
  return FIRST_AID.find((topic) => topic.id === match[1]) ?? null;
}

/** The guide's steps under the emergency message, word for word. */
export function whileYouWait(topic: FirstAidTopic): string {
  const steps = topic.whatToDo.map((step, index) => `${index + 1}. ${step}`).join("\n");
  const avoid = topic.doNot.length ? `\n\n**Do not:**\n${topic.doNot.map((line) => `- ${line.replace(/^Do not /, "")}`).join("\n")}` : "";
  return (
    `## While you wait for help: ${topic.title}\n${steps}${avoid}\n\n` +
    "Call for help first. Then follow the emergency operator's instructions over anything here. This is general first aid, not a diagnosis."
  );
}

/** Emergency numbers for where the hospital is. 911 and 988 work only in the US (911 and 988 also in Canada). */
export function emergencyGuidance(timeZone: string): string {
  if (timeZone === "Asia/Karachi") {
    return (
      "This could be an emergency. Call Rescue 1122 or the Edhi ambulance on 115 now, or go to the nearest hospital emergency department straight away. Don't wait for a reply here. " +
      "If you might hurt yourself, call 1122 or 115, or go to the nearest hospital now, and stay with someone you trust.\n" +
      "یہ ایمرجنسی ہو سکتی ہے۔ ابھی 1122 یا 115 پر کال کریں، یا فوراً قریبی ہسپتال کی ایمرجنسی میں جائیں۔ یہاں جواب کا انتظار نہ کریں۔"
    );
  }
  if (/^(America|US)\//.test(timeZone) || timeZone === "Pacific/Honolulu") {
    return (
      "This could be an emergency. In the US, call 911 now; elsewhere, call your local emergency number. You can also go to the nearest emergency room. Don't wait for a reply here. " +
      "If you're thinking about suicide or self-harm, call or text 988 (Suicide & Crisis Lifeline, US) right now."
    );
  }
  return (
    "This could be an emergency. Call your local emergency number now, or go to the nearest hospital emergency department straight away. Don't wait for a reply here. " +
    "If you might hurt yourself, call your local emergency number now and stay with someone you trust."
  );
}
