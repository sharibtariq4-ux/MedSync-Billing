// API › Access › purchases · helper · used by: public pricing page and Admin panel
// What it does: The interface for charging a plan purchase, and the test provider that never moves real money.
import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";

export type Charge = { amount: number; currency: string; description: string; buyerEmail: string };
export type ChargeResult = { status: "TEST" | "PAID"; reference: string };

/**
 * Where the money for a package is taken. The checkout only talks to this interface, so a real
 * gateway (Stripe, JazzCash, Easypaisa...) can replace TestPaymentProvider without changing the
 * checkout: write a class with the same two members and provide it as PAYMENT_PROVIDER.
 */
export interface PaymentProvider {
  readonly name: string;
  charge(input: Charge): Promise<ChargeResult>;
}

export const PAYMENT_PROVIDER = Symbol("PAYMENT_PROVIDER");

/** No money moves. Every purchase it records is marked TEST. */
@Injectable()
export class TestPaymentProvider implements PaymentProvider {
  readonly name = "test";

  async charge(): Promise<ChargeResult> {
    return { status: "TEST", reference: `test_${randomUUID()}` };
  }
}
