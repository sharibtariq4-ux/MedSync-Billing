import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
};

const RESEND_ENDPOINT = "https://api.resend.com/emails";

/**
 * Transactional email through Resend (https://resend.com). Requires
 * RESEND_API_KEY and MAIL_FROM (an address on a domain verified in Resend).
 * Nothing is ever reported as sent unless Resend accepted it.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly config: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(this.config.get<string>("RESEND_API_KEY") && this.config.get<string>("MAIL_FROM"));
  }

  /** Throws 503 when email delivery is not configured. */
  assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException(
        "Email delivery is not configured on this server yet, so verification and reset emails can't be sent. Please contact the MedSync administrator.",
      );
    }
  }

  async send(message: MailMessage): Promise<void> {
    this.assertConfigured();

    let response: Response;
    try {
      response = await fetch(RESEND_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.get<string>("RESEND_API_KEY")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: this.config.get<string>("MAIL_FROM"),
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
          ...(message.replyTo ? { reply_to: message.replyTo } : {}),
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      this.logger.error(`Email provider unreachable: ${String(error)}`);
      throw new ServiceUnavailableException("We couldn't send the email right now. Please try again in a moment.");
    }

    if (!response.ok) {
      // The provider's message is logged for operators, never returned to the client.
      this.logger.error(`Resend rejected an email (${response.status}): ${await response.text().catch(() => "")}`);
      throw new ServiceUnavailableException("We couldn't send the email right now. Please try again in a moment.");
    }
  }
}

/** Escapes text for interpolation into email HTML. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** A plain, brand-consistent wrapper for transactional emails. */
export function emailLayout(title: string, bodyHtml: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f4f7fb;font-family:Arial,Helvetica,sans-serif;color:#17283d">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden">
<tr><td style="background:#0c1929;padding:20px 28px;color:#ffffff;font-size:18px;font-weight:bold">MedSync <span style="color:#16c7b7">Billing</span></td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 16px;font-size:20px;color:#17283d">${escapeHtml(title)}</h1>
${bodyHtml}
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:#718096">MedSync Billing · This is an automated message.</p>
</td></tr></table></body></html>`;
}
