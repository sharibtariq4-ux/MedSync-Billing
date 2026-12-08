// API › AI assistant › ai · helper · used by: all portals (MedBot)
/**
 * Turns official health pages and drug labels into safe plain text. Used for saved articles
 * (scripts/import-knowledge.cjs) and live lookups, so both follow the same rules.
 */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", deg: "°", micro: "µ", eacute: "é", hellip: "…" };

export function decode(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;
    const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
  });
}

/** HTML to plain text with "## " headings and "- " lists. All other markup is removed. */
export function toText(html: string): string {
  return decode(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
      .replace(/\s+/g, " ")
      .replace(/<h[1-6][^>]*>/gi, "\n\n## ")
      .replace(/<\/h[1-6]>/gi, "\n")
      .replace(/<li[^>]*>/gi, "\n- ")
      .replace(/<\/?(p|ul|ol|div|br)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line && line !== "-" && line !== "##")
    .join("\n");
}

/** Dose amounts, or advice to start, stop or change a medicine. Such sentences are never shown. */
export const UNSAFE = /\b\d[\d,.]*\s*(mg|mcg|µg|g|ml|units?|iu|tablets?|capsules?|doses?|times (a|per) day)\b|\b(dos(e|es|age|ing)|discontinu\w*|titrat\w*|withdraw\w*|stop (use|using|taking)|(reduce|increase|adjust|skip|double)\w* (the|your)|twice|once daily|every \d+ hours)\b/i;

/** Whole sentences only, without dose amounts or advice to stop or change a medicine. */
export function labelText(sections: string[] | undefined, max: number): string {
  const text = (sections ?? []).join(" ")
    .replace(/\[\s*see[^\]]*\]/gi, "")
    .replace(/\(\s*\d+(\.\d+)*(\s*,\s*\d+(\.\d+)*)*\s*\)/g, "")
    .replace(/^\s*(\d+(\.\d+)*\s+)?(BOXED WARNING|INDICATIONS\s*(AND|&)\s*USAGE|ADVERSE REACTIONS|DRUG INTERACTIONS|CONTRAINDICATIONS|WARNINGS?\s*(AND|&)\s*PRECAUTIONS|WARNINGS?|Uses?|Purpose)\b:?\s*/i, "")
    .replace(/[•●○]|\bо\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  let result = "";
  for (const sentence of text.match(/[^.!?]+(?:\.\d[^.!?]*)*[.!?]?/g) ?? []) {
    const clean = sentence.replace(/\s+\d+\.\d+\s+(?=[A-Z])/g, " ").trim();
    if (clean.length < 12 || UNSAFE.test(clean)) continue;
    if (result.length + clean.length > max) break;
    result += `${result ? " " : ""}${clean}`;
  }
  return result;
}

/** One openFDA label. Field names are openFDA's. */
export type FdaLabel = {
  set_id?: string;
  effective_time?: string;
  openfda?: { generic_name?: string[]; substance_name?: string[]; route?: string[] };
} & Partial<Record<"indications_and_usage" | "boxed_warning" | "warnings" | "warnings_and_cautions" | "do_not_use" | "ask_doctor" | "contraindications" | "adverse_reactions" | "drug_interactions" | "ask_doctor_or_pharmacist", string[]>>;

/** The safe parts of a label as "## " sections. Dosage sections are never read. */
export function labelBody(label: FdaLabel): string {
  const uses = labelText(label.indications_and_usage, 700);
  if (!uses) return "";
  const sections: Array<[string, string]> = [
    ["What it's used for", uses],
    ["Important warnings", labelText([...(label.boxed_warning ?? []), ...(label.warnings ?? label.warnings_and_cautions ?? [])], 900)],
    ["Who should ask a doctor first", labelText([...(label.do_not_use ?? []), ...(label.ask_doctor ?? []), ...(label.contraindications ?? [])], 600)],
    ["Possible side effects", labelText(label.adverse_reactions, 700)],
    ["Other medicines", labelText([...(label.drug_interactions ?? []), ...(label.ask_doctor_or_pharmacist ?? [])], 500)],
  ];
  return sections.filter(([, value]) => value).map(([title, value]) => `## ${title}\n${value}`).join("\n");
}

/** The label that best matches one medicine: only that medicine, taken by mouth or inhaled, with warnings. */
export function bestLabel<T extends FdaLabel>(labels: T[], name: string): T | undefined {
  const words = name.toLowerCase().split(/\s+/);
  const score = (label: T) => {
    const info = label.openfda ?? {};
    const generic = (info.generic_name ?? [""]).join(" ").toLowerCase();
    return ((info.substance_name ?? []).length === words.filter((word) => word !== "and").length || (info.substance_name ?? []).length === 1 ? 8 : 0)
      + (generic.startsWith(words[0]) ? 4 : 0)
      + ((info.route ?? []).some((route) => route === "ORAL" || route.startsWith("RESPIRATORY")) ? 2 : 0)
      + (label.boxed_warning || label.warnings || label.warnings_and_cautions ? 1 : 0);
  };
  return labels.filter((row) => row.set_id && row.indications_and_usage && row.openfda).sort((a, b) => score(b) - score(a))[0];
}

export const dailyMedUrl = (setId: string) => `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setId)}`;
