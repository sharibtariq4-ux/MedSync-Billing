// API › AI assistant › ai · helper · used by: all portals (MedBot)
// What it does: Reads dates, times and periods from plain language and tolerates small typos.
import { addDays } from "../../../platform/common/zoned-time";

/**
 * How the built-in assistant reads a message. Roman Urdu and Urdu words become their English
 * ones, small spelling mistakes in known words are fixed, and dates and times are worked out
 * in the hospital's time zone. Nothing here uses a network or an AI model.
 */

/** Longer phrases come first, so "agle hafte" isn't read as two separate words. */
const PHRASES: Array<[RegExp, string]> = (
  [
    ["day after tomorrow|parson|parso|پرسوں", "dayaftertomorrow"],
    ["agl[aeiy] haft[ae]y?|اگلے ہفتے|اگلا ہفتہ", "next week"],
    ["pichl[aeiy] haft[ae]y?|پچھلے ہفتے", "last week"],
    ["is haft[ae]y?|اس ہفتے", "this week"],
    ["agl[aeiy] mah?in[ae]y?|اگلے مہینے", "next month"],
    ["pichl[aeiy] mah?in[ae]y?|پچھلے مہینے", "last month"],
    ["is mah?in[ae]y?|اس مہینے|اس ماہ", "this month"],
    ["is saal|اس سال", "this year"],
    ["pichl[aeiy] saal|پچھلے سال", "last year"],
    ["blood pressure|high bp|bp|بلڈ پریشر", "blood pressure"],
    ["follow[ -]?ups?", "followup"],
    ["check[ -]?ups?", "checkup"],
    ["no[ -]?shows?", "noshow"],
    ["re[ -]?schedul(e|ed|ing)", "reschedule"],
    ["health issue", "condition"],
    ["aaj|آج", "today"],
    ["kal|کل", "tomorrow"],
    ["meri|mera|mere|mujhe|mujhay|میری|میرا|میرے|مجھے", "my"],
    ["agli|agla|agle|اگلی|اگلا|اگلے", "next"],
    ["mulaqat|mulakat|apointment|appoinment|apointmnt|appt|ملاقات|اپوائنٹمنٹ|اپائنٹمنٹ", "appointment"],
    ["kab|کب", "when"],
    ["kitn[aeiy]|kitnay|کتنا|کتنے|کتنی", "how much"],
    ["kya hai|kia hai|kya hota hai|kia hota hai|کیا ہے|کیا ہوتا ہے", "what is"],
    ["kya|kia|کیا", "what"],
    ["batao|bataen|batain|bataye|bata do|دکھائیں|دکھاؤ|بتائیں|بتاؤ|dikhao|dikhaye|dikha do|dikhaen", "show"],
    ["daktar|doktor|docter|dr|ڈاکٹر", "doctor"],
    ["dawai|dawa|dawaiyan|dawaen|دوا|دوائی|دوائیں|ادویات", "medicine"],
    ["bukhar|bukhaar|بخار", "fever"],
    ["sugar ki bimari|sugar(?= (?:ki|ka|ke|hai|ho)(?![a-z]))|shugar|ziabetes|zayabetis|شوگر|ذیابیطس", "diabetes"],
    ["khansi|khaansi|کھانسی", "cough"],
    ["zukam|zukaam|nazla|nazlaa|زکام|نزلہ", "common cold"],
    ["sar dard|sir dard|sar mein dard|سر درد|سر میں درد", "headache"],
    ["pait dard|pet dard|pait mein dard|پیٹ درد|پیٹ میں درد", "abdominal pain"],
    ["dast|دست|اسہال", "diarrhea"],
    ["ulti|qay|الٹی", "vomiting"],
    ["damma|dama|دمہ", "asthma"],
    ["yarqan|yarkan|یرقان", "jaundice"],
    ["khoon ki kami|خون کی کمی", "anemia"],
    ["motapa|موٹاپا", "obesity"],
    ["gurd[ae]y?|گردے|گردہ", "kidney"],
    ["jigar|جگر", "liver"],
    ["alamat|alaamat|علامات", "symptoms"],
    ["wajah|wajuhat|وجہ|وجوہات", "causes"],
    ["ilaj|ilaaj|علاج", "treatment"],
    ["bachao|bachaw|بچاؤ|پرہیز|parhez", "prevention"],
    ["paise|paisay|raqam|rakam|پیسے|رقم|بقایا|baqaya", "balance"],
    ["bil|بل", "bill"],
    ["mansookh|mansukh|منسوخ", "cancel"],
    ["tabdeel|badal|badlo|تبدیل", "reschedule"],
    ["waqt|وقت", "time"],
    ["rozana|روزانہ", "daily"],
    ["haftawar|ہفتہ وار", "weekly"],
    ["mahana|ماہانہ", "monthly"],
    ["salana|سالانہ", "yearly"],
    ["mareez|marez|مریض", "patient"],
    ["amdani|aamdani|آمدنی", "revenue"],
    ["han ji|haan ji|ji haan|ji han|haan|جی ہاں|ہاں|جی", "yes"],
    ["nahi|nahin|nhi|نہیں", "no"],
    ["bukkaro|book karo|book kar do|book krdo|بک کریں|بک کرو|بک", "book"],
  ] as Array<[string, string]>
).map(([pattern, english]) => [new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, "gu"), english]);

/** Words the assistant acts on. Only near misses of these are corrected, so names and medicines stay as typed. */
const KNOWN = (
  "appointment appointments schedule reschedule cancel confirm confirmation confirmed booking available availability tomorrow yesterday today " +
  "doctor doctors patient patients register registration insurance eligibility balance outstanding payment payments invoice invoices statement statements " +
  "claim claims pending denials rejected submitted duplicate duplicates validate validation missing documentation revenue report reports " +
  "statistics performance activity summary history records record medicine medicines medication medications allergies prescription symptoms treatment " +
  "prevention diabetes hypertension cholesterol infection infections monthly weekly yearly annual daily january february september october november december " +
  "monday tuesday wednesday thursday friday saturday sunday cardiologist dermatologist pediatrician gynecologist neurologist specialist"
).split(" ");
const KNOWN_SET = new Set(KNOWN);

/** One letter added, missing, changed, or swapped with its neighbour. */
export function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  if (start === a.length || start === b.length) return true;
  const restA = a.slice(start);
  const restB = b.slice(start);
  if (restA.slice(1) === restB.slice(1) || restA.slice(1) === restB || restA === restB.slice(1)) return true;
  return restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2);
}

export function normalize(text: string): string {
  let result = text
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[^\p{L}\p{M}\p{N}\s'.:/+-]/gu, " ")
    .replace(/[.:](?!\d)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const [pattern, english] of PHRASES) result = result.replace(pattern, english);
  return result
    .split(" ")
    .map((word) => {
      if (word.length < 6 || KNOWN_SET.has(word) || !/^[a-z]+$/.test(word)) return word;
      // The first letter is almost always right, and this keeps unrelated words apart.
      return KNOWN.find((known) => known[0] === word[0] && known.length >= 6 && !word.endsWith("ing") && Math.abs(known.length - word.length) <= 1 && !known.startsWith(word) && !word.startsWith(known) && oneEditApart(known, word)) ?? word;
    })
    .join(" ");
}

/* ---------- Dates and times ---------- */

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_WORDS = MONTHS.map((month) => `${month}|${month.slice(0, 3)}`).join("|");
const monthOf = (word: string) => MONTHS.findIndex((month) => month.startsWith(word.slice(0, 3))) + 1;

const pad = (value: number) => String(value).padStart(2, "0");
const isoDate = (year: number, month: number, day: number): string | null => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? `${year}-${pad(month)}-${pad(day)}` : null;
};
const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/** One day: "tomorrow", "next friday", "5 december" or "2026-12-05". A day without a year is the next one. */
export function readDate(text: string, today: string): string | null {
  const year = Number(today.slice(0, 4));
  const iso = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(text);
  if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  if (/\bdayaftertomorrow\b/.test(text)) return addDays(today, 2);
  if (/\btomorrow\b/.test(text)) return addDays(today, 1);
  if (/\byesterday\b/.test(text)) return addDays(today, -1);
  if (/\b(today|tonight)\b/.test(text)) return today;
  const inDays = /\bin (\d{1,2}) days?\b/.exec(text);
  if (inDays) return addDays(today, Number(inDays[1]));

  const named = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${MONTH_WORDS})\\b(?: (\\d{4}))?|\\b(${MONTH_WORDS}) (\\d{1,2})(?:st|nd|rd|th)?\\b(?:,? (\\d{4}))?`).exec(text);
  if (named) {
    const day = Number(named[1] ?? named[5]);
    const month = monthOf(named[2] ?? named[4]);
    const typedYear = named[3] ?? named[6];
    if (typedYear) return isoDate(Number(typedYear), month, day);
    const date = isoDate(year, month, day);
    return date && date < today ? isoDate(year + 1, month, day) : date;
  }
  const weekday = /\b(next |this |on )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.exec(text);
  if (weekday) {
    const ahead = (WEEKDAYS.indexOf(weekday[2]) - weekdayOf(today) + 7) % 7;
    // "Next Friday" said on a Friday means a week from now.
    return addDays(today, ahead === 0 && weekday[1] === "next " ? 7 : ahead);
  }
  return null;
}

export type Period = { from: string; to: string; label: string };

/** A span of days: "this month", "last week", "november", "last 30 days". Weeks start on Monday. */
export function readPeriod(text: string, today: string): Period | null {
  const [year, month] = today.split("-").map(Number);
  const monday = addDays(today, -((weekdayOf(today) + 6) % 7));
  const wholeMonth = (y: number, m: number, label: string): Period => {
    const start = new Date(Date.UTC(y, m - 1, 1));
    const end = new Date(Date.UTC(y, m, 0));
    return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10), label };
  };
  if (/\blast week\b/.test(text)) return { from: addDays(monday, -7), to: addDays(monday, -1), label: "last week" };
  if (/\bnext week\b/.test(text)) return { from: addDays(monday, 7), to: addDays(monday, 13), label: "next week" };
  if (/\b(this week|weekly|week)\b/.test(text)) return { from: monday, to: addDays(monday, 6), label: "this week" };
  if (/\blast month\b/.test(text)) return wholeMonth(year, month - 1, "last month");
  if (/\bnext month\b/.test(text)) return wholeMonth(year, month + 1, "next month");
  if (/\blast year\b/.test(text)) return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31`, label: "last year" };
  if (/\b(this year|yearly|annual|annually|year to date)\b/.test(text)) return { from: `${year}-01-01`, to: `${year}-12-31`, label: "this year" };
  const days = /\b(?:last|past) (\d{1,3}) days\b/.exec(text);
  if (days && Number(days[1]) >= 1) return { from: addDays(today, 1 - Number(days[1])), to: today, label: `the last ${days[1]} days` };
  if (/\b(this month|this month's|monthly|month)\b/.test(text)) return wholeMonth(year, month, "this month");
  const date = readDate(text, today);
  if (date) return { from: date, to: date, label: date === today ? "today" : date };
  if (/\bdaily\b/.test(text)) return { from: today, to: today, label: "today" };
  // Only full month names here, because "may" and "march" are also ordinary words.
  const named = /\b(?:in |for |of )?(january|february|april|june|july|august|september|october|november|december)\b(?: (\d{4}))?|\b(?:in|for|of) (march|may)\b(?: (\d{4}))?/.exec(text);
  if (named) {
    const number = monthOf(named[1] ?? named[3]);
    const typedYear = named[2] ?? named[4];
    const shownYear = typedYear ? Number(typedYear) : number > month ? year - 1 : year;
    return wholeMonth(shownYear, number, `${MONTHS[number - 1].replace(/^./, (letter) => letter.toUpperCase())} ${shownYear}`);
  }
  return null;
}

/** "3pm", "3:30 pm", "15:00" or "at 3", as minutes after midnight. `unsure` means it could be morning or afternoon. */
export function readTime(text: string): { minutes: number; unsure: boolean } | null {
  const withHalf = /\b(\d{1,2})(?:[:.](\d{2}))? ?(am|pm)\b/.exec(text);
  if (withHalf) {
    const hour = Number(withHalf[1]);
    const minute = Number(withHalf[2] ?? 0);
    if (hour < 1 || hour > 12 || minute > 59) return null;
    return { minutes: ((hour % 12) + (withHalf[3] === "pm" ? 12 : 0)) * 60 + minute, unsure: false };
  }
  const clock = /\b(\d{1,2}):(\d{2})\b/.exec(text);
  if (clock && Number(clock[1]) < 24 && Number(clock[2]) < 60) {
    return { minutes: Number(clock[1]) * 60 + Number(clock[2]), unsure: Number(clock[1]) >= 1 && Number(clock[1]) < 12 && clock[1].length === 1 };
  }
  if (/\bnoon\b/.test(text)) return { minutes: 720, unsure: false };
  const at = /\bat (\d{1,2})\b(?! ?(days?|weeks?|months?))/.exec(text);
  if (at && Number(at[1]) >= 1 && Number(at[1]) < 24) return { minutes: Number(at[1]) * 60, unsure: Number(at[1]) < 12 };
  return null;
}

export const clockText = (time: string) => {
  const [hour, minute] = time.split(":").map(Number);
  return `${((hour + 11) % 12) + 1}:${pad(minute)} ${hour < 12 ? "AM" : "PM"}`;
};

export const dayText = (date: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${date}T12:00:00Z`));

/** Words people use for a kind of doctor, and what to look for in a doctor's specialty. */
const SPECIALTIES: Array<[RegExp, RegExp, string]> = [
  [/\b(cardiolog\w*|heart (doctor|specialist))\b/, /cardi/i, "cardiology"],
  [/\b(dermatolog\w*|skin (doctor|specialist))\b/, /derm/i, "dermatology"],
  [/\b(p(a)?ediatric\w*|child(ren)?'?s? (doctor|specialist))\b/, /p(a)?ediatr/i, "pediatrics"],
  [/\b(gyn(a)?ecolog\w*|obstetric\w*|ob-?gyn)\b/, /gyn|obstet/i, "gynecology"],
  [/\b(neurolog\w*|brain (doctor|specialist))\b/, /neuro/i, "neurology"],
  [/\b(orthop(a)?edic\w*|bone (doctor|specialist))\b/, /ortho/i, "orthopedics"],
  [/\b(dentist|dental|teeth doctor)\b/, /dent/i, "dentistry"],
  [/\b(ophthalmolog\w*|eye (doctor|specialist))\b/, /ophthalm|eye/i, "eye care"],
  [/\b(ent|ear nose|otolaryng\w*)\b/, /\bent\b|otolaryng|ear/i, "ENT"],
  [/\b(psychiatr\w*|mental health doctor)\b/, /psychiat/i, "psychiatry"],
  [/\b(psycholog\w*|therapist|counsell?or)\b/, /psycholog|counsel|therap/i, "psychology"],
  [/\b(gastroenterolog\w*|stomach (doctor|specialist))\b/, /gastro/i, "gastroenterology"],
  [/\b(urolog\w*)\b/, /urolog/i, "urology"],
  [/\b(nephrolog\w*|kidney (doctor|specialist))\b/, /nephro/i, "nephrology"],
  [/\b(pulmonolog\w*|lung (doctor|specialist)|chest specialist)\b/, /pulmon|chest/i, "lung care"],
  [/\b(endocrinolog\w*|diabetes (doctor|specialist))\b/, /endocrin|diabet/i, "endocrinology"],
  [/\b(oncolog\w*|cancer (doctor|specialist))\b/, /oncol/i, "oncology"],
  [/\b(surgeon)\b/, /surg/i, "surgery"],
  [/\b(family (doctor|medicine|physician)|gp|general (doctor|physician|practitioner)|primary care)\b/, /family|general|primary|internal/i, "general medicine"],
];

export function readSpecialty(text: string): { matches: (specialty: string) => boolean; name: string } | null {
  const found = SPECIALTIES.find(([typed]) => typed.test(text));
  return found ? { name: found[2], matches: (specialty) => found[1].test(specialty) } : null;
}

export const saysYes = (text: string) => /^(yes|y|yeah|yep|ok|okay|sure|confirm|confirmed|go ahead|do it|please do|yes please|yes confirm|book it|thek hai|theek hai|ٹھیک ہے)( (it|please|karo|kar do|kardo))?$/.test(text);
export const saysNo = (text: string) => /^(no|n|nope|cancel|stop|never mind|nevermind|don't|do not|leave it|no thanks|cancel (it|that|this)|rehne do|chhoro|رہنے دیں)$/.test(text);
