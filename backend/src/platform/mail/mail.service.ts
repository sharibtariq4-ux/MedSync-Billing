// API › Platform › mail · business logic (service) · used by: all portals (outgoing email)
// What it does: Email through Resend (RESEND_API_KEY and MAIL_FROM), or through a personal mailbox: the Gmail API over HTTPS (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN), or an SMTP account such as Gmail with Nodemailer (SMTP_USER and SMTP_P
import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { createTransport } from "nodemailer";
import { DEMO_NO_MESSAGES, isDemoWork } from "../common/demo-mode";

export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
};

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GMAIL_SEND_ENDPOINT = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
const UNAVAILABLE = "We couldn't send the email right now. Please try again in a moment.";

/** Provider messages can quote addresses: keep them out of the logs. */
const maskEmails = (text: string) => text.replace(/[^\s"'<>@]+@[^\s"'<>@]+/g, "<email>").slice(0, 300);

/**
 * Email through Resend (RESEND_API_KEY and MAIL_FROM), or through a personal mailbox:
 * the Gmail API over HTTPS (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN), or an
 * SMTP account such as Gmail with Nodemailer (SMTP_USER and SMTP_PASS). Hosts that block SMTP
 * (Railway's Trial and Hobby plans) still allow the Gmail API, because it uses HTTPS.
 *
 * A personal mailbox sends only website questions unless SMTP_USE_FOR=all. It usually has no
 * BAA, and other emails, such as appointment reminders, are about patients.
 * Nothing is ever reported as sent unless the service accepted it.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  /** Short-lived Gmail access token, refreshed from GMAIL_REFRESH_TOKEN. */
  private gmailAccess: { token: string; expiresAt: number } | null = null;

  constructor(private readonly config: ConfigService) {}

  /** Whether the app's own emails (sign-up, resets, reminders, notifications) can be sent. */
  isConfigured(): boolean {
    // The public demo hospital never sends emails (see common/demo-mode.ts).
    if (isDemoWork()) return false;
    return this.hasResend() || (this.hasMailbox() && this.config.get<string>("SMTP_USE_FOR")?.trim().toLowerCase() === "all");
  }

  /** Whether website questions can be emailed. */
  canSendContact(): boolean {
    return this.hasMailbox() || this.hasResend();
  }

  private hasResend() {
    return Boolean(this.config.get<string>("RESEND_API_KEY") && this.config.get<string>("MAIL_FROM"));
  }

  private hasSmtp() {
    return Boolean(this.config.get<string>("SMTP_USER")?.trim() && this.config.get<string>("SMTP_PASS")?.trim());
  }

  private hasGmailApi() {
    return ["GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"].every((key) => Boolean(this.config.get<string>(key)?.trim()));
  }

  /** A personal mailbox: the Gmail API when it's set up (it works where SMTP is blocked), otherwise SMTP. */
  private hasMailbox() {
    return this.hasGmailApi() || this.hasSmtp();
  }

  private sendFromMailbox(message: MailMessage): Promise<void> {
    return this.hasGmailApi() ? this.sendWithGmailApi(message) : this.sendWithSmtp(message);
  }

  /** Throws 503 when email delivery is not configured. */
  assertConfigured(): void {
    if (isDemoWork()) throw new ServiceUnavailableException(DEMO_NO_MESSAGES);
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException(
        "Email delivery is not configured on this server yet, so verification and reset emails can't be sent. Please contact the MedSync administrator.",
      );
    }
  }

  async send(message: MailMessage): Promise<void> {
    this.assertConfigured();
    return this.hasResend() ? this.sendWithResend(message) : this.sendFromMailbox(message);
  }

  /** Website questions: through the personal mailbox when it's set up, otherwise Resend. */
  async sendContact(message: MailMessage): Promise<void> {
    if (!this.canSendContact()) throw new ServiceUnavailableException("Email isn't set up on this server.");
    return this.hasMailbox() ? this.sendFromMailbox(message) : this.sendWithResend(message);
  }

  private async gmailAccessToken(): Promise<string> {
    if (this.gmailAccess && this.gmailAccess.expiresAt > Date.now() + 60_000) return this.gmailAccess.token;
    let response: Response;
    try {
      response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: this.config.get<string>("GMAIL_CLIENT_ID", "").trim(),
          client_secret: this.config.get<string>("GMAIL_CLIENT_SECRET", "").trim(),
          refresh_token: this.config.get<string>("GMAIL_REFRESH_TOKEN", "").trim(),
          grant_type: "refresh_token",
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      this.logger.error(`Google sign-in for email unreachable (${error instanceof Error ? error.name : "unknown"}).`);
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
    const body = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
    if (!response.ok || !body.access_token) {
      // Only Google's short error code, e.g. invalid_grant: the refresh token was revoked or has expired.
      const hint = body.error === "invalid_grant" ? " The Gmail permission was revoked or expired: run the Gmail setup again." : "";
      this.logger.error(`Google sign-in for email failed (${response.status} ${String(body.error ?? "unknown").slice(0, 40)}).${hint}`);
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
    this.gmailAccess = { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
    return body.access_token;
  }

  /** Sends through the Gmail API (HTTPS), as the Google account that gave permission. */
  private async sendWithGmailApi(message: MailMessage): Promise<void> {
    const sender = (this.config.get<string>("GMAIL_SENDER") || this.config.get<string>("SMTP_USER") || "").trim();
    // Nodemailer only builds the message here; nothing is sent by it.
    const built = await createTransport({ streamTransport: true, buffer: true, newline: "windows", disableFileAccess: true, disableUrlAccess: true }).sendMail({
      // Gmail sends from the account that gave permission; without a sender it fills that in itself.
      ...(sender ? { from: { name: "MedSync Billing", address: sender } } : {}),
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      replyTo: message.replyTo,
    });
    const raw = Buffer.from(built.message as Buffer).toString("base64url");
    const post = async () =>
      fetch(GMAIL_SEND_ENDPOINT, {
        method: "POST",
        headers: { Authorization: `Bearer ${await this.gmailAccessToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ raw }),
        signal: AbortSignal.timeout(15_000),
      });
    let response: Response;
    try {
      response = await post();
      if (response.status === 401) {
        // The access token ran out early: get a new one once.
        this.gmailAccess = null;
        response = await post();
      }
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      this.logger.error(`Gmail API unreachable (${error instanceof Error ? error.name : "unknown"}).`);
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: { status?: string; errors?: { reason?: string }[] } } | null;
      const reason = body?.error?.errors?.[0]?.reason ?? body?.error?.status ?? "unknown";
      // The reason code only (for example dailyLimitExceeded or invalidArgument): no addresses or content.
      this.logger.error(`Gmail API rejected an email (${response.status} ${String(reason).slice(0, 40)}).`);
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
    // No addresses, names or codes in the log: only that Gmail took it, for checking a missing email.
    this.logger.log("Email accepted by the Gmail API.");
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
      // ETIMEDOUT on Railway's Trial and Hobby plans: they block SMTP. Use the Gmail API there.
      this.logger.error(`SMTP email failed (${code}).${code === "ETIMEDOUT" ? " If the host blocks SMTP, set up the Gmail API (GMAIL_* settings) instead." : ""}`);
      throw new ServiceUnavailableException(UNAVAILABLE);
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
      this.logger.error(`Email provider unreachable (${error instanceof Error ? error.name : "unknown"}).`);
      throw new ServiceUnavailableException(UNAVAILABLE);
    }

    if (!response.ok) {
      // The provider's message is logged for operators (addresses masked), never returned to the client.
      this.logger.error(`Resend rejected an email (${response.status}): ${maskEmails(await response.text().catch(() => ""))}`);
      throw new ServiceUnavailableException(UNAVAILABLE);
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
