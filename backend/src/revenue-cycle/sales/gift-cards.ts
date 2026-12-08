// API › Revenue cycle › sales · helper · used by: Receptionist, Biller and Patient
// What it does: Gift card codes, using and restoring gift card balances, and desk payment methods.
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomInt } from "node:crypto";
import { moneyFor } from "../../platform/common/currency";

type Tx = Prisma.TransactionClient;

/** No 0/O, 1/I/L: codes are read aloud and typed in at the desk. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** A 12-character code shown as XXXX-XXXX-XXXX (about 59 bits of randomness). */
export function newGiftCardCode() {
  let code = "";
  for (let index = 0; index < 12; index += 1) code += ALPHABET[randomInt(ALPHABET.length)];
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`;
}

/** Accepts codes typed with or without dashes, in any case. */
export function normalizeGiftCardCode(input: string) {
  const raw = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (raw.length !== 12) return null;
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
}

/**
 * Takes money off a gift card inside the caller's transaction. The balance check
 * and decrement are one conditional update, so two tills can't spend the same
 * balance twice.
 */
export async function redeemGiftCard(
  tx: Tx,
  input: { organizationId: string; code: string; amount: Prisma.Decimal; userId: string; saleId?: string; paymentId?: string; note?: string },
) {
  const code = normalizeGiftCardCode(input.code);
  if (!code) throw new BadRequestException("Enter the 12-character gift card code.");
  const card = await tx.giftCard.findFirst({ where: { organizationId: input.organizationId, code } });
  if (!card) throw new NotFoundException("No gift card has that code.");
  if (card.status !== "ACTIVE") throw new BadRequestException("That gift card has been cancelled.");
  if (card.expiresAt && card.expiresAt < new Date()) throw new BadRequestException("That gift card has expired.");
  const updated = await tx.giftCard.updateMany({
    where: { id: card.id, status: "ACTIVE", balance: { gte: input.amount } },
    data: { balance: { decrement: input.amount } },
  });
  if (updated.count !== 1) throw new BadRequestException(`That gift card only has ${await moneyFor(tx, input.organizationId, card.balance)} left.`);
  await tx.giftCardTransaction.create({
    data: {
      organizationId: input.organizationId,
      giftCardId: card.id,
      amount: input.amount.negated(),
      kind: "REDEEM",
      saleId: input.saleId ?? null,
      paymentId: input.paymentId ?? null,
      note: input.note ?? null,
      createdById: input.userId,
    },
  });
  return card;
}

/** Puts money back on a gift card (a voided sale or reversed payment). */
export async function restoreGiftCard(
  tx: Tx,
  input: { organizationId: string; giftCardId: string; amount: Prisma.Decimal; userId: string; saleId?: string; paymentId?: string; note?: string },
) {
  await tx.giftCard.update({ where: { id: input.giftCardId }, data: { balance: { increment: input.amount } } });
  await tx.giftCardTransaction.create({
    data: {
      organizationId: input.organizationId,
      giftCardId: input.giftCardId,
      amount: input.amount,
      kind: "RESTORE",
      saleId: input.saleId ?? null,
      paymentId: input.paymentId ?? null,
      note: input.note ?? null,
      createdById: input.userId,
    },
  });
}

export const BASE_PAYMENT_METHODS = ["CASH", "CHECK", "CARD", "GIFT_CARD", "ACCOUNT_CREDIT"] as const;

/** The practice's own extra payment methods, cleaned. */
export function customMethods(value: Prisma.JsonValue | null | undefined): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim()) : [];
}
