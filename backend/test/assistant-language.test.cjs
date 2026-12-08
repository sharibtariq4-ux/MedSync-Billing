const { test } = require("node:test");
const assert = require("node:assert/strict");
const { assessEmergency, emergencyGuidance } = require("../dist/ai-assistant/ai/emergency.js");
const { normalize, oneEditApart, readDate, readPeriod, readSpecialty, readTime, saysNo, saysYes } = require("../dist/ai-assistant/ai/assistant/language.js");
const { KnowledgeService } = require("../dist/ai-assistant/ai/assistant/knowledge.service.js");
const { aiEnvironment } = require("../dist/ai-assistant/ai/ai-settings.js");
const { labelText, toText } = require("../dist/ai-assistant/ai/assistant/sources/medical-text.js");

// A Tuesday.
const TODAY = "2026-12-01";

test("possible emergencies stop the chat, in English, Roman Urdu and Urdu", () => {
  for (const message of [
    "I have chest pain", "my chest hurts", "There is pressure in my chest", "I can’t breathe", "cannot   breathe properly", "I'm having trouble breathing",
    "I think I'm having a stroke", "my father fainted", "My face is drooping", "sudden weakness in my arm", "bleeding won't stop", "I'm pregnant and bleeding",
    "vomiting blood", "my throat is closing", "I want to kill myself", "I want to die", "i took too many pills", "what is suicide", "He was bitten by a snake",
    "this is an emergency", "call an ambulance", "this is the worst headache of my life", "what should I do for chest pain", "What is chest pain? I have it now",
    "book an appointment, I have chest pain",
    "mere seene mein dard hai", "seene me bohat dard", "saans nahi aa rahi", "mujhe saans lene mein takleef hai", "woh behosh ho gaya", "dil ka daura", "khoon band nahi ho raha", "khudkushi karna chahta hun",
    "میرے سینے میں درد ہے", "سانس نہیں آ رہی", "وہ بے ہوش ہو گیا", "دل کا دورہ", "خودکشی", "بہت خون بہہ رہا ہے",
  ]) assert.equal(assessEmergency(message), "STOP", message);
});

test("general questions get the guidance and an answer, and ordinary messages get neither", () => {
  for (const message of ["What is a stroke?", "What causes heart attack", "symptoms of stroke", "How can strokes be prevented?"]) assert.equal(assessEmergency(message), "INFO", message);
  for (const message of ["When is my next appointment?", "What is diabetes?", "How do I change my emergency contact?", "I have a fever", "What do I owe?", "mujhe bukhar hai", "cancel my appointment"]) {
    assert.equal(assessEmergency(message), null, message);
  }
});

test("emergency numbers match where the hospital is", () => {
  assert.match(emergencyGuidance("Asia/Karachi"), /1122.*115/s);
  assert.doesNotMatch(emergencyGuidance("Asia/Karachi"), /\b(911|988)\b/);
  assert.match(emergencyGuidance("America/New_York"), /911.*988/s);
  assert.doesNotMatch(emergencyGuidance("Europe/London"), /\b(911|988|1122)\b/);
});

test("dates and periods are read from the hospital's own day", () => {
  const dates = {
    today: "2026-12-01", tomorrow: "2026-12-02", dayaftertomorrow: "2026-12-03", "on friday": "2026-12-04", tuesday: "2026-12-01", "next tuesday": "2026-12-08",
    "15 december": "2026-12-15", "dec 5th": "2026-12-05", "3 january": "2027-01-03", "2026-12-20": "2026-12-20", "in 3 days": "2026-12-04",
  };
  for (const [text, date] of Object.entries(dates)) assert.equal(readDate(text, TODAY), date, text);
  assert.equal(readDate("30 february", TODAY), null);
  assert.equal(readDate("2026-02-31", TODAY), null);

  const periods = {
    "this month": ["2026-12-01", "2026-12-31"], "last month": ["2026-11-01", "2026-11-30"], "this week": ["2026-11-30", "2026-12-06"], "last week": ["2026-11-23", "2026-11-29"],
    "next month": ["2027-01-01", "2027-01-31"], "this year": ["2026-01-01", "2026-12-31"], "last year": ["2025-01-01", "2025-12-31"], "last 30 days": ["2026-11-02", "2026-12-01"],
    "yearly report": ["2026-01-01", "2026-12-31"], daily: ["2026-12-01", "2026-12-01"], "revenue in november": ["2026-11-01", "2026-11-30"], "february 2024": ["2024-02-01", "2024-02-29"],
  };
  for (const [text, [from, to]] of Object.entries(periods)) {
    const period = readPeriod(text, TODAY);
    assert.deepEqual([period.from, period.to], [from, to], text);
  }
  assert.equal(readPeriod("may i see my bill", TODAY), null);
  // January's "last month" is in the year before.
  assert.equal(readPeriod("last month", "2027-01-15").from, "2026-12-01");
});

test("times are read, and unclear ones are marked", () => {
  assert.deepEqual(readTime("3pm"), { minutes: 900, unsure: false });
  assert.deepEqual(readTime("12:30 am"), { minutes: 30, unsure: false });
  assert.deepEqual(readTime("at 15:45"), { minutes: 945, unsure: false });
  assert.deepEqual(readTime("at 3"), { minutes: 180, unsure: true });
  assert.equal(readTime("13pm"), null);
  assert.equal(readTime("on 15 december"), null);
});

test("Urdu, Roman Urdu and small spelling mistakes are understood, and names and medicines aren't changed", () => {
  assert.equal(normalize("meri agli apointment kab hai?"), "my next appointment when hai");
  assert.match(normalize("میری اگلی اپوائنٹمنٹ کب ہے"), /^my next appointment when/);
  assert.match(normalize("sugar ki bimari ki alamat"), /diabetes.*symptoms/);
  assert.equal(normalize("show pendng claims"), "show pending claims");
  assert.equal(normalize("cancel my appointmnt"), "cancel my appointment");
  for (const word of ["metformin", "panadol", "amlodipine", "ibuprofen", "ali", "khan", "dental"]) assert.equal(normalize(word), word);
  assert.equal(oneEditApart("claim", "cliam"), true);
  assert.equal(oneEditApart("claim", "plains"), false);
  assert.equal(readSpecialty("a cardiologist").matches("Cardiology"), true);
  assert.equal(readSpecialty("a cardiologist").matches("Dermatology"), false);
});

test("only a plain yes or no answers a confirmation card", () => {
  for (const text of ["yes", "ok", "confirm", "go ahead", "yes please"]) assert.equal(saysYes(text), true, text);
  for (const text of ["yes but change the time", "confirm my appointment", "is it ok", "yesterday"]) assert.equal(saysYes(text), false, text);
  for (const text of ["no", "cancel", "never mind"]) assert.equal(saysNo(text), true, text);
  assert.equal(saysNo("cancel my appointment"), false);
});

test("saved medicine text has no doses or advice to stop or change a medicine", () => {
  const text = labelText([
    "1 INDICATIONS AND USAGE This medicine lowers blood sugar in adults. Take 500 mg twice a day. Discontinue use if you feel ill. The recommended dose is one tablet. It can cause nausea and diarrhea. Reduce your intake slowly. Do not take more than 4,000 mg in 24 hours.",
  ], 1000);
  assert.equal(text, "This medicine lowers blood sugar in adults. It can cause nausea and diarrhea.");
  assert.equal(toText("<h2>Risks</h2><p>A &amp; B</p><ul><li>One</li></ul><script>alert(1)</script>"), "## Risks\nA & B\n- One");
});

test("health search finds the right article, never guesses, and keeps its links", async () => {
  const article = (id, kind, title, aliases, body, source = "MedlinePlus") => ({ id, kind, title, aliases, body, source, url: `https://example.test/${id}` });
  const rows = [
    article("1", "TOPIC", "Diabetes", ["High blood sugar"], "Diabetes is a disease.\n## What are the symptoms of diabetes?\n- Feeling very thirsty\n## Can diabetes be prevented?\nSome types can."),
    article("2", "TOPIC", "Diabetes Insipidus", [], "A rare condition. It is different from diabetes."),
    article("3", "TOPIC", "Flu", ["Influenza"], "Flu is an infection."),
    article("4", "DRUG", "Metformin", ["Glucophage"], "## What it's used for\nFor type 2 diabetes.\n## Important warnings\nA rare problem can happen.\n## Possible side effects\nNausea.", "openFDA"),
    article("5", "LINK", "Diabetes fact sheet", ["Diabetes"], "", "WHO"),
  ];
  const service = new KnowledgeService({ knowledgeArticle: { aggregate: async () => ({ _count: { _all: rows.length }, _max: { importedAt: new Date(1) } }), findMany: async () => rows } });
  service.logger.log = () => undefined;

  const [diabetes] = await service.search("what are the symptoms of diabetes");
  assert.equal(diabetes.title, "Diabetes");
  assert.match(diabetes.text, /very thirsty/);
  assert.doesNotMatch(diabetes.text, /Some types/);
  assert.deepEqual(diabetes.sources.map((source) => source.publisher), ["MedlinePlus, National Library of Medicine", "World Health Organization"]);

  const [drug] = await service.search("glucophage side effects");
  assert.equal(drug.title, "Metformin");
  assert.match(drug.text, /Important warnings/, "warnings are always included");
  assert.match(drug.text, /Nausea/);
  assert.equal((await service.search("influenza"))[0].title, "Flu");
  assert.deepEqual(await service.search("xyzzy disease"), []);
  assert.deepEqual(await service.search("what is the"), []);
});

test("Claude chat runs only when it's turned on, even if a key is saved", () => {
  const before = { engine: process.env.AI_ENGINE, key: process.env.ANTHROPIC_API_KEY };
  const restore = (name, value) => (value === undefined ? delete process.env[name] : (process.env[name] = value));
  try {
    process.env.ANTHROPIC_API_KEY = "test-key";
    delete process.env.AI_ENGINE;
    assert.equal(aiEnvironment().engine, "free");
    process.env.AI_ENGINE = "something else";
    assert.equal(aiEnvironment().engine, "free");
    process.env.AI_ENGINE = "Claude";
    assert.equal(aiEnvironment().engine, "claude");
  } finally {
    restore("AI_ENGINE", before.engine);
    restore("ANTHROPIC_API_KEY", before.key);
  }
});
