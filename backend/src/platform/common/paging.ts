// API › Platform › common · helper · used by: all portals
// What it does: Page-by-page lists (cursor paging) for long tables.
import { BadRequestException } from "@nestjs/common";
import { IsOptional, IsString, MaxLength } from "class-validator";

/** Rows per page in history lists. The website's LoadOlder component uses the same number. */
export const PAGE_SIZE = 200;

/** Query for a paged list: the last id already shown. */
export class AfterDto {
  @IsOptional() @IsString() @MaxLength(40) after?: string;
}

type Table = { count(args: { where: { id: string; organizationId: string } }): Promise<number> };

/**
 * Prisma arguments for the page after the row with id `after`. The query's orderBy must end
 * with the id, so rows with the same date keep one order, and its filter must include
 * NOT: { id: after }. (Prisma's usual `skip: 1` would drop a different row if the last one
 * shown no longer matches the filter, for example a payment that was just posted.)
 */
export async function pageAfter(table: Table, organizationId: string, after?: string, size = PAGE_SIZE): Promise<{ take: number; cursor?: { id: string } }> {
  if (!after) return { take: size };
  // Without this check an unknown id would look like the end of the list.
  if (!(await table.count({ where: { id: after, organizationId } }))) {
    throw new BadRequestException("The list changed while it was loading. Reload the page.");
  }
  return { take: size, cursor: { id: after } };
}
