// API › Access › auth · business logic (service) · used by: all portals (sign-in)
// What it does: One-time email codes and password reset links.
import { BadRequestException, GoneException, HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { emailLayout, escapeHtml, MailService } from "../../platform/mail/mail.service";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { createOpaqueToken, hashToken } from "./tokens";

export const CODE_TTL_MINUTES = 10;
export const MAX_CODE_ATTEMPTS = 5;
export const RESEND_COOLDOWN_SECONDS = 60;
const RESET_TTL_MINUTES = 30;

type Recipient = { id: string; organizationId: string; email: string; firstName: string | null };

/**
 * One-time email codes and password reset links. Codes are stored only as an
 * HMAC keyed with a server secret, reset tokens only as SHA-256 hashes, and
 * both are deleted once used or replaced.
 */
@Injectable()
export class VerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
  ) {}

  /**
   * Replaces any previous code and emails a new one. Within the resend cooldown
   * nothing is sent (the earlier code is still valid) and false is returned.
   */
  async sendCode(user: Recipient): Promise<boolean> {
    this.mail.assertConfigured();

    const latest = await this.prisma.emailVerificationCode.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    if (latest && Date.now() - latest.createdAt.getTime() < RESEND_COOLDOWN_SECONDS * 1000) return false;

    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    await this.prisma.$transaction([
      this.prisma.emailVerificationCode.deleteMany({ where: { userId: user.id } }),
      this.prisma.emailVerificationCode.create({
        data: {
          organizationId: user.organizationId,
          userId: user.id,
          codeHash: this.hashCode(user.id, code),
          expiresAt: new Date(Date.now() + CODE_TTL_MINUTES * 60_000),
        },
      }),
    ]);

    const greeting = user.firstName ? `Hello ${user.firstName},` : "Hello,";
    try {
      await this.mail.send({
        to: user.email,
        subject: `${code} is your MedSync Billing verification code`,
        text: `${greeting}\n\nYour MedSync Billing verification code is ${code}. It expires in ${CODE_TTL_MINUTES} minutes.\n\nIf you didn't create an account, you can ignore this email.`,
        html: emailLayout(
          "Verify your email address",
          `<p style="margin:0 0 16px;line-height:1.6">${escapeHtml(greeting)}</p>
<p style="margin:0 0 16px;line-height:1.6">Enter this code to verify your email address:</p>
<p style="margin:0 0 16px;font-size:32px;font-weight:bold;letter-spacing:8px;color:#14283f">${code}</p>
<p style="margin:0;line-height:1.6;color:#718096">It expires in ${CODE_TTL_MINUTES} minutes. If you didn't create an account, you can ignore this email.</p>`,
        ),
      });
    } catch (error) {
      // An unsent code must not block an immediate retry.
      await this.prisma.emailVerificationCode.deleteMany({ where: { userId: user.id } });
      throw error;
    }
    return true;
  }

  /** Throws a coded error for missing, expired, exhausted or wrong codes; consumes the code on success. */
  async consumeCode(userId: string, code: string): Promise<void> {
    const record = await this.prisma.emailVerificationCode.findFirst({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });
    if (!record) {
      throw new BadRequestException({ code: "CODE_MISSING", message: "There's no active code for this email. Request a new one." });
    }
    if (record.expiresAt <= new Date()) {
      throw new GoneException({ code: "CODE_EXPIRED", message: "This code has expired. Request a new one." });
    }
    if (record.attempts >= MAX_CODE_ATTEMPTS) {
      throw new HttpException(
        { code: "CODE_LOCKED", message: "Too many incorrect attempts. Request a new code to try again." },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const expected = Buffer.from(record.codeHash, "hex");
    const supplied = Buffer.from(this.hashCode(userId, code), "hex");
    if (!timingSafeEqual(expected, supplied)) {
      // Conditional increment so concurrent guesses can't exceed the limit.
      await this.prisma.emailVerificationCode.updateMany({
        where: { id: record.id, attempts: { lt: MAX_CODE_ATTEMPTS } },
        data: { attempts: { increment: 1 } },
      });
      const remaining = Math.max(0, MAX_CODE_ATTEMPTS - record.attempts - 1);
      throw new BadRequestException({
        code: remaining ? "CODE_INVALID" : "CODE_LOCKED",
        message: remaining
          ? `That code isn't correct. ${remaining} ${remaining === 1 ? "attempt" : "attempts"} left.`
          : "Too many incorrect attempts. Request a new code to try again.",
        attemptsRemaining: remaining,
      });
    }

    // Only the request that deletes the code succeeds, so a code can't be used twice.
    const consumed = await this.prisma.emailVerificationCode.deleteMany({ where: { id: record.id } });
    if (consumed.count !== 1) {
      throw new BadRequestException({ code: "CODE_MISSING", message: "This code has already been used. Request a new one." });
    }
    await this.prisma.emailVerificationCode.deleteMany({ where: { userId } });
  }

  /** Emails a single-use reset link. Within the cooldown nothing new is sent. */
  async sendPasswordReset(user: Recipient): Promise<void> {
    this.mail.assertConfigured();

    const recent = await this.prisma.passwordResetToken.findFirst({
      where: { userId: user.id, usedAt: null, createdAt: { gt: new Date(Date.now() - RESEND_COOLDOWN_SECONDS * 1000) } },
      select: { id: true },
    });
    if (recent) return;

    const { link } = await this.issueResetLink(user);
    const greeting = user.firstName ? `Hello ${user.firstName},` : "Hello,";
    try {
      await this.mail.send({
        to: user.email,
        subject: "Reset your MedSync Billing password",
        text: `${greeting}\n\nReset your MedSync Billing password using this link (valid for ${RESET_TTL_MINUTES} minutes, single use):\n${link}\n\nIf you didn't ask for this, ignore this email; your password won't change.`,
        html: emailLayout(
          "Reset your password",
          `<p style="margin:0 0 16px;line-height:1.6">${escapeHtml(greeting)}</p>
<p style="margin:0 0 20px;line-height:1.6">We received a request to reset your password. This link works once and expires in ${RESET_TTL_MINUTES} minutes.</p>
<p style="margin:0 0 20px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#438bff;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:10px">Choose a new password</a></p>
<p style="margin:0;line-height:1.6;color:#718096">If you didn't ask for this, you can ignore this email. Your password won't change.</p>`,
        ),
      });
    } catch (error) {
      await this.prisma.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } });
      throw error;
    }
  }

  /**
   * A new single-use reset link (30 minutes). Earlier unused links stop working. Used for the
   * emailed link, and by administrators and receptionists who send or copy one for someone.
   */
  async issueResetLink(user: { id: string; organizationId: string }): Promise<{ link: string; expiresAt: Date }> {
    const token = createOpaqueToken();
    const expiresAt = new Date(Date.now() + RESET_TTL_MINUTES * 60_000);
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } }),
      this.prisma.passwordResetToken.create({
        data: { organizationId: user.organizationId, userId: user.id, tokenHash: hashToken(token), expiresAt },
      }),
    ]);
    const origin = this.config.get<string>("FRONTEND_ORIGIN", "http://localhost:3000").replace(/\/$/, "");
    return { link: `${origin}/reset-password?token=${encodeURIComponent(token)}`, expiresAt };
  }

  private hashCode(userId: string, code: string): string {
    return createHmac("sha256", `email-verification:${this.config.getOrThrow<string>("JWT_ACCESS_SECRET")}`)
      .update(`${userId}:${code}`)
      .digest("hex");
  }
}
