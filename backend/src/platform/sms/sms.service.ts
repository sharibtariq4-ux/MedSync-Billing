// API › Platform › sms · business logic (service) · used by: all portals (outgoing text messages)
// What it does: Text messages through Twilio's REST API (https://www.twilio.com/docs/messaging/api).
import { createHmac, timingSafeEqual } from "node:crypto";
import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PracticeCredentials, type TwilioKeys } from "../integrations/practice-credentials.service";
import { DEMO_NO_MESSAGES, isDemoWork } from "../common/demo-mode";

/**
 * Text messages through Twilio's REST API (https://www.twilio.com/docs/messaging/api).
 * Uses the practice's own Twilio keys, or the server's (see PracticeCredentials), with a
 * messaging service (recommended: A2P 10DLC-registered) or a from number.
 *
 * Messages carry the minimum needed (practice name and visit time, never diagnoses
 * or visit reasons) and are sent only to patients who agreed to texts.
 */
@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly credentials: PracticeCredentials,
  ) {}

  async isConfigured(organizationId: string): Promise<boolean> {
    if (isDemoWork()) return false;
    try {
      return Boolean(await this.credentials.twilio(organizationId));
    } catch {
      return false;
    }
  }

  /** US/Canada numbers to E.164 (+1XXXXXXXXXX); other numbers must already start with +. Null when unusable. */
  static toE164(phone: string | null | undefined): string | null {
    const raw = (phone ?? "").trim();
    if (!raw) return null;
    if (raw.startsWith("+")) {
      const digits = raw.slice(1).replace(/\D/g, "");
      return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
    }
    const digits = raw.replace(/\D/g, "");
    if (digits.length === 10) return `+1${digits}`;
    if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
    return null;
  }

  /** Sends one text. Throws 503 when not configured and 502 when Twilio refuses it. Returns Twilio's message id. */
  async send(organizationId: string, to: string, body: string): Promise<string> {
    // The public demo hospital never sends texts (see common/demo-mode.ts).
    if (isDemoWork()) throw new ServiceUnavailableException(DEMO_NO_MESSAGES);
    const account = await this.credentials.twilio(organizationId);
    if (!account) throw new ServiceUnavailableException("Text messaging (Twilio) isn't set up for this practice.");
    const keys: TwilioKeys = account.keys;
    const number = SmsService.toE164(to);
    if (!number) throw new BadGatewayException("That phone number can't receive texts.");
    const sid = keys.accountSid;
    const base = (this.config.get<string>("TWILIO_API_BASE") ?? "https://api.twilio.com").replace(/\/$/, "");
    const form = new URLSearchParams({ To: number, Body: body.slice(0, 640) });
    if (keys.messagingServiceSid) form.set("MessagingServiceSid", keys.messagingServiceSid);
    else form.set("From", keys.fromNumber ?? "");

    let response: Response;
    try {
      response = await fetch(`${base}/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${sid}:${keys.authToken}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      this.logger.error(`Twilio unreachable: ${String(error)}`);
      throw new BadGatewayException("The text message service couldn't be reached.");
    }
    const data = (await response.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
    if (!response.ok || !data.sid) {
      // Twilio error codes, e.g. 21610 (recipient replied STOP), 21211 (invalid number).
      this.logger.warn(`Twilio refused a message: ${response.status} ${data.code ?? ""} ${data.message ?? ""}`);
      throw new BadGatewayException(data.code === 21610 ? "This number has opted out of texts (replied STOP)." : "The text message service refused the message.");
    }
    return data.sid;
  }

  /**
   * Checks the X-Twilio-Signature on an incoming webhook: base64 HMAC-SHA1 of the full
   * public URL followed by each POST parameter name and value, sorted by name.
   */
  verifySignature(token: string, url: string, params: Record<string, string>, signature: string | undefined): boolean {
    if (!token || !signature) return false;
    const payload = url + Object.keys(params).sort().map((key) => `${key}${params[key]}`).join("");
    const expected = createHmac("sha1", token).update(payload, "utf8").digest("base64");
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}

/** Keywords carriers and Twilio treat as opt-out and opt-in. */
export const OPT_OUT_WORDS = ["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "OPTOUT", "REVOKE"];
export const OPT_IN_WORDS = ["START", "YES", "UNSTOP", "OPTIN"];
