const { test } = require("node:test");
const assert = require("node:assert/strict");
const { FIRST_AID, FIRST_AID_RULES, firstAidBody, firstAidUrl } = require("../dist/ai-assistant/ai/assistant/first-aid.js");
const { assessEmergency, emergencyFirstAid, isSelfHarm, whileYouWait } = require("../dist/ai-assistant/ai/emergency.js");
const { KnowledgeService } = require("../dist/ai-assistant/ai/assistant/knowledge.service.js");

test("the guide has all 50 topics, each with steps", () => {
  const ids = FIRST_AID.map((topic) => topic.id);
  const expected = [...Array(25)].flatMap((_, index) => [`FA-${String(index + 1).padStart(3, "0")}`, `MI-${String(index + 1).padStart(3, "0")}`]);
  assert.deepEqual([...ids].sort(), expected.sort());
  for (const topic of FIRST_AID) {
    assert.ok(topic.whatToDo.length >= 1 && topic.summary, topic.id);
    assert.ok(["EMERGENCY", "URGENT", "DEPENDS", "SELF-CARE"].includes(topic.severity), topic.id);
  }
  assert.deepEqual(FIRST_AID_RULES.map((rule) => rule.id), ["POLICY", "RED-FLAGS"]);
  assert.equal(firstAidUrl("FA-005"), "/first-aid#fa-005");
  const burns = firstAidBody(FIRST_AID.find((topic) => topic.id === "FA-005"));
  assert.match(burns, /## Call emergency services if\n- .*\n.*## What to do\n1\. Stop the burning/s);
  assert.match(burns, /## Do not\n- use ice, butter, toothpaste or creams\./);
});

test("the guide's red flags stop the chat", () => {
  for (const message of [
    "I got bleach in my eye", "he has a burn on his face", "my son has an electric burn", "she has a rash that doesn't fade",
    "my lips are swollen", "her tongue is swelling", "my father has no pulse", "I lost my vision suddenly",
  ]) assert.equal(assessEmergency(message), "STOP", message);
  for (const message of ["I have a sunburn", "what helps a cold", "my back hurts"]) assert.equal(assessEmergency(message), null, message);
});

test("emergencies get the matching first-aid steps, but never for self-harm or babies' CPR", () => {
  const steps = (message) => emergencyFirstAid(message)?.id ?? null;
  const cases = {
    "I have chest pain": "FA-017", "mere seene mein dard hai": "FA-017", "dil ka daura": "FA-017",
    "my father is not breathing": "FA-001", "my son is choking": "FA-002", "her throat is swelling after a bee sting": "FA-012",
    "My face is drooping": "FA-016", "he is having a seizure": "FA-015", "my child swallowed bleach": "FA-018",
    "bleeding won't stop": "FA-003", "khoon band nahi ho raha": "FA-003", "I got bleach in my eye": "FA-024",
    "he hit his head and keeps vomiting, emergency": "FA-020", "my father fainted": "FA-009",
    "I can't breathe": null, "my baby is choking": null, "I want to die": null, "I want to kill myself, I took too many pills": null,
  };
  for (const [message, id] of Object.entries(cases)) assert.equal(steps(message), id, message);
  assert.equal(isSelfHarm("khudkushi karna chahta hun"), true);
  assert.equal(isSelfHarm("my child swallowed bleach"), false);

  const text = whileYouWait(FIRST_AID.find((topic) => topic.id === "FA-002"));
  assert.match(text, /^## While you wait for help: Choking/);
  assert.match(text, /5\. Repeat back blows and abdominal thrusts\./);
  assert.match(text, /\*\*Do not:\*\*\n- do blind finger sweeps/);
  assert.match(text, /operator's instructions/);
});

test("practical questions get the guide, and 'what is' questions the reference article", async () => {
  const guide = FIRST_AID.filter((topic) => ["FA-006", "FA-014", "MI-001"].includes(topic.id)).map((topic) => ({
    id: `GUIDE:${topic.id}`, source: "MedSync first aid", kind: topic.group, title: topic.title,
    aliases: [...topic.keywords, topic.title.replace(/\s*\([^)]*\)/g, "")], body: firstAidBody(topic), url: firstAidUrl(topic.id),
  }));
  const rows = [
    { id: "1", source: "MedlinePlus", kind: "TOPIC", title: "Nosebleeds", aliases: ["Epistaxis"], body: "A nosebleed is bleeding from the nose.", url: "https://example.test/1" },
    { id: "2", source: "MedlinePlus", kind: "TOPIC", title: "Asthma", aliases: [], body: "Asthma is a chronic disease that affects your airways.", url: "https://example.test/2" },
    ...guide,
  ];
  const service = new KnowledgeService({ knowledgeArticle: { aggregate: async () => ({ _count: { _all: rows.length }, _max: { importedAt: new Date(1) } }), findMany: async () => rows } });
  service.logger.log = () => undefined;

  const [nose] = await service.search("my son has a nosebleed, what should I do?");
  assert.equal(nose.title, "Nosebleed");
  assert.match(nose.text, /## Do not\n- tilt the head back/, "the whole topic, warnings included");
  assert.deepEqual(nose.sources[0], { title: "Nosebleed", url: "/first-aid#fa-006", publisher: "MedSync first-aid guide (general information)" });
  assert.equal((await service.search("what is asthma"))[0].title, "Asthma");
  assert.equal((await service.search("asthma attack what to do"))[0].title, "Asthma attack");
  assert.equal((await service.search("I have a runny nose"))[0].title, "Common cold");
});
