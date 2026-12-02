import { Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";

export type Source = { title: string; url: string; publisher: string };
export type KnowledgeHit = { kind: string; title: string; text: string; sources: Source[]; score: number; body: string };

type Article = { id: string; source: string; kind: string; title: string; aliases: string[]; body: string; url: string };
type Entry = { article: Article; names: string[]; length: number };
type Index = { entries: Entry[]; postings: Map<string, Array<[number, number]>>; averageLength: number; links: Map<string, Source[]>; version: string };

const PUBLISHERS: Record<string, string> = {
  MedlinePlus: "MedlinePlus, National Library of Medicine",
  "MedlinePlus Connect": "MedlinePlus, National Library of Medicine",
  openFDA: "FDA label on DailyMed, National Library of Medicine",
  NIH: "National Institutes of Health",
  WHO: "World Health Organization",
};

const STOP_WORDS = new Set(
  ("a an and are as at be been being but by can could did do does for from give had has have how i if in into is it its me my of on or our please shall should show so " +
    "some tell than that the their them then there these they this to today us was we were what when where which who why will with would you your about explain define " +
    "meaning mean means information info know need want help get getting any more most used use taking take work works like kind type types common general good bad best " +
    "cause causes caused symptom symptoms sign signs treat treated treatment treatments prevent prevented prevention avoid diagnosed diagnosis risk risks effect effects side warning warnings " +
    "medicine medicines medication medications drug drugs disease diseases condition test tests result results level levels normal high low healthy health hota hoti hai ka ki ke se mein").split(" "),
);

/** Which part of an article answers the question. */
const SECTIONS: Array<[RegExp, RegExp]> = [
  [/\b(symptoms?|signs?|feel like)\b/, /symptom|sign/i],
  [/\b(causes?|caused|why do people get)\b/, /cause/i],
  [/\b(prevent\w*|avoid)\b/, /prevent/i],
  [/\b(treat\w*|cure|manage|control)\b/, /treat|manage/i],
  [/\b(diagnos\w*|find out)\b/, /diagnos/i],
  [/\b(risks?|who gets)\b/, /risk|who is/i],
  [/\b(side effects?|reactions?)\b/, /side effect/i],
  [/\b(warnings?|safe|danger\w*)\b/, /warning|ask a doctor/i],
  [/\b(interact\w*|other medicines?|together)\b/, /other medicines/i],
  [/\b(results?|levels?|high|low|mean|means|normal)\b/, /results mean/i],
  [/\b(prepare|fasting|before the test)\b/, /prepare/i],
];

const stem = (word: string) => (word.length > 4 ? word.replace(/ies$/, "y").replace(/(?<!s|u|i)s$/, "") : word);
export const words = (text: string) => (text.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").match(/[a-z0-9]+/g) ?? []).map(stem);
const useful = (text: string) => [...new Set((text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((word) => word.length > 1 && !STOP_WORDS.has(word)).map(stem))];

/** Searches the saved health information in memory, so questions never leave this server. */
@Injectable()
export class KnowledgeService implements OnApplicationBootstrap {
  private readonly logger = new Logger(KnowledgeService.name);
  private index: Index | null = null;
  private checkedAt = 0;
  private loading: Promise<Index> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /** Loads the articles when the API starts, so the first health answer is quick too. */
  onApplicationBootstrap() {
    void this.load().catch((error: unknown) => this.logger.warn(`Health information wasn't loaded yet: ${error instanceof Error ? error.name : "unknown"}`));
  }

  /** The best matches, or an empty list when nothing is close enough to trust. */
  async search(question: string, options: { kinds?: string[]; limit?: number } = {}): Promise<KnowledgeHit[]> {
    const terms = useful(question);
    if (!terms.length) return [];
    const index = await this.load();
    const scores = new Map<number, number>();
    const matched = new Map<number, Set<string>>();
    for (const term of terms) {
      const postings = index.postings.get(term);
      if (!postings) continue;
      const weight = Math.log(1 + (index.entries.length - postings.length + 0.5) / (postings.length + 0.5));
      for (const [position, count] of postings) {
        const { length } = index.entries[position];
        // BM25 with its usual settings.
        const score = (weight * count * 2.2) / (count + 1.2 * (0.25 + (0.75 * length) / index.averageLength));
        scores.set(position, (scores.get(position) ?? 0) + score);
        (matched.get(position) ?? matched.set(position, new Set()).get(position)!).add(term);
      }
    }
    const asked = terms.join(" ");
    const results: Array<{ entry: Entry; score: number; named: boolean }> = [];
    for (const [position, base] of scores) {
      const entry = index.entries[position];
      if (options.kinds && !options.kinds.includes(entry.article.kind)) continue;
      let nameScore = 0;
      entry.names.forEach((name, order) => {
        if (!name) return;
        const nameWords = name.split(" ");
        // The official title counts slightly more than its other names.
        const bonus = order === 0 ? 4 : 0;
        if (name === asked) nameScore = Math.max(nameScore, 60 + bonus);
        else if (nameWords.every((word) => terms.includes(word))) nameScore = Math.max(nameScore, 30 + nameWords.length * 4 + bonus);
        else if (terms.every((term) => nameWords.includes(term))) nameScore = Math.max(nameScore, 12 + bonus - nameWords.length);
      });
      const coverage = matched.get(position)!.size / terms.length;
      // Without a matching name, most of the words must be in the article.
      if (!nameScore && (coverage < 0.6 || base < 9)) continue;
      results.push({ entry, score: base * coverage + nameScore, named: nameScore >= 30 });
    }
    results.sort((a, b) => b.score - a.score);
    // If the question names something, other articles that only mention it aren't shown.
    const named = results.some((row) => row.named);
    return results
      .filter((row) => !named || row.named)
      .slice(0, options.limit ?? 1)
      .map(({ entry: { article }, score }) => ({
        kind: article.kind,
        title: article.title,
        text: this.excerpt(article, question),
        body: article.body,
        score,
        sources: [
          { title: article.title, url: article.url, publisher: PUBLISHERS[article.source] ?? article.source },
          ...(index.links.get(article.title.toLowerCase()) ?? []),
        ].slice(0, 4),
      }));
  }

  /** How many articles are saved, for the settings page. */
  async status() {
    const [articles, newest] = await Promise.all([
      this.prisma.knowledgeArticle.groupBy({ by: ["source"], _count: { _all: true }, _max: { importedAt: true }, orderBy: { source: "asc" } }),
      this.prisma.knowledgeArticle.aggregate({ _max: { importedAt: true } }),
    ]);
    return {
      updatedAt: newest._max.importedAt,
      sources: articles.map((row) => ({ source: row.source, articles: row._count._all, updatedAt: row._max.importedAt })),
    };
  }

  /** Whole lines from the part that answers the question. Never reworded. */
  excerpt(article: { body: string; kind: string }, question: string): string {
    const parts = article.body.split(/\n?## /).map((part, position) => {
      const [first, ...rest] = part.split("\n");
      return position === 0 && !article.body.startsWith("## ") ? { heading: "", lines: part.split("\n") } : { heading: first, lines: rest };
    }).filter((part) => part.lines.some((line) => line.trim()));
    const lower = question.toLowerCase();
    const wanted = SECTIONS.filter(([asked]) => asked.test(lower)).map(([, heading]) => heading);
    const matching = parts.filter((part) => part.heading && wanted.some((heading) => heading.test(part.heading)));
    // Warnings always come with a medicine's uses.
    const chosen = article.kind === "DRUG"
      ? parts.filter((part) => matching.includes(part) || /used for|warning/i.test(part.heading))
      : matching.length ? matching.slice(0, 2) : parts.slice(0, article.kind === "LAB" ? 2 : 1);

    const output: string[] = [];
    let length = 0;
    for (const part of chosen) {
      if (part.heading && (chosen.length > 1 || matching.length)) output.push(`## ${part.heading}`);
      for (const line of part.lines) {
        if (length > 0 && length + line.length > (article.kind === "DRUG" ? 2600 : 1500)) return output.join("\n");
        output.push(line);
        length += line.length;
      }
    }
    return output.join("\n");
  }

  /** Reloads only after an import. Checks at most every five minutes. */
  private async load(): Promise<Index> {
    if (this.index && Date.now() - this.checkedAt < 300_000) return this.index;
    this.loading ??= this.build().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private async build(): Promise<Index> {
    const state = await this.prisma.knowledgeArticle.aggregate({ _count: { _all: true }, _max: { importedAt: true } });
    const version = `${state._count._all}:${state._max.importedAt?.getTime() ?? 0}`;
    this.checkedAt = Date.now();
    if (this.index?.version === version) return this.index;

    const articles = await this.prisma.knowledgeArticle.findMany({ select: { id: true, source: true, kind: true, title: true, aliases: true, body: true, url: true } });
    const index: Index = { entries: [], postings: new Map(), averageLength: 1, links: new Map(), version };
    let total = 0;
    for (const article of articles) {
      if (article.kind === "LINK") {
        const link = { title: article.title, url: article.url, publisher: PUBLISHERS[article.source] ?? article.source };
        for (const name of article.aliases) {
          const list = index.links.get(name.toLowerCase()) ?? [];
          // WHO first, then NIH.
          if (article.source === "WHO") list.unshift(link);
          else list.push(link);
          index.links.set(name.toLowerCase(), list);
        }
        continue;
      }
      const position = index.entries.length;
      const all = words(`${article.title} ${article.title} ${article.aliases.join(" ")} ${article.body}`);
      const counts = new Map<string, number>();
      for (const word of all) counts.set(word, (counts.get(word) ?? 0) + 1);
      for (const [word, count] of counts) {
        const list = index.postings.get(word);
        if (list) list.push([position, count]);
        else index.postings.set(word, [[position, count]]);
      }
      const names = [article.title, ...article.aliases].map((name) => useful(name).join(" "));
      index.entries.push({ article, names, length: all.length });
      total += all.length;
    }
    index.averageLength = Math.max(1, total / Math.max(1, index.entries.length));
    this.index = index;
    this.logger.log(`Health information ready: ${index.entries.length} articles.`);
    return index;
  }
}
