/**
 * Saves free, official health information for MedBot, so answers are fast and patients'
 * questions never leave this server. Run it again every few weeks to update it:
 *   npm run knowledge:import            everything
 *   npm run knowledge:import -- labs    one source: topics, labs, drugs, who or firstaid
 *
 * What may be saved (checked December 2026):
 * - MedlinePlus health topic summaries and medical test pages are public domain, with credit:
 *   "Source: MedlinePlus, National Library of Medicine." Its A.D.A.M., ASHP and Natural
 *   Medicines content is licensed, so it's never read. https://medlineplus.gov/about/using/usingcontent/
 * - openFDA drug labels are public domain (CC0). Dosage sections are never saved.
 *   https://open.fda.gov/terms/
 * - WHO text needs permission for a commercial app, so only links are saved, and only if they open.
 * - NIH links come from the MedlinePlus file.
 * If a source can't be downloaded, its older saved copy is kept.
 */
const { PrismaClient } = require("@prisma/client");
// The same text rules as live lookups. npm run knowledge:import builds them first.
const { bestLabel, dailyMedUrl, decode, labelBody, toText } = require("../dist/ai-assistant/ai/assistant/sources/medical-text.js");
const LABS = require("./knowledge/labs.json");
const DRUGS = require("./knowledge/drugs.json");
const WHO = require("./knowledge/who.json");

const prisma = new PrismaClient();
const HEADERS = { "User-Agent": "medical-app-health-info-import/1.0" };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function get(url, { retries = 4, allow404 = false } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(90_000) });
      if (response.status === 404 && allow404) return null;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (error) {
      if (attempt >= retries) throw new Error(`${url}: ${error.cause?.code ?? error.message}`);
      await sleep(attempt * 2000);
    }
  }
}

/** Replaces one source in a single transaction. Refuses a list that's suspiciously short. */
async function save(source, rows, minimum) {
  const unique = [...new Map(rows.map((row) => [row.id, row])).values()];
  if (unique.length < minimum) throw new Error(`${source}: only ${unique.length} items were found (at least ${minimum} expected).`);
  const importedAt = new Date();
  await prisma.$transaction(
    async (tx) => {
      await tx.knowledgeArticle.deleteMany({ where: { source } });
      for (let index = 0; index < unique.length; index += 100) {
        await tx.knowledgeArticle.createMany({ data: unique.slice(index, index + 100).map((row) => ({ ...row, source, importedAt })) });
      }
    },
    { timeout: 120_000, maxWait: 30_000 },
  );
  console.log(`${source}: ${unique.length} saved.`);
}

/** Every English MedlinePlus health topic, plus the NIH pages it lists for each one. */
async function topics() {
  const index = await get("https://medlineplus.gov/xml.html");
  const file = [...index.matchAll(/mplus_topics_(\d{4}-\d{2}-\d{2})\.xml/g)].map((match) => match[0]).sort().pop();
  if (!file) throw new Error("The MedlinePlus topic file wasn't found.");
  const xml = await get(`https://medlineplus.gov/xml/${file}`);
  const articles = [];
  const links = [];
  for (const [, attributes, inner] of xml.matchAll(/<health-topic ([^>]*)>([\s\S]*?)<\/health-topic>/g)) {
    const attribute = (name) => decode(attributes.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1] ?? "");
    if (attribute("language") !== "English") continue;
    const all = (tag) => [...inner.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))].map((match) => decode(match[1]).trim());
    const url = attribute("url");
    const title = attribute("title");
    const body = toText(decode(inner.match(/<full-summary>([\s\S]*?)<\/full-summary>/)?.[1] ?? ""));
    if (!title || !body || !url.startsWith("https://medlineplus.gov/")) continue;
    articles.push({ id: `TOPIC:${attribute("id")}`, kind: "TOPIC", title, aliases: [...new Set([...all("also-called"), ...all("see-reference")])].slice(0, 30), body, url });

    const pages = [];
    for (const [, siteAttributes, site] of inner.matchAll(/<site ([^>]*)>([\s\S]*?)<\/site>/g)) {
      const siteTitle = decode(siteAttributes.match(/title="([^"]*)"/)?.[1] ?? "");
      const siteUrl = decode(siteAttributes.match(/(?:^|\s)url="([^"]*)"/)?.[1] ?? "");
      let host = "";
      try {
        host = new URL(siteUrl).hostname;
      } catch {
        continue;
      }
      const skipped = /Clinical Trials|Genetics|Journal|Encyclopedia|Videos|Children/.test(site);
      if (skipped || !siteTitle || !siteUrl.startsWith("https://") || !/(^|\.)nih\.gov$/.test(host)) continue;
      // "Start Here" pages and pages named after the topic are the most useful.
      const name = siteTitle.toLowerCase();
      const about = name === title.toLowerCase() || name.startsWith("what is") ? 4 : name.includes(title.toLowerCase()) ? 2 : 0;
      pages.push({ title: siteTitle, url: siteUrl, score: about + (/<information-category>Start Here</.test(site) ? 3 : 0) });
    }
    pages.filter((page) => page.score > 0).sort((a, b) => b.score - a.score).slice(0, 2).forEach((page, position) => {
      links.push({ id: `NIH:${attribute("id")}:${position + 1}`, kind: "LINK", title: page.title, aliases: [title], body: "", url: page.url });
    });
  }
  await save("MedlinePlus", articles, 800);
  await save("NIH", links, 300);
}

/** MedlinePlus pages about medical tests, found through MedlinePlus Connect by LOINC code. */
async function labs() {
  const rows = new Map();
  for (const { loinc, names } of LABS) {
    const query = new URLSearchParams({ "mainSearchCriteria.v.cs": "2.16.840.1.113883.6.1", "mainSearchCriteria.v.c": loinc, knowledgeResponseType: "application/json" });
    const data = JSON.parse(await get(`https://connect.medlineplus.gov/service?${query}`));
    for (const entry of data.feed?.entry ?? []) {
      const link = (entry.link ?? []).map((row) => row.href).find((href) => /^https:\/\/medlineplus\.gov\/lab-tests\//.test(href));
      // Only MedlinePlus's own test pages. Encyclopedia pages are licensed.
      if (!link) continue;
      const url = `${link.split("?")[0].replace(/\/$/, "")}/`;
      const slug = url.split("/").filter(Boolean).pop();
      const title = decode(entry.title?._value ?? "").trim();
      const body = toText(entry.summary?._value ?? "").replace(/\n## (References|Related Health Topics|Related Medical Tests)\n[\s\S]*$/i, "");
      if (!title || body.length < 200) continue;
      // A panel can come back for several codes, so only a matching page gets these names.
      const own = names.some((name) => title.toLowerCase().includes(name.toLowerCase().split(" ")[0]));
      const before = rows.get(slug);
      rows.set(slug, { id: `LAB:${slug}`, kind: "LAB", title, body, url, aliases: [...new Set([...(before?.aliases ?? []), ...(own ? names : [])])] });
    }
    // The service allows 85 requests a minute.
    await sleep(800);
  }
  await save("MedlinePlus Connect", [...rows.values()], Math.floor(LABS.length * 0.5));
}

/** One FDA label per common medicine, preferring a product with only that medicine in it. */
async function drugs() {
  const rows = [];
  const missing = [];
  for (const { name, aliases } of DRUGS) {
    const search = `openfda.generic_name:"${name}"`;
    // Full labels are large, so only a few are read for each medicine.
    let labels = [];
    try {
      const text = await get(`https://api.fda.gov/drug/label.json?search=${encodeURIComponent(search)}&limit=4`, { allow404: true });
      labels = text ? JSON.parse(text).results ?? [] : [];
    } catch (error) {
      console.log(`${name} couldn't be downloaded (${error.message.split(": ").pop()}).`);
    }
    const label = bestLabel(labels, name);
    const body = label ? labelBody(label) : "";
    if (!body) {
      missing.push(name);
      continue;
    }
    rows.push({
      id: `DRUG:${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      kind: "DRUG",
      title: name.replace(/\b[a-z]/g, (letter) => letter.toUpperCase()),
      aliases: [...new Set(aliases ?? [])],
      body,
      url: dailyMedUrl(label.set_id),
    });
    // Under the limit of 240 requests a minute.
    await sleep(300);
  }
  if (missing.length) console.log(`openFDA has no usable label for: ${missing.join(", ")}`);
  await save("openFDA", rows, Math.floor(DRUGS.length * 0.7));
}

/** WHO pages that open today. Links only. */
async function who() {
  const rows = [];
  for (const { path, title, topics: names } of WHO) {
    const url = `https://www.who.int/${path}`;
    try {
      const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30_000) });
      const page = response.ok ? await response.text() : "";
      const stayed = response.url.replace(/\/$/, "").endsWith(path.split("/").pop());
      if (!stayed || !/<title>/i.test(page) || /<title>[^<]*(not found|404)/i.test(page)) throw new Error(`HTTP ${response.status}`);
      rows.push({ id: `WHO:${path}`, kind: "LINK", title, aliases: names, body: "", url });
    } catch (error) {
      console.log(`Skipped ${url} (${error.message}).`);
    }
    await sleep(300);
  }
  await save("WHO", rows, Math.floor(WHO.length * 0.5));
}

/**
 * MedSync's own first-aid and minor-illness guide (src/ai/assistant/first-aid.ts), word for word.
 * Needs no internet. Each topic links to its part of the public /first-aid page.
 */
async function firstaid() {
  const { FIRST_AID, firstAidBody, firstAidUrl } = require("../dist/ai-assistant/ai/assistant/first-aid.js");
  const rows = FIRST_AID.map((topic) => ({
    id: `GUIDE:${topic.id}`,
    kind: topic.group,
    title: topic.title,
    // Other names in the title, e.g. "Seizure (fit)" also answers "fit". Not "(adult...)" or
    // "(FAST)", which would match unrelated questions.
    aliases: [...new Set([
      ...topic.keywords,
      ...(topic.title.match(/\(([^)]+)\)/)?.[1].split(/,| and | or /).map((name) => name.trim()).filter((name) => !/adult|child|year|^FAST$/.test(name)) ?? []),
      topic.title.replace(/\s*\([^)]*\)/g, "").trim(),
    ])].filter(Boolean),
    body: firstAidBody(topic),
    url: firstAidUrl(topic.id),
  }));
  await save("MedSync first aid", rows, 50);
}

const SOURCES = { topics, labs, drugs, who, firstaid };

async function main() {
  const wanted = process.argv.slice(2);
  const unknown = wanted.filter((name) => !SOURCES[name]);
  if (unknown.length) throw new Error(`Unknown source: ${unknown.join(", ")}. Choose from: ${Object.keys(SOURCES).join(", ")}.`);
  let failed = false;
  for (const name of wanted.length ? wanted : Object.keys(SOURCES)) {
    try {
      await SOURCES[name]();
    } catch (error) {
      failed = true;
      console.error(`${name}: ${error.message} The older saved copy was kept.`);
    }
  }
  console.log("Finished. MedBot uses the new information within a few minutes.");
  if (failed) process.exitCode = 1;
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}

