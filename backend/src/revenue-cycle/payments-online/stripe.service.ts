// API › Revenue cycle › payments-online · business logic (service) · used by: Patient (pay online) and Biller
// What it does: Talks to Stripe for card payments, saved cards and refunds.
import { createHmac, timingSafeEqual } from "node:crypto";
import { BadGatewayException, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { StripeKeys } from "../../platform/integrations/practice-credentials.service";

export type CheckoutSession = { id: string; url: string | null; status?: string | null; payment_status?: string | null };
export type StripeRefund = { id: string; amount: number; status: string | null; payment_intent: string | null };

export type PaymentIntent = {
  id: string;
  status: "succeeded" | "processing" | "canceled" | "requires_action" | "requires_payment_method" | "requires_confirmation" | "requires_capture";
  amount: number;
  amount_received?: number;
  currency: string;
  metadata: Record<string, string>;
};
export type SetupIntent = {
  id: string;
  status: string;
  customer: string | null;
  payment_method: { id: string; card?: { brand: string; last4: string; exp_month: number; exp_year: number } } | null;
};

/** Stripe answered and refused, so nothing was charged (as opposed to not answering). */
export class StripeRefusedError extends BadGatewayException {
  constructor(message: string, /** Safe to show to patients and staff. */ readonly reason = "The payment was refused") {
    super(message);
  }
}

/**
 * Card payments through Stripe Checkout (https://docs.stripe.com/api/checkout/sessions).
 * Patients pay on Stripe's hosted page, so card numbers never reach MedSync. Every call
 * takes the keys of the practice's own account (or the server's; see PracticeCredentials).
 */
@Injectable()
export class StripeService {
  private readonly logger = new Logger(StripeService.name);

  constructor(private readonly config: ConfigService) {}

  /** Test keys start with sk_test_ or rk_test_; live keys with sk_live_ or rk_live_. */
  static mode(secretKey: string): "test" | "live" {
    return /^(sk|rk)_live_/.test(secretKey) ? "live" : "test";
  }

  async createCheckout(keys: StripeKeys, input: {
    amountCents: number;
    /** USD or PKR. Stripe uses two decimal places for both. */
    currency: string;
    description: string;
    customerEmail: string | null;
    successUrl: string;
    cancelUrl: string;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<{ id: string; url: string }> {
    const form = new URLSearchParams({
      mode: "payment",
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": input.currency.toLowerCase(),
      "line_items[0][price_data][unit_amount]": String(input.amountCents),
      "line_items[0][price_data][product_data][name]": input.description,
      "payment_method_types[0]": "card",
      // Stripe's shortest allowed expiry is 30 minutes; the extra minute allows for clock differences.
      expires_at: String(Math.floor(Date.now() / 1000) + 31 * 60),
    });
    if (input.customerEmail) form.set("customer_email", input.customerEmail);
    for (const [key, value] of Object.entries(input.metadata)) {
      form.set(`metadata[${key}]`, value);
      form.set(`payment_intent_data[metadata][${key}]`, value);
    }
    const data = await this.request<CheckoutSession>(keys, "POST", "/v1/checkout/sessions", form, input.idempotencyKey);
    if (!data.url) throw new BadGatewayException("The card payment page couldn't be opened. Try again.");
    return { id: data.id, url: data.url };
  }

  getCheckout(keys: StripeKeys, sessionId: string): Promise<CheckoutSession> {
    return this.request(keys, "GET", `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`);
  }

  /** Closes an unpaid payment page. Stripe refuses when it's already paid or expired. */
  expireCheckout(keys: StripeKeys, sessionId: string): Promise<CheckoutSession> {
    return this.request(keys, "POST", `/v1/checkout/sessions/${encodeURIComponent(sessionId)}/expire`, new URLSearchParams());
  }

  refund(keys: StripeKeys, paymentIntentId: string, amountCents: number, idempotencyKey: string): Promise<StripeRefund> {
    return this.request(keys, "POST", "/v1/refunds", new URLSearchParams({ payment_intent: paymentIntentId, amount: String(amountCents) }), idempotencyKey);
  }

  createCustomer(keys: StripeKeys, metadata: Record<string, string>, idempotencyKey: string): Promise<{ id: string }> {
    return this.request(keys, "POST", "/v1/customers", new URLSearchParams(Object.entries(metadata).map(([key, value]) => [`metadata[${key}]`, value])), idempotencyKey);
  }

  /** A Stripe page where the patient saves a card, without paying anything. */
  async createCardSetup(keys: StripeKeys, input: { currency: string; customerId: string; metadata: Record<string, string>; successUrl: string; cancelUrl: string; idempotencyKey: string }): Promise<{ url: string }> {
    const form = new URLSearchParams({
      mode: "setup",
      currency: input.currency.toLowerCase(),
      customer: input.customerId,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      "payment_method_types[0]": "card",
    });
    for (const [key, value] of Object.entries(input.metadata)) form.set(`metadata[${key}]`, value);
    const data = await this.request<CheckoutSession>(keys, "POST", "/v1/checkout/sessions", form, input.idempotencyKey);
    if (!data.url) throw new BadGatewayException("The card page couldn't be opened. Try again.");
    return { url: data.url };
  }

  getSetupIntent(keys: StripeKeys, id: string): Promise<SetupIntent> {
    return this.request(keys, "GET", `/v1/setup_intents/${encodeURIComponent(id)}?expand[]=payment_method`);
  }

  detachCard(keys: StripeKeys, paymentMethodId: string): Promise<{ id: string }> {
    return this.request(keys, "POST", `/v1/payment_methods/${encodeURIComponent(paymentMethodId)}/detach`, new URLSearchParams());
  }

  /** Charges a saved card without the patient present, as they agreed. */
  chargeSavedCard(keys: StripeKeys, input: { amountCents: number; currency: string; customerId: string; paymentMethodId: string; metadata: Record<string, string>; idempotencyKey: string }): Promise<PaymentIntent> {
    const form = new URLSearchParams({
      amount: String(input.amountCents),
      currency: input.currency.toLowerCase(),
      customer: input.customerId,
      payment_method: input.paymentMethodId,
      "payment_method_types[0]": "card",
      off_session: "true",
      confirm: "true",
    });
    for (const [key, value] of Object.entries(input.metadata)) form.set(`metadata[${key}]`, value);
    return this.request(keys, "POST", "/v1/payment_intents", form, input.idempotencyKey);
  }

  /** The charge made for one of our records, if Stripe has it. */
  async findCharge(keys: StripeKeys, customerId: string, onlinePaymentId: string, createdAt: Date): Promise<PaymentIntent | null> {
    // A few minutes early, in case the two clocks differ.
    const since = Math.floor(createdAt.getTime() / 1000) - 300;
    let after = "";
    for (;;) {
      const query = new URLSearchParams({ customer: customerId, "created[gte]": String(since), limit: "100", ...(after ? { starting_after: after } : {}) });
      const page = await this.request<{ data: PaymentIntent[]; has_more: boolean }>(keys, "GET", `/v1/payment_intents?${query.toString()}`);
      const found = page.data.find((intent) => intent.metadata?.onlinePaymentId === onlinePaymentId);
      if (found) return found;
      if (!page.has_more || !page.data.length) return null;
      after = page.data[page.data.length - 1].id;
    }
  }

  cancelCharge(keys: StripeKeys, paymentIntentId: string): Promise<PaymentIntent> {
    return this.request(keys, "POST", `/v1/payment_intents/${encodeURIComponent(paymentIntentId)}/cancel`, new URLSearchParams());
  }

  private async request<T>(keys: StripeKeys, method: "GET" | "POST", path: string, form?: URLSearchParams, idempotencyKey?: string): Promise<T> {
    const base = (this.config.get<string>("STRIPE_API_BASE") ?? "https://api.stripe.com").replace(/\/$/, "");
    let response: Response;
    try {
      response = await fetch(`${base}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${keys.secretKey}`,
          ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
        },
        body: form?.toString(),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      this.logger.error(`Stripe unreachable: ${String(error)}`);
      throw new BadGatewayException("The card payment service couldn't be reached. Try again in a minute.");
    }
    const data = (await response.json().catch(() => null)) as (T & { error?: { message?: string; type?: string; code?: string } }) | null;
    if (!data) throw new BadGatewayException("The card payment service's answer couldn't be read. Try again in a minute.");
    if (!response.ok) {
      this.logger.warn(`Stripe refused a request: ${response.status} ${data.error?.message ?? ""}`);
      // These don't prove that nothing happened: Stripe is busy, or the same request is
      // already being handled. Every other 4xx is a real refusal.
      if (response.status >= 500 || [408, 409, 425, 429].includes(response.status) || data.error?.type === "idempotency_error") throw new BadGatewayException("The card payment service is busy. Try again in a minute.");
      throw new StripeRefusedError(
        "The card payment service refused the request.",
        data.error?.code === "authentication_required"
          ? "The bank needs the cardholder to approve it"
          : data.error?.code === "expired_card"
            ? "The card has expired"
            : data.error?.type === "card_error" ? "The card was declined" : "The payment was refused",
      );
    }
    return data;
  }

  /**
   * Verifies the Stripe-Signature header (t=timestamp,v1=HMAC-SHA256 of "t.body")
   * against the raw request body. Rejects events older than 5 minutes (replays).
   */
  verifyWebhook(secret: string, rawBody: Buffer, header: string | undefined, now = Date.now()): boolean {
    if (!secret || !header) return false;
    const parts = header.split(",").map((part) => part.split("=", 2) as [string, string]);
    const timestamp = Number(parts.find(([key]) => key === "t")?.[1]);
    const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value ?? "");
    if (!Number.isFinite(timestamp) || !signatures.length) return false;
    if (Math.abs(now / 1000 - timestamp) > 300) return false;
    const expected = createHmac("sha256", secret).update(`${timestamp}.`, "utf8").update(rawBody).digest("hex");
    return signatures.some((signature) => {
      const a = Buffer.from(expected);
      const b = Buffer.from(signature);
      return a.length === b.length && timingSafeEqual(a, b);
    });
  }
}
