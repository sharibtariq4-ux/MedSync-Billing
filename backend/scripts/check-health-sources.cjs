/**
 * Checks that each live health source answers with real data. It sends only sample medical
 * terms, never anyone's details. Run with the API built: npm run knowledge:check
 */
const { MedicalSourcesService } = require("../dist/ai-assistant/ai/assistant/sources/medical-sources.service.js");

const settings = { OPENFDA_API_KEY: process.env.OPENFDA_API_KEY, NCBI_API_KEY: process.env.NCBI_API_KEY, NCBI_EMAIL: process.env.NCBI_EMAIL };
// Nothing is saved, so this check never changes the cache.
const prisma = { knowledgeCache: { findUnique: async () => null, upsert: async () => undefined } };
const sources = new MedicalSourcesService(prisma, { get: (key) => settings[key] });
sources.logger.warn = () => undefined;

const CHECKS = [
  { source: "MEDLINEPLUS", term: { kind: "LAB", name: "Asthma" }, ok: (doc) => doc.url === "https://medlineplus.gov/asthma.html" && /## What is asthma\?/i.test(doc.text) },
  { source: "PUBMED", term: { kind: "TOPIC", name: "Asthma" }, ok: (doc) => /^(Guideline|Review): /.test(doc.title) && /^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/\d+\/$/.test(doc.url) },
  { source: "OPENFDA", term: { kind: "DRUG", name: "metformin" }, ok: (doc) => /## What it's used for/.test(doc.text) && !/\b\d+ ?mg\b/i.test(doc.text) && /^https:\/\/dailymed\.nlm\.nih\.gov\//.test(doc.url) },
  { source: "DAILYMED", term: { kind: "DRUG", name: "metformin" }, ok: (doc) => /^Latest label: Metformin/i.test(doc.title) && !/sitagliptin/i.test(doc.title) && Boolean(doc.published) },
];

(async () => {
  let failed = 0;
  for (const { source, term, ok } of CHECKS) {
    const started = Date.now();
    const result = await sources.lookup([term], 20_000);
    const found = result.documents.filter((doc) => doc.source === source);
    const good = found.length > 0 && found.every(ok);
    if (!good) failed += 1;
    console.log(`${good ? "OK  " : "FAIL"} ${source.padEnd(11)} ${Date.now() - started} ms  ${found.length ? found.map((doc) => `${doc.title.slice(0, 70)}${doc.published ? ` (${doc.published})` : ""}`).join(" | ") : `no result${result.failed.length ? ", it didn't answer" : ""}`}`);
  }
  // Pages with no API are linked only, so each link must still open.
  for (const url of ["https://www.heart.org/en/health-topics/heart-attack/warning-signs-of-a-heart-attack", "https://www.who.int/news-room/fact-sheets/detail/asthma"]) {
    const response = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!response?.ok) failed += 1;
    console.log(`${response?.ok ? "OK  " : "FAIL"} link        ${response?.status ?? "no answer"}  ${url}`);
  }
  console.log(failed ? `${failed} check(s) failed.` : "Every source answered with real data.");
  process.exitCode = failed ? 1 : 0;
})();
