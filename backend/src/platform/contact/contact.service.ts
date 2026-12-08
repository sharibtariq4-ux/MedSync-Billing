// API › Platform › contact · business logic (service) · used by: public website (contact form)
// What it does: Questions from the public website.
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Cron } from "@nestjs/schedule";
import type { ContactMessage } from "@prisma/client";
import { emailLayout, escapeHtml, MailService } from "../mail/mail.service";
import { PrismaService } from "../prisma/prisma.service";
import type { CreateContactMessageDto } from "./dto/create-contact-message.dto";

const RETRY_DAYS = 7;

/**
 * Questions from the public website. Each one is saved first, so none is lost, then
 * emailed to CONTACT_INBOX straight away. Any that couldn't be emailed are tried again
 * every ten minutes for a week.
 */
@Injectable()
export class ContactService {
  private readonly logger = new Logger(ContactService.name);
  private readonly sending = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  async receive(dto: CreateContactMessageDto, ipAddress?: string, userAgent?: string) {
    // People can't see this field, so only spam bots fill it in. They get the usual answer.
    if (dto.website?.trim()) return;
    const message = await this.prisma.contactMessage.create({
      data: {
        name: dto.name.trim(),
        email: dto.email.trim().toLowerCase(),
        subject: dto.subject.trim(),
        message: dto.message.trim(),
        ipAddress,
        userAgent: userAgent?.slice(0, 300),
      },
    });
    // The visitor doesn't wait for the mail server.
    void this.forward(message);
  }

  @Cron("30 */10 * * * *", { name: "contact-messages" })
  async retry() {
    if (process.env.AUTOMATIONS_SCHEDULER === "off" || !this.ready()) return;
    try {
      const waiting = await this.prisma.contactMessage.findMany({
        where: { emailedAt: null, createdAt: { gt: new Date(Date.now() - RETRY_DAYS * 86_400_000) } },
        orderBy: { createdAt: "asc" },
        take: 50,
      });
      for (const message of waiting) {
        // If one fails, the mail server is probably down; try the rest next time.
        if (!(await this.forward(message))) break;
      }
    } catch (error) {
      this.logger.warn(`Website questions couldn't be retried: ${String(error)}`);
    }
  }

  private ready() {
    return Boolean(this.config.get<string>("CONTACT_INBOX")?.trim()) && this.mail.canSendContact();
  }

  /** Emails one message. Returns false when it should be tried again. Never throws. */
  async forward(message: ContactMessage): Promise<boolean> {
    const inbox = this.config.get<string>("CONTACT_INBOX")?.trim();
    if (!inbox || !this.mail.canSendContact()) return false;
    // Already being sent (the first try and a retry can overlap).
    if (this.sending.has(message.id)) return true;
    this.sending.add(message.id);
    try {
      await this.mail.sendContact({
        to: inbox,
        replyTo: message.email,
        subject: `Website question: ${message.subject}`.replace(/[\r\n]+/g, " "),
        text: `From: ${message.name} <${message.email}>\n\n${message.message}\n\nReply to this email to answer them.`,
        html: emailLayout(
          message.subject,
          `<p style="margin:0 0 16px;color:#718096">From ${escapeHtml(message.name)} &lt;${escapeHtml(message.email)}&gt;</p>
<p style="margin:0 0 16px;line-height:1.6;white-space:pre-wrap">${escapeHtml(message.message)}</p>
<p style="margin:0;color:#718096">Reply to this email to answer them.</p>`,
        ),
      });
      await this.prisma.contactMessage.update({ where: { id: message.id }, data: { emailedAt: new Date() } });
      return true;
    } catch (error) {
      this.logger.warn(`Website question ${message.id} is saved but couldn't be emailed yet: ${String(error)}`);
      return false;
    } finally {
      this.sending.delete(message.id);
    }
  }
}
