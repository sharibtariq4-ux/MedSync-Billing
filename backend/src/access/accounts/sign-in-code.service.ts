// API › Access › accounts · business logic (service) · used by: Admin panel, sign-up and all portals
// What it does: 6-digit codes by email or text: to sign in without a password, or to choose a new one.
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { User, UserRole } from "@prisma/client";
import { hash } from "bcryptjs";
import { AuthService, ClientContext, HOSPITAL_NOT_FOUND } from "../auth/auth.service";
import { ProfilesService } from "../auth/profiles.service";
import { emailLayout, MailService } from "../../platform/mail/mail.service";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { SmsService } from "../../platform/sms/sms.service";
import { CodeLoginDto, CodeResetDto, RequestCodeDto } from "./dto/accounts.dto";

const MINUTES = 10;
const COOLDOWN_MS = 60_000;
const MAX_ATTEMPTS = 5;

/** 6-digit codes by email or text: to sign in without a password, or to choose a new one. */
@Injectable()
export class SignInCodeService {
  private readonly logger = new Logger(SignInCodeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly auth: AuthService,
    private readonly profiles: ProfilesService,
    private readonly mail: MailService,
    private readonly sms: SmsService,
  ) {}

  /** Gives the same answer whether or not the account exists. */
  async request(dto: RequestCodeDto) {
    if (dto.channel === "EMAIL") this.mail.assertConfigured();
    const user = await this.find(dto);
    // Done without waiting, so the response time doesn't reveal whether an account exists.
    if (user) void this.send(user, dto).catch((error: unknown) => this.logger.warn(`Sign-in code not sent: ${String(error)}`));
    return { sent: true, minutes: MINUTES };
  }

  async login(dto: CodeLoginDto, client: ClientContext) {
    const user = await this.check(dto, "LOGIN", dto.code);
    if (dto.portal && dto.portal !== user.role) {
      throw new ForbiddenException({ code: "WRONG_PORTAL", message: "This account uses a different portal.", role: user.role });
    }
    const typed = dto.hospital?.trim() ?? "";
    const hospital = typed ? await this.auth.findHospital(typed) : null;
    if (typed && !hospital) throw new NotFoundException({ code: "HOSPITAL_NOT_FOUND", message: HOSPITAL_NOT_FOUND });
    return this.auth.finishSignIn(user, client, await this.auth.hospitalToOpen(user, hospital, dto));
  }

  async reset(dto: CodeResetDto, client: ClientContext) {
    const passwordHash = await hash(dto.password, 12);
    const user = await this.check(dto, "RESET", dto.code);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, passwordChangedAt: now, failedLoginCount: 0, lockedUntil: null },
      });
      await this.profiles.endSessions(await this.profiles.ids(user.id, tx), "PASSWORD_RESET", tx);
      await tx.auditEvent.create({
        data: {
          organizationId: user.organizationId,
          actorUserId: user.id,
          action: "PASSWORD_RESET_COMPLETED",
          entityType: "User",
          entityId: user.id,
          details: { method: "CODE" },
          ipAddress: client.ipAddress,
        },
      });
    });
    return { success: true, role: user.role };
  }

  private async find(input: { identifier: string; email?: string }, needAdminEmail = true): Promise<User | null> {
    const user = await this.profiles.findMain(input.identifier);
    if (!user || !(await this.auth.hasOpenProfile(user.id))) return null;
    const email = input.email?.trim().toLowerCase();
    if (email && email !== user.loginEmail) return null;
    if (needAdminEmail && user.role === UserRole.ADMIN && (!email || input.identifier.includes("@"))) return null;
    return user;
  }

  private async send(user: User, dto: RequestCodeDto) {
    if (user.lockedUntil && user.lockedUntil > new Date()) return;
    // Only the verified email can receive a sign-in code.
    if (dto.channel === "EMAIL" && !user.emailVerifiedAt) return;
    if (dto.channel === "SMS" && (!user.phone || !(await this.sms.isConfigured(user.organizationId)))) {
      throw new ServiceUnavailableException("No phone number, or text messages aren't set up.");
    }
    const latest = await this.prisma.signInCode.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
    if (latest && Date.now() - latest.createdAt.getTime() < COOLDOWN_MS) return;

    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    const [, created] = await this.prisma.$transaction([
      this.prisma.signInCode.deleteMany({ where: { userId: user.id, purpose: dto.purpose } }),
      this.prisma.signInCode.create({
        data: {
          userId: user.id,
          purpose: dto.purpose,
          codeHash: this.hashCode(user.id, dto.purpose, code),
          expiresAt: new Date(Date.now() + MINUTES * 60_000),
        },
      }),
    ]);
    const text = `${code} is your MedSync ${dto.purpose === "LOGIN" ? "sign-in" : "password reset"} code. It expires in ${MINUTES} minutes. Never share it.`;
    try {
      if (dto.channel === "SMS") await this.sms.send(user.organizationId, user.phone!, text);
      else await this.mail.send({ to: user.email, subject: "Your MedSync code", text, html: emailLayout("Your MedSync code", `<p style="margin:0;line-height:1.6">${text}</p>`) });
    } catch (error) {
      // An unsent code must not block an immediate retry.
      await this.prisma.signInCode.deleteMany({ where: { id: created.id } });
      throw error;
    }
  }

  /** Uses up a correct code. Wrong codes count toward the same sign-in pause as wrong passwords. */
  private async check(input: { identifier: string; email?: string }, purpose: "LOGIN" | "RESET", code: string): Promise<User> {
    const invalid = () => new BadRequestException("That code is incorrect or has expired. Request a new one.");
    const user = await this.find(input, purpose === "LOGIN");
    if (!user || (user.lockedUntil && user.lockedUntil > new Date())) throw invalid();
    const row = await this.prisma.signInCode.findFirst({
      where: { userId: user.id, purpose, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
    if (!row) throw invalid();
    // Each attempt is counted before the code is compared, so simultaneous guesses can't beat the limit.
    const counted = await this.prisma.signInCode.updateMany({
      where: { id: row.id, attempts: { lt: MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    const matches = timingSafeEqual(Buffer.from(row.codeHash, "hex"), Buffer.from(this.hashCode(user.id, purpose, code), "hex"));
    if (counted.count !== 1 || !matches) {
      await this.auth.countFailure(user);
      throw invalid();
    }
    const used = await this.prisma.signInCode.deleteMany({ where: { id: row.id } });
    if (used.count !== 1) throw invalid();
    return user;
  }

  private hashCode(userId: string, purpose: string, code: string) {
    return createHmac("sha256", `sign-in-code:${this.config.getOrThrow<string>("JWT_ACCESS_SECRET")}`)
      .update(`${userId}:${purpose}:${code}`)
      .digest("hex");
  }
}
