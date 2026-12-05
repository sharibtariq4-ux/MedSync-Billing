import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { createTransport } from "nodemailer";

export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
};

const RESEND_ENDPOINT = "https://api.resend.com/emails";

/**
 * Email through Resend (RESEND_API_KEY and MAIL_FROM), or through an SMTP account such as
 * Gmail with Nodemailer (SMTP_USER and SMTP_PASS).
 *
 * SMTP sends only website questions unless SMTP_USE_FOR=all. A personal mailbox usually
 * has no BAA, and other emails, such as appointment reminders, are about patients.
 * Nothing is ever reported as sent unless the service accepted it.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly config: ConfigService) {}

  /** Whether the app's own emails (sign-up, resets, reminders, notifications) can be sent. */
  isConfigured(): boolean {
    return this.hasResend() || (this.hasSmtp() && this.config.get<string>("SMTP_USE_FOR")?.trim().toLowerCase() === "all");
  }

  /** Whether website questions can be emailed. */
  canSendContact(): boolean {
    return this.hasSmtp() || this.hasResend();
  }

  private hasResend() {
    return Boolean(this.config.get<string>("RESEND_API_KEY") && this.config.get<string>("MAIL_FROM"));
  }

  private hasSmtp() {
    return Boolean(this.config.get<string>("SMTP_USER")?.trim() && this.config.get<string>("SMTP_PASS")?.trim());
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
    return this.hasResend() ? this.sendWithResend(message) : this.sendWithSmtp(message);
  }

  /** Website questions: through SMTP when it's set up, otherwise Resend. */
  async sendContact(message: MailMessage): Promise<void> {
    if (!this.canSendContact()) throw new ServiceUnavailableException("Email isn't set up on this server.");
    return this.hasSmtp() ? this.sendWithSmtp(message) : this.sendWithResend(message);
  }

  private async sendWithSmtp(message: MailMessage): Promise<void> {
    const user = this.config.get<string>("SMTP_USER", "").trim();
    const port = Number(this.config.get<string>("SMTP_PORT") || 465);
    const secure = port === 465;
    const host = this.config.get<string>("SMTP_HOST")?.trim() || "smtp.gmail.com";
    // Nodemailer asks the DNS server itself, and gives up (EDNS) if it's slow without trying
    // the computer's normal lookup. So look the address up first, the way other connections do.
    const address = isIP(host) ? host : await lookup(host, { order: "ipv4first" }).then((found) => found.address, () => host);
    const transport = createTransport({
      host: address,
      // The certificate is still checked against the server's name, not its address.
      tls: isIP(host) ? {} : { servername: host },
      port,
      secure,
      // Never send the password or the message unencrypted.
      requireTLS: !secure,
      // Google shows app passwords with spaces, which aren't part of the password.
      auth: { user, pass: this.config.get<string>("SMTP_PASS", "").replace(/\s/g, "") },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
      // Messages contain text from website visitors, so never let one load a file or address.
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    try {
      const result = await transport.sendMail({
        // Gmail only sends from the account itself.
        from: { name: "MedSync Billing", address: user },
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        replyTo: message.replyTo,
      });
      if (!result.accepted.length) throw new Error("The mail server didn't accept the recipient.");
      // No addresses, names or codes in the log: only that the mail server took it, for checking a missing email.
      this.logger.log(`Email accepted by the mail server (${result.response.slice(0, 12)}).`);
    } catch (error) {
      // The code only (for example EAUTH for a wrong password): the full error can include addresses.
      const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "unknown";
      this.logger.error(`SMTP email failed (${code}).`);
      throw new ServiceUnavailableException("We couldn't send the email right now. Please try again in a moment.");
    } finally {
      transport.close();
    }
  }

  private async sendWithResend(message: MailMessage): Promise<void> {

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
