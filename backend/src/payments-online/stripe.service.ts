import { createHmac, timingSafeEqual } from "node:crypto";
import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

export type CheckoutSession = { id: string; url: string };

/**
 * Card payments through Stripe Checkout (https://docs.stripe.com/api/checkout/sessions).
 * Patients pay on Stripe's hosted page, so card numbers never reach MedSync (keeps the
 * practice in the simplest PCI scope, SAQ A). Needs STRIPE_SECRET_KEY and, to record
 * payments, STRIPE_WEBHOOK_SECRET from the webhook endpoint set up in Stripe.
 */
@Injectable()
export class StripeService {
  private readonly logger = new Logger(StripeService.name);

  constructor(private readonly config: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(this.config.get<string>("STRIPE_SECRET_KEY") && this.config.get<string>("STRIPE_WEBHOOK_SECRET"));
  }

  /** Test keys start with sk_test_; live keys with sk_live_. */
  mode(): "test" | "live" | null {
    const key = this.config.get<string>("STRIPE_SECRET_KEY") ?? "";
    return key.startsWith("sk_live_") || key.startsWith("rk_live_") ? "live" : key ? "test" : null;
  }

  async createCheckout(input: {
    amountCents: number;
    description: string;
    customerEmail: string | null;
    successUrl: string;
    cancelUrl: string;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<CheckoutSession> {
    if (!this.isConfigured()) throw new ServiceUnavailableException("Online card payments (Stripe) aren't configured on this server.");
    const form = new URLSearchParams({
      mode: "payment",
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": String(input.amountCents),
      "line_items[0][price_data][product_data][name]": input.description,
      "payment_method_types[0]": "card",
      // Sessions expire after 30 minutes so a stale balance can't be paid much later.
      expires_at: String(Math.floor(Date.now() / 1000) + 30 * 60),
    });
    if (input.customerEmail) form.set("customer_email", input.customerEmail);
    for (const [key, value] of Object.entries(input.metadata)) {
      form.set(`metadata[${key}]`, value);
      form.set(`payment_intent_data[metadata][${key}]`, value);
    }
    const data = await this.request<{ id: string; url: string }>("/v1/checkout/sessions", form, input.idempotencyKey);
    return { id: data.id, url: data.url };
  }

  private async request<T>(path: string, form: URLSearchParams, idempotencyKey: string): Promise<T> {
    const base = (this.config.get<string>("STRIPE_API_BASE") ?? "https://api.stripe.com").replace(/\/$/, "");
    let response: Response;
    try {
      response = await fetch(`${base}${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.get<string>("STRIPE_SECRET_KEY")}`,
          "Content-Type": "application/x-www-form-urlencoded",
          "Idempotency-Key": idempotencyKey,
        },
        body: form.toString(),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      this.logger.error(`Stripe unreachable: ${String(error)}`);
      throw new BadGatewayException("The card payment service couldn't be reached. Try again in a minute.");
    }
    const data = (await response.json().catch(() => ({}))) as T & { error?: { message?: string } };
    if (!response.ok) {
      this.logger.warn(`Stripe refused a request: ${response.status} ${data.error?.message ?? ""}`);
      throw new BadGatewayException("The card payment service refused the request.");
    }
    return data;
  }

  /**
   * Verifies the Stripe-Signature header (t=timestamp,v1=HMAC-SHA256 of "t.body")
   * against the raw request body. Rejects events older than 5 minutes (replays).
   */
  verifyWebhook(rawBody: Buffer, header: string | undefined, now = Date.now()): boolean {
    const secret = this.config.get<string>("STRIPE_WEBHOOK_SECRET");
    if (!secret || !header) return false;
    const parts = header.split(",").map((part) => part.split("=", 2) as [string, string]);
    const timestamp = Number(parts.find(([key]) => key === "t")?.[1]);
    const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value);
    if (!Number.isFinite(timestamp) || !signatures.length) return false;
    if (Math.abs(now / 1000 - timestamp) > 300) return false;
    const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody.toString("utf8")}`, "utf8").digest("hex");
    return signatures.some((signature) => {
      const a = Buffer.from(expected);
      const b = Buffer.from(signature);
      return a.length === b.length && timingSafeEqual(a, b);
    });
  }
}
