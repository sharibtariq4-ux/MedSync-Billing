// API › Revenue cycle › billing · helper · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Line-by-line results from earlier payers, used on secondary claims.
import { Prisma } from "@prisma/client";
import type { CobDetails, CobLine } from "./claim-form";
import type { Adjustment, RemitService } from "./edi-835";

/** The part of a posted remittance kept on the claim's history. */
export type RemittanceDetail = {
  adjustments: Adjustment[];
  claimAdjustments?: Adjustment[] | null;
  services?: RemitService[] | null;
};

type Line = { lineNumber: number; serviceCode: string; modifiers: string[]; chargeAmount: Prisma.Decimal };

const cents = (value: Prisma.Decimal | number | string) => Math.round(Number(value) * 100);
const total = (rows: Adjustment[]) => rows.reduce((sum, row) => sum + cents(row.amount), 0);
const present = (rows: Adjustment[]) =>
  rows.filter((row) => cents(row.amount) !== 0).map((row) => ({ group: row.group, reason: row.reason, amount: Number(row.amount).toFixed(2) }));
const sameModifiers = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();

/**
 * Line-by-line payments from the earlier payer for the next payer's claim (837 loop 2430).
 * Returned only when every remittance line matches one claim line, every line balances
 * (charge = paid + adjustments) and the total equals what was posted. Otherwise null, and
 * the claim reports whole-claim totals: payers reject line amounts that don't add up.
 */
export function cobLines(detail: RemittanceDetail, lines: Line[], posted: Prisma.Decimal): Pick<CobDetails, "lines" | "claimAdjustments"> | null {
  const services = detail.services ?? [];
  const claimAdjustments = detail.claimAdjustments;
  if (!claimAdjustments || !services.length || services.length !== lines.length) return null;

  const left = [...services];
  const matched: CobLine[] = [];
  for (const line of lines) {
    const fits = (service: RemitService) =>
      service.code.toUpperCase() === line.serviceCode.toUpperCase() && cents(service.charge) === cents(line.chargeAmount);
    let index = left.findIndex((service) => fits(service) && sameModifiers(service.modifiers, line.modifiers));
    if (index < 0) index = left.findIndex(fits);
    if (index < 0) return null;
    const [service] = left.splice(index, 1);
    if (cents(service.charge) !== cents(service.paid) + total(service.adjustments)) return null;
    matched.push({
      lineNumber: line.lineNumber,
      code: service.code,
      modifiers: service.modifiers,
      units: service.units,
      paid: Number(service.paid).toFixed(2),
      adjustments: present(service.adjustments),
    });
  }
  const paid = matched.reduce((sum, line) => sum + cents(line.paid), 0) - total(claimAdjustments);
  if (paid !== cents(posted)) return null;
  return { lines: matched, claimAdjustments: present(claimAdjustments) };
}
