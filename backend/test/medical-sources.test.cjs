/**
 * The live medical sources' rules, with pretend sources (no network): caching, failures,
 * deadlines, privacy and the checks on Claude summaries.
 */
const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { MedicalSourcesService } = require("../dist/ai-assistant/ai/assistant/sources/medical-sources.service.js");
const { HealthSummaryService } = require("../dist/ai-assistant/ai/assistant/sources/health-summary.service.js");
const { labelBody, UNSAFE } = require("../dist/ai-assistant/ai/assistant/sources/medical-text.js");

const realFetch = globalThis.fetch;
let calls;
let reply;

function service(settings = {}) {
  const rows = new Map();
  const prisma = {
    knowledgeCache: {
      findUnique: async ({ where }) => rows.get(where.key) ?? null,
      upsert: async ({ where, create }) => rows.set(where.key, { ...create }),
    },
  };
  const made = new MedicalSourcesService(prisma, { get: (key) => settings[key] });
  made.logger.warn = () => undefined;
  return Object.assign(made, { rows });
}

const xml = (title, url, summary) => `<nlmSearchResult><list><document rank="1" url="${url}"><content name="title">&lt;span class="qt0"&gt;${title}&lt;/span&gt;</content><content name="FullSummary">${summary}</content></document></list></nlmSearchResult>`;

beforeEach(() => {
  calls = [];
  reply = () => ({ status: 200, body: xml("Asthma", "https://medlineplus.gov/asthma.html", "What is asthma?&lt;p&gt;Asthma is a chronic lung disease that affects the airways and can make breathing hard.&lt;/p&gt;What causes asthma?&lt;p&gt;The exact cause is unknown and genes may play a role in it.&lt;/p&gt;") });
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    const { status, body, wait = 0, headers = {} } = reply(String(url));
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    return new Response(body, { status, headers });
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("only the matched medical term is sent, and the answer is cached", async () => {
  const sources = service();
  const first = await sources.lookup([{ kind: "LAB", name: "Asthma" }]);
  assert.equal(calls.length, 1);
  const sent = new URL(calls[0]);
  assert.equal(sent.hostname, "wsearch.nlm.nih.gov");
  assert.equal(sent.searchParams.get("term"), "Asthma");
  assert.deepEqual([...sent.searchParams.keys()].sort(), ["db", "retmax", "term", "tool"]);
  assert.equal(first.documents[0].title, "Asthma");
  assert.match(first.documents[0].text, /^## What is asthma\?\nAsthma is a chronic lung disease/);

  const again = await sources.lookup([{ kind: "LAB", name: "asthma" }]);
  assert.equal(calls.length, 1, "the second question used the cache");
  assert.equal(again.fromCache, 1);
  // After a restart, the saved copy is used.
  const restarted = service();
  restarted.rows.set([...sources.rows.keys()][0], [...sources.rows.values()][0]);
  globalThis.fetch = async () => assert.fail("no request expected");
  assert.equal((await restarted.lookup([{ kind: "LAB", name: "Asthma" }])).fromCache, 1);
});

test("a slow source never delays the answer, and its result fills the cache for next time", async () => {
  reply = () => ({ status: 200, wait: 300, body: xml("Asthma", "https://medlineplus.gov/asthma.html", "Asthma is a chronic lung disease that affects the airways. It can make breathing hard for some people.") });
  const sources = service();
  const started = Date.now();
  const late = await sources.lookup([{ kind: "LAB", name: "Asthma" }], 50);
  assert.ok(Date.now() - started < 250, "it waited only until the deadline");
  assert.deepEqual(late.failed, ["MEDLINEPLUS"]);
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal((await sources.lookup([{ kind: "LAB", name: "Asthma" }], 50)).documents.length, 1);
});

test("a busy source is tried once more, then a broken one rests for a while", async () => {
  let tries = 0;
  reply = () => (++tries === 1 ? { status: 429, body: "", headers: { "retry-after": "0" } } : { status: 200, body: xml("Asthma", "https://medlineplus.gov/asthma.html", "Asthma is a chronic lung disease that affects the airways. It can make breathing hard for some people.") });
  assert.equal((await service().lookup([{ kind: "LAB", name: "Asthma" }])).documents.length, 1);
  assert.equal(tries, 2);

  reply = () => ({ status: 503, body: "", headers: { "retry-after": "0" } });
  const sources = service();
  for (const name of ["a", "b", "c"]) assert.deepEqual((await sources.lookup([{ kind: "LAB", name }])).failed, ["MEDLINEPLUS"]);
  const before = calls.length;
  assert.deepEqual((await sources.lookup([{ kind: "LAB", name: "d" }])).failed, ["MEDLINEPLUS"]);
  assert.equal(calls.length, before, "no request while it rests");
  assert.equal(sources.status().find((row) => row.source === "MEDLINEPLUS").resting, true);
});

test("licensed MedlinePlus encyclopedia pages are never used, and nothing is sent when it's turned off", async () => {
  reply = () => ({ status: 200, body: xml("Asthma", "https://medlineplus.gov/ency/article/000141.htm", "Licensed encyclopedia text that must never be shown to anyone here.") });
  assert.equal((await service().lookup([{ kind: "LAB", name: "Asthma" }])).documents.length, 0);
  const off = await service({ LIVE_HEALTH_SOURCES: "off" }).lookup([{ kind: "TOPIC", name: "Asthma" }]);
  assert.deepEqual(off, { documents: [], checked: [], failed: [], fromCache: 0 });
  assert.equal(calls.length, 1);
});

test("medicine lookups use openFDA and DailyMed, never dose sections, and skip combination products", async () => {
  reply = (url) => url.includes("api.fda.gov")
    ? { status: 200, body: JSON.stringify({ results: [{ set_id: "abc", effective_time: "20261130", openfda: { generic_name: ["METFORMIN"], substance_name: ["METFORMIN"], route: ["ORAL"] }, indications_and_usage: ["Used with diet and exercise to improve blood sugar control in adults."], dosage_and_administration: ["Take 500 mg twice daily."], warnings: ["Lactic acidosis is a rare but serious problem. Do not take more than 2,000 mg a day."] }] }) }
    : { status: 200, body: JSON.stringify({ data: [
      { setid: "combo", title: "SITAGLIPTIN AND METFORMIN TABLET", published_date: "Nov 30, 2026" },
      { setid: "old", title: "METFORMIN HYDROCHLORIDE TABLET [A]", published_date: "Jan 02, 2025" },
      { setid: "new", title: "METFORMIN HYDROCHLORIDE TABLET [B]", published_date: "Oct 15, 2026" },
    ] }) };
  const { documents } = await service().lookup([{ kind: "DRUG", name: "metformin" }]);
  const label = documents.find((doc) => doc.source === "OPENFDA");
  assert.equal(label.published, "2026-11-30");
  assert.match(label.text, /Lactic acidosis is a rare but serious problem/);
  assert.doesNotMatch(label.text, /500 mg|2,000 mg|twice/);
  const latest = documents.find((doc) => doc.source === "DAILYMED");
  assert.match(latest.url, /setid=new$/);
  assert.equal(calls.filter((url) => url.includes("drug_name=metformin")).length, 1);
});

test("PubMed gives only guideline and review titles with links, never abstracts", async () => {
  reply = (url) => url.includes("esearch")
    ? { status: 200, body: JSON.stringify({ esearchresult: { idlist: ["111", "222"] } }) }
    : { status: 200, body: JSON.stringify({ result: { 111: { title: "Asthma care guideline.", fulljournalname: "A Journal", pubdate: "2026 Oct", pubtype: ["Practice Guideline"] }, 222: { title: "A systematic review of asthma.", pubdate: "2025" } } }) };
  const { documents } = await service({ NCBI_EMAIL: "team@example.test" }).lookup([{ kind: "TOPIC", name: "Asthma" }]);
  const research = documents.filter((doc) => doc.source === "PUBMED");
  assert.deepEqual(research.map((doc) => doc.title), ["Guideline: Asthma care guideline (A Journal)", "Review: A systematic review of asthma"]);
  assert.ok(research.every((doc) => !doc.text && /^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/\d+\/$/.test(doc.url)));
  const search = new URL(calls.find((url) => url.includes("esearch")));
  assert.match(search.searchParams.get("term"), /"Asthma"\[MeSH Terms\].*guideline.*last 5 years/);
  assert.equal(search.searchParams.get("email"), "team@example.test");
});

test("a Claude summary is used only if it cites the given sources and has no doses or changes", () => {
  const summaries = new HealthSummaryService();
  const sources = [{ title: "Asthma", url: "https://medlineplus.gov/asthma.html", text: "Asthma is a lung disease." }];
  const cite = (source = sources[0].url) => [{ type: "search_result_location", source, title: "Asthma", cited_text: "x", search_result_index: 0, start_block_index: 0, end_block_index: 1 }];
  const message = (blocks, stop = "end_turn") => ({ stop_reason: stop, content: blocks.map(([text, citations = null]) => ({ type: "text", text, citations })) });

  const good = summaries.check(message([["Asthma is a long-term lung disease.", cite()], [" Ask a doctor or pharmacist about your own situation."]]), sources);
  assert.equal(good.text, "Asthma is a long-term lung disease. [1] Ask a doctor or pharmacist about your own situation.");
  assert.equal(summaries.check(message([["Asthma is a lung disease."]]), sources), null, "no citation");
  assert.equal(summaries.check(message([["Asthma is a lung disease.", cite("https://made-up.example/")]]), sources), null, "a source it wasn't given");
  assert.equal(summaries.check(message([["Take 2 puffs twice a day.", cite()]]), sources), null, "a dose");
  assert.equal(summaries.check(message([["You can stop taking your inhaler.", cite()]]), sources), null, "stopping a medicine");
  assert.equal(summaries.check(message([["See https://example.test for more.", cite()]]), sources), null, "a link it wrote itself");
  assert.equal(summaries.check(message([["Asthma is", cite()]], "max_tokens"), sources), null, "cut short");
  // Off unless it's turned on, with a key, and allowed for this data.
  assert.equal(summaries.enabled({ isSandbox: true }), false);
});

test("the shared label rules keep warnings and drop doses", () => {
  const body = labelBody({ indications_and_usage: ["Relieves minor aches and pains of headache and the common cold."], warnings: ["Liver warning: severe liver damage may occur if you take more than 4,000 mg in 24 hours. Allergy alert: this can cause severe skin reactions."] });
  assert.match(body, /## What it's used for\nRelieves minor aches/);
  assert.match(body, /Allergy alert: this can cause severe skin reactions/);
  assert.doesNotMatch(body, /4,000 mg/);
  // Strict on purpose: any sentence about stopping a medicine is left out.
  assert.equal(UNSAFE.test("Do not stop taking it"), true);
  assert.equal(UNSAFE.test("You may stop taking it"), true);
});
