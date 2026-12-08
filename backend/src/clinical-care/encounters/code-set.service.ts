// API › Clinical care › encounters · business logic (service) · used by: Doctor and Biller
// What it does: Read-only access to the CMS code sets loaded by scripts/import-code-sets.cjs.
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { displayCode, normalizeCode } from "./code-format";

export type CodeSetSystem = "ICD10CM" | "HCPCS";

export type CodeMatch = {
  system: CodeSetSystem;
  code: string;
  display: string;
  description: string;
  billable: boolean;
  terminated: boolean;
};

/** Read-only access to the CMS code sets loaded by scripts/import-code-sets.cjs. */
@Injectable()
export class CodeSetService {
  constructor(private readonly prisma: PrismaService) {}

  /** By code prefix ("E11", "e11.6") or by words in the description ("type 2 diabetes"). */
  async search(system: CodeSetSystem, query: string, limit = 20): Promise<CodeMatch[]> {
    const normalized = normalizeCode(query);
    const looksLikeCode = /^[A-Z][0-9A-Z]{1,6}$/.test(normalized) && /\d/.test(normalized);
    const words = query.trim().split(/\s+/).filter((word) => word.length > 1).slice(0, 6);

    const where: Prisma.CodeSetEntryWhereInput = looksLikeCode
      ? { system, code: { startsWith: normalized } }
      : { system, AND: words.map((word) => ({ description: { contains: word, mode: "insensitive" as const } })) };

    const rows = await this.prisma.codeSetEntry.findMany({
      where,
      // Billable, active codes first; within those, shorter (more general) codes first.
      orderBy: [{ billable: "desc" }, { terminated: "asc" }, { code: "asc" }],
      take: Math.min(limit, 50),
    });
    return rows.map((row) => this.present(row));
  }

  /** Exact lookups for validation; the map is keyed by normalized code. */
  async lookup(system: CodeSetSystem, codes: string[]): Promise<Map<string, CodeMatch>> {
    if (!codes.length) return new Map();
    const rows = await this.prisma.codeSetEntry.findMany({ where: { system, code: { in: codes } } });
    return new Map(rows.map((row) => [row.code, this.present(row)]));
  }

  /** Which code-set releases are loaded, for the UI and for honest validation messages. */
  async status() {
    const groups = await this.prisma.codeSetEntry.groupBy({ by: ["system", "version"], _count: { _all: true } });
    return groups.map((group) => ({ system: group.system, version: group.version, codes: group._count._all }));
  }

  async isLoaded(system: CodeSetSystem): Promise<boolean> {
    return (await this.prisma.codeSetEntry.count({ where: { system }, take: 1 })) > 0;
  }

  private present(row: { system: string; code: string; description: string; billable: boolean; terminated: boolean }): CodeMatch {
    return {
      system: row.system as CodeSetSystem,
      code: row.code,
      display: displayCode(row.system, row.code),
      description: row.description,
      billable: row.billable,
      terminated: row.terminated,
    };
  }
}
