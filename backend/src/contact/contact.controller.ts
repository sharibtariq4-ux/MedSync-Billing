import { Body, Controller, Logger, Post, Req } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import { Request } from "express";
import { emailLayout, escapeHtml, MailService } from "../mail/mail.service";
import { PrismaService } from "../prisma/prisma.service";
import { CreateContactMessageDto } from "./dto/create-contact-message.dto";

/**
 * Public website contact form. Every message is stored first, so none is lost;
 * it is also forwarded to CONTACT_INBOX when email delivery is configured.
 */
@Controller("contact")
export class ContactController {
  private readonly logger = new Logger(ContactController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  @Post()
  @Throttle({ default: { limit: 5, ttl: 10 * 60_000 } })
  async create(@Body() dto: CreateContactMessageDto, @Req() request: Request) {
    const message = await this.prisma.contactMessage.create({
      data: {
        name: dto.name.trim(),
        email: dto.email.trim().toLowerCase(),
        subject: dto.subject.trim(),
        message: dto.message.trim(),
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"]?.slice(0, 300),
      },
    });

    const inbox = this.config.get<string>("CONTACT_INBOX");
    if (inbox && this.mail.isConfigured()) {
      try {
        await this.mail.send({
          to: inbox,
          replyTo: message.email,
          subject: `Website enquiry: ${message.subject}`,
          text: `From: ${message.name} <${message.email}>\n\n${message.message}`,
          html: emailLayout(
            message.subject,
            `<p style="margin:0 0 16px;color:#718096">From ${escapeHtml(message.name)} &lt;${escapeHtml(message.email)}&gt;</p>
<p style="margin:0;line-height:1.6;white-space:pre-wrap">${escapeHtml(message.message)}</p>`,
          ),
        });
        await this.prisma.contactMessage.update({ where: { id: message.id }, data: { emailedAt: new Date() } });
      } catch (error) {
        // Already stored; forwarding can be retried from the database.
        this.logger.warn(`Contact message ${message.id} was stored but not forwarded: ${String(error)}`);
      }
    }
    return { received: true };
  }
}
