// API › AI assistant › ai · business logic (service) · used by: all portals (MedBot)
// What it does: Looks up trusted public health sources for MedBot's health answers.
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../../platform/prisma/prisma.service";
import { bestLabel, dailyMedUrl, decode, labelBody, toText, type FdaLabel } from "./medical-text";

/**
 * Live, official medical information for MedBot. Only a medical term that matched MedSync's
 * own saved list (such as "Asthma" or "Metformin") is ever sent. Patients' questions, names
 * and records never leave this server. Requests are made by the server, not the browser.
 *
 * Sources with a public API: MedlinePlus web service, openFDA drug labels, DailyMed and
 * PubMed E-utilities. WHO and the American Heart Association have no API for their health
 * pages, so they're only linked (saved WHO links, and the AHA_LINKS list below).
 */

export type LiveTerm = { kind: "TOPIC" | "LAB" | "DRUG"; name: string };
export type LiveSource = "MEDLINEPLUS" | "OPENFDA" | "DAILYMED" | "PUBMED";
export type LiveDocument = {
  source: LiveSource;
  /** SUMMARY and LABEL have text to quote. LATEST and RESEARCH are references only. */
  kind: "SUMMARY" | "LABEL" | "LATEST" | "RESEARCH";
  title: string;
  url: string;
  publisher: string;
  text?: string;
  /** As the source writes it, such as "Nov 30, 2026" or "2026 Oct". */
  published?: string;
};
export type LiveResult = { documents: LiveDocument[]; checked: LiveSource[]; failed: LiveSource[]; fromCache: number };

type Limits = { minGapMs: number; perDay?: number };
const LIMITS: Record<LiveSource, Limits> = {
  // "No more than 85 requests per minute per IP address."
  MEDLINEPLUS: { minGapMs: 750 },
  // Without a key: 240 a minute and 1,000 a day for each IP address.
  OPENFDA: { minGapMs: 260, perDay: 950 },
  // DailyMed doesn't publish a limit, so this stays gentle.
  DAILYMED: { minGapMs: 500 },
  // NCBI: 3 requests a second without a key, 10 with one. Set below.
  PUBMED: { minGapMs: 350 },
};
const PUBLISHERS: Record<LiveSource, string> = {
  MEDLINEPLUS: "MedlinePlus, National Library of Medicine",
  OPENFDA: "FDA label on DailyMed, National Library of Medicine",
  DAILYMED: "DailyMed, National Library of Medicine",
  PUBMED: "PubMed, National Library of Medicine",
};
const FOUND_FOR_MS = 24 * 3_600_000; // MedlinePlus suggests caching for 12 to 24 hours.
const EMPTY_FOR_MS = 6 * 3_600_000;
const REQUEST_TIMEOUT_MS = 5_000;
const BREAK_AFTER = 3;
const BREAK_FOR_MS = 5 * 60_000;

/** Official American Heart Association pages, linked for these topics only. Nothing is copied. */
export const AHA_LINKS: Array<{ topics: RegExp; title: string; url: string }> = [
  { topics: /heart attack|myocardial infarction|chest pain|coronary/i, title: "Warning signs of a heart attack", url: "https://www.heart.org/en/health-topics/heart-attack/warning-signs-of-a-heart-attack" },
];

class RetryLater extends Error {}

@Injectable()
export class MedicalSourcesService {
  private readonly logger = new Logger(MedicalSourcesService.name);
  private readonly memory = new Map<string, { at: number; until: number; documents: LiveDocument[] }>();
  private readonly waiting = new Map<string, Promise<LiveDocument[]>>();
  private readonly queues = new Map<LiveSource, Promise<void>>();
  private readonly health = new Map<LiveSource, { failures: number; openUntil: number; day: string; used: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  enabled() {
    return this.config.get<string>("LIVE_HEALTH_SOURCES")?.trim().toLowerCase() !== "off";
  }

  /**
   * Everything the sources have for these terms, within `deadlineMs`. Sources still working
   * when the deadline passes keep going and fill the cache for next time, so a slow source
   * never delays an answer.
   */
  async lookup(terms: LiveTerm[], deadlineMs = 4_000): Promise<LiveResult> {
    const result: LiveResult = { documents: [], checked: [], failed: [], fromCache: 0 };
    if (!this.enabled() || !terms.length) return result;
    const jobs: Array<{ source: LiveSource; term: LiveTerm }> = [];
    for (const term of terms.slice(0, 2)) {
      if (term.kind === "DRUG") jobs.push({ source: "OPENFDA", term }, { source: "DAILYMED", term });
      else jobs.push({ source: "MEDLINEPLUS", term }, ...(term.kind === "TOPIC" ? [{ source: "PUBMED" as const, term }] : []));
    }
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<"late">((resolve) => (timer = setTimeout(() => resolve("late"), deadlineMs)));
    await Promise.all(
      jobs.map(async ({ source, term }) => {
        result.checked.push(source);
        try {
          const answer = await Promise.race([this.cached(source, term, () => result.fromCache++), deadline]);
          if (answer === "late") result.failed.push(source);
          else result.documents.push(...answer);
        } catch {
          result.failed.push(source);
        }
      }),
    );
    clearTimeout(timer);
    return result;
  }

  /** Each source's state, for the AI settings page. */
  status() {
    return (Object.keys(LIMITS) as LiveSource[]).map((source) => {
      const state = this.health.get(source);
      return { source, publisher: PUBLISHERS[source], resting: Boolean(state && state.openUntil > Date.now()), recentFailures: state?.failures ?? 0 };
    });
  }

  /* ---------- Cache ---------- */

  private key(source: LiveSource, term: LiveTerm) {
    return `${source}:${term.kind}:${term.name.toLowerCase().replace(/\s+/g, " ").trim()}`;
  }

  private async cached(source: LiveSource, term: LiveTerm, hit: () => void): Promise<LiveDocument[]> {
    const key = this.key(source, term);
    const now = Date.now();
    const kept = this.memory.get(key);
    if (kept && kept.until > now) {
      hit();
      return kept.documents;
    }
    const stored = await this.prisma.knowledgeCache.findUnique({ where: { key } }).catch(() => null);
    if (stored && stored.expiresAt.getTime() > now) {
      const documents = stored.documents as unknown as LiveDocument[];
      this.remember(key, documents, stored.expiresAt.getTime());
      hit();
      return documents;
    }
    // Two people asking about the same thing at once share one request.
    const running = this.waiting.get(key);
    if (running) return running;
    const request = this.fetch(source, term)
      .then(async (documents) => {
        const until = Date.now() + (documents.length ? FOUND_FOR_MS : EMPTY_FOR_MS);
        this.remember(key, documents, until);
        await this.prisma.knowledgeCache
          .upsert({
            where: { key },
            create: { key, source, documents: documents as unknown as Prisma.InputJsonValue, fetchedAt: new Date(), expiresAt: new Date(until) },
            update: { documents: documents as unknown as Prisma.InputJsonValue, fetchedAt: new Date(), expiresAt: new Date(until) },
          })
          .catch((error: unknown) => this.logger.warn(`Couldn't save a live lookup: ${error instanceof Error ? error.name : "unknown"}`));
        return documents;
      })
      .catch((error: unknown) => {
        // An older copy is better than nothing when a source is down.
        if (stored) return stored.documents as unknown as LiveDocument[];
        throw error;
      })
      .finally(() => this.waiting.delete(key));
    this.waiting.set(key, request);
    return request;
  }

  private remember(key: string, documents: LiveDocument[], until: number) {
    if (this.memory.size > 2_000) this.memory.delete(this.memory.keys().next().value!);
    this.memory.set(key, { at: Date.now(), until, documents });
  }

  /* ---------- Requests ---------- */

  private async fetch(source: LiveSource, term: LiveTerm): Promise<LiveDocument[]> {
    switch (source) {
      case "MEDLINEPLUS":
        return this.medlinePlus(term);
      case "OPENFDA":
        return this.openFda(term);
      case "DAILYMED":
        return this.dailyMed(term);
      case "PUBMED":
        return this.pubMed(term);
    }
  }

  /** One request, within the source's limits, with a timeout and one retry for a busy source. */
  private async request(source: LiveSource, url: string): Promise<{ status: number; text: string }> {
    const today = new Date().toISOString().slice(0, 10);
    const state = this.health.get(source) ?? { failures: 0, openUntil: 0, day: today, used: 0 };
    if (state.day !== today) Object.assign(state, { day: today, used: 0 });
    this.health.set(source, state);
    if (state.openUntil > Date.now()) throw new RetryLater(`${source} is resting after errors.`);
    const limits = this.limitsFor(source);
    if (limits.perDay && state.used >= limits.perDay) throw new RetryLater(`${source}'s daily limit is used up.`);

    // Requests to one source wait their turn.
    const previous = this.queues.get(source) ?? Promise.resolve();
    let release!: () => void;
    const turn = new Promise<void>((resolve) => (release = resolve));
    this.queues.set(source, previous.then(() => turn));
    await previous;
    try {
      for (let attempt = 1; ; attempt += 1) {
        state.used += 1;
        const response = await fetch(url, { headers: { Accept: "application/json, application/xml", "User-Agent": "MedSync-Billing/1.0 (health information lookup)" }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }).catch((error: unknown) => {
          throw new RetryLater(error instanceof Error && error.name === "TimeoutError" ? `${source} took too long.` : `${source} couldn't be reached.`);
        });
        if ((response.status === 429 || response.status >= 500) && attempt === 1) {
          const wait = Math.min(Number(response.headers.get("retry-after")) * 1000 || 1_500, 3_000);
          await new Promise((resolve) => setTimeout(resolve, wait));
          continue;
        }
        if (response.status === 429 || response.status >= 500) throw new RetryLater(`${source} answered ${response.status}.`);
        state.failures = 0;
        return { status: response.status, text: await response.text() };
      }
    } catch (error) {
      state.failures += 1;
      if (state.failures >= BREAK_AFTER) {
        state.openUntil = Date.now() + BREAK_FOR_MS;
        this.logger.warn(`${source} failed ${state.failures} times, so it's skipped for 5 minutes.`);
      }
      throw error;
    } finally {
      setTimeout(release, limits.minGapMs);
    }
  }

  private limitsFor(source: LiveSource): Limits {
    if (source === "OPENFDA" && this.config.get<string>("OPENFDA_API_KEY")) return { minGapMs: 260, perDay: 110_000 };
    if (source === "PUBMED" && this.config.get<string>("NCBI_API_KEY")) return { minGapMs: 110 };
    return LIMITS[source];
  }

  /** https://medlineplus.gov/about/developers/webservices/ */
  private async medlinePlus(term: LiveTerm): Promise<LiveDocument[]> {
    const query = new URLSearchParams({ db: "healthTopics", term: term.name, retmax: "5", tool: "medsync-billing" });
    const { status, text } = await this.request("MEDLINEPLUS", `https://wsearch.nlm.nih.gov/ws/query?${query}`);
    if (status !== 200) return [];
    const plain = (value: string) => toText(decode(value)).replace(/\n+/g, " ").trim();
    const documents = [...text.matchAll(/<document[^>]*\surl="([^"]+)"[^>]*>([\s\S]*?)<\/document>/g)].map(([, url, inner]) => {
      const field = (name: string) => inner.match(new RegExp(`<content name="${name}">([\\s\\S]*?)</content>`))?.[1] ?? "";
      // Its section titles ("What is asthma?") arrive as plain lines, so they're made headings again.
      const summary = toText(decode(field("FullSummary"))).split("\n").map((line) => (/^[A-Z][^.!]{3,110}\?$/.test(line) ? `## ${line}` : line)).join("\n");
      return { url: decode(url), title: plain(field("title")), summary };
    });
    // Only MedlinePlus's own English topic pages. Encyclopedia pages are licensed, so never.
    const own = documents.filter((row) => /^https:\/\/medlineplus\.gov\/[a-z0-9]+\.html$/i.test(row.url) && row.summary.length > 100);
    const wanted = term.name.toLowerCase();
    const best = own.find((row) => row.title.toLowerCase() === wanted) ?? own[0];
    if (!best) return [];
    return [{ source: "MEDLINEPLUS", kind: "SUMMARY", title: best.title, url: best.url, publisher: PUBLISHERS.MEDLINEPLUS, text: best.summary }];
  }

  /** https://open.fda.gov/apis/drug/label/ */
  private async openFda(term: LiveTerm): Promise<LiveDocument[]> {
    const query = new URLSearchParams({ search: `openfda.generic_name:"${term.name.replace(/"/g, "")}"`, limit: "4" });
    const key = this.config.get<string>("OPENFDA_API_KEY");
    if (key) query.set("api_key", key);
    const { status, text } = await this.request("OPENFDA", `https://api.fda.gov/drug/label.json?${query}`);
    // 404 means no label matched.
    if (status === 404) return [];
    if (status !== 200) throw new RetryLater(`OPENFDA answered ${status}.`);
    const label = bestLabel((JSON.parse(text) as { results?: FdaLabel[] }).results ?? [], term.name);
    const body = label ? labelBody(label) : "";
    if (!label?.set_id || !body) return [];
    const date = label.effective_time && /^\d{8}$/.test(label.effective_time) ? `${label.effective_time.slice(0, 4)}-${label.effective_time.slice(4, 6)}-${label.effective_time.slice(6)}` : undefined;
    return [{ source: "OPENFDA", kind: "LABEL", title: term.name.replace(/\b[a-z]/g, (letter) => letter.toUpperCase()), url: dailyMedUrl(label.set_id), publisher: PUBLISHERS.OPENFDA, text: body, published: date }];
  }

  /** https://dailymed.nlm.nih.gov/dailymed/app-support-web-services.cfm */
  private async dailyMed(term: LiveTerm): Promise<LiveDocument[]> {
    const query = new URLSearchParams({ drug_name: term.name, pagesize: "20" });
    const { status, text } = await this.request("DAILYMED", `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json?${query}`);
    if (status !== 200) return [];
    const rows = (JSON.parse(text) as { data?: Array<{ setid: string; title: string; published_date: string }> }).data ?? [];
    const name = term.name.toUpperCase();
    // Only labels for this medicine alone, not combinations with others.
    const own = rows.filter((row) => row.title.toUpperCase().startsWith(name) && (/\bAND\b/.test(name) || !/\bAND\b/.test(row.title.toUpperCase())));
    const newest = own.sort((a, b) => Date.parse(b.published_date) - Date.parse(a.published_date))[0];
    if (!newest) return [];
    return [{ source: "DAILYMED", kind: "LATEST", title: `Latest label: ${newest.title.replace(/\s+/g, " ").toLowerCase().replace(/(^|[\s[(])[a-z]/g, (letter) => letter.toUpperCase())}`, url: dailyMedUrl(newest.setid), publisher: PUBLISHERS.DAILYMED, published: newest.published_date }];
  }

  /** https://www.ncbi.nlm.nih.gov/books/NBK25501/ */
  private async pubMed(term: LiveTerm): Promise<LiveDocument[]> {
    const common = new URLSearchParams({ db: "pubmed", retmode: "json", tool: "medsync-billing" });
    const email = this.config.get<string>("NCBI_EMAIL");
    const key = this.config.get<string>("NCBI_API_KEY");
    if (email) common.set("email", email);
    if (key) common.set("api_key", key);
    const name = term.name.replace(/["[\]()]/g, "");
    // Recent guidelines and reviews first, because they summarize many studies.
    const search = new URLSearchParams(common);
    search.set("term", `("${name}"[MeSH Terms] OR "${name}"[Title]) AND (practice guideline[pt] OR guideline[pt] OR systematic review[pt]) AND "last 5 years"[dp] AND english[la]`);
    search.set("retmax", "3");
    search.set("sort", "relevance");
    const found = await this.request("PUBMED", `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?${search}`);
    if (found.status !== 200) return [];
    const ids: string[] = (JSON.parse(found.text) as { esearchresult?: { idlist?: string[] } }).esearchresult?.idlist ?? [];
    if (!ids.length) return [];
    const summary = new URLSearchParams(common);
    summary.set("id", ids.join(","));
    const details = await this.request("PUBMED", `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?${summary}`);
    if (details.status !== 200) return [];
    const records = (JSON.parse(details.text) as { result?: Record<string, { title?: string; fulljournalname?: string; pubdate?: string; pubtype?: string[] }> }).result ?? {};
    // Titles and citation details only. Abstracts can be copyrighted, so they're never copied.
    return ids.flatMap((id) => {
      const row = records[id];
      if (!row?.title) return [];
      const kind = row.pubtype?.find((type) => /guideline/i.test(type)) ? "Guideline" : "Review";
      return [{ source: "PUBMED" as const, kind: "RESEARCH" as const, title: `${kind}: ${decode(row.title).replace(/<[^>]+>/g, "").replace(/\.$/, "")}${row.fulljournalname ? ` (${decode(row.fulljournalname)})` : ""}`, url: `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(id)}/`, publisher: PUBLISHERS.PUBMED, published: row.pubdate }];
    });
  }
}
