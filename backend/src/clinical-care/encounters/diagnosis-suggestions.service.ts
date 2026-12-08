// API › Clinical care › encounters · business logic (service) · used by: Doctor and Biller
// What it does: ICD-10 codes worth considering for a visit, taken only from what is already recorded for the patient: their documented problem list and codes on earlier visits, each checked against the official CMS code set.
import { Injectable, NotFoundException } from "@nestjs/common";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { normalizeCode } from "./code-format";
import { CodeSetService } from "./code-set.service";
import { EncounterService } from "./encounter.service";

const STOP_WORDS = new Set(["with", "without", "unspecified", "other", "and", "the", "of", "due", "to", "in", "or", "type", "specified", "disease", "disorder"]);

/**
 * ICD-10 codes worth considering for a visit, taken only from what is already recorded for the
 * patient: their documented problem list and codes on earlier visits, each checked against the
 * official CMS code set. Nothing is decided or saved here. The biller or doctor reads the note,
 * picks the codes that the note supports, and saves them themselves.
 */
@Injectable()
export class DiagnosisSuggestionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly codeSets: CodeSetService,
    private readonly encounters: EncounterService,
  ) {}

  async suggest(encounterId: string, user: AuthenticatedUser, ipAddress?: string) {
    // The same access rules as opening the encounter (and the same audit entry).
    await this.encounters.get(encounterId, user, ipAddress);
    const encounter = await this.prisma.encounter.findFirst({
      where: { id: encounterId, organizationId: user.organizationId },
      select: { id: true, patientId: true, serviceAt: true, chiefComplaint: true, clinicalNote: true, assessment: true, plan: true, diagnoses: { select: { code: true } } },
    });
    if (!encounter) throw new NotFoundException("Encounter not found.");
    const already = new Set(encounter.diagnoses.map((row) => row.code));
    const note = [encounter.chiefComplaint, encounter.clinicalNote, encounter.assessment, encounter.plan].filter(Boolean).join(" ").toLowerCase();

    const yearAgo = new Date(encounter.serviceAt.getTime() - 365 * 86_400_000);
    const [problems, earlier] = await Promise.all([
      this.prisma.clinicalItem.findMany({
        where: { organizationId: user.organizationId, patientId: encounter.patientId, kind: "PROBLEM", status: "ACTIVE", code: { not: null } },
        select: { name: true, code: true },
      }),
      this.prisma.encounterDiagnosis.findMany({
        where: { organizationId: user.organizationId, encounter: { patientId: encounter.patientId, id: { not: encounter.id }, serviceAt: { gte: yearAgo } } },
        select: { code: true },
      }),
    ]);

    const reasons = new Map<string, string[]>();
    const add = (code: string, reason: string) => {
      const key = normalizeCode(code);
      if (!key || already.has(key)) return;
      reasons.set(key, [...(reasons.get(key) ?? []), reason]);
    };
    for (const problem of problems) add(problem.code!, `On the problem list: ${problem.name}`);
    const counts = new Map<string, number>();
    for (const row of earlier) counts.set(row.code, (counts.get(row.code) ?? 0) + 1);
    for (const [code, count] of counts) add(code, `Coded on ${count} earlier visit${count === 1 ? "" : "s"} in the last year`);

    const found = await this.codeSets.lookup("ICD10CM", [...reasons.keys()]);
    const suggestions = [...reasons.entries()]
      .map(([code, why]) => {
        const entry = found.get(code);
        if (!entry) return null;
        const words = entry.description.toLowerCase().split(/[^a-z]+/).filter((word) => word.length > 3 && !STOP_WORDS.has(word));
        const mentioned = words.filter((word) => note.includes(word));
        return {
          code: entry.code,
          display: entry.display,
          description: entry.description,
          billable: entry.billable,
          terminated: entry.terminated,
          reasons: why,
          /** Words from the code's description that appear in this visit's note: a hint, not proof. */
          mentionedInNote: mentioned.slice(0, 5),
        };
      })
      .filter((row): row is NonNullable<typeof row> => Boolean(row))
      .sort((a, b) => b.mentionedInNote.length - a.mentionedInNote.length || b.reasons.length - a.reasons.length);

    return {
      suggestions: suggestions.slice(0, 15),
      hasNote: note.trim().length > 0,
      notice: "Suggestions only. Add a code only when this visit's note supports it.",
    };
  }
}
