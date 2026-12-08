// API › Access › accounts · business logic (service) · used by: Admin panel, sign-up and all portals
// What it does: A hospital's starter keys: one shared key that lets people with a new ID sign in the first time.
import { randomInt } from "node:crypto";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { hash } from "bcryptjs";
import { AuthenticatedUser } from "../auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { PrismaService } from "../../platform/prisma/prisma.service";

/** No 0/O, 1/I/L or U, so a shared key is easy to read out and type. */
const LETTERS = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
/** At most this many keys work at once in one hospital. */
const MAX_ACTIVE = 5;

/**
 * A hospital's starter keys (see auth/starter-key.ts). Administrators make one, share it with
 * the people they gave IDs to, and turn it off when it isn't needed or may have leaked. Only the
 * hash is stored, so a key is shown once, when it's made.
 */
@Injectable()
export class StarterKeysService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthenticatedUser) {
    const keys = await this.prisma.starterKey.findMany({
      where: { organizationId: user.organizationId },
      select: { id: true, label: true, createdAt: true, lastUsedAt: true, revokedAt: true },
      orderBy: [{ revokedAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
      take: 30,
    });
    const used = await this.prisma.auditEvent.count({ where: { organizationId: user.organizationId, action: "STARTER_KEY_SIGN_IN" } });
    return { keys, firstSignIns: used };
  }

  /** Makes a key (or saves the one the administrator typed) and returns it this once. */
  async create(input: { label?: string; key?: string }, user: AuthenticatedUser, ipAddress?: string) {
    const typed = input.key?.trim();
    if (typed !== undefined && typed !== "" && (typed.length < 10 || !/[A-Za-z]/.test(typed) || !/\d/.test(typed))) {
      throw new BadRequestException("A key you type needs at least 10 characters, with letters and numbers.");
    }
    const active = await this.prisma.starterKey.count({ where: { organizationId: user.organizationId, revokedAt: null } });
    if (active >= MAX_ACTIVE) throw new BadRequestException(`Up to ${MAX_ACTIVE} keys can work at once. Turn one off first.`);
    const key = typed || this.generate();
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.starterKey.create({
        data: { organizationId: user.organizationId, label: input.label?.trim() || "Starter key", keyHash: await hash(key, 12), createdById: user.id },
        select: { id: true, label: true, createdAt: true },
      });
      await recordAudit(tx, user, "STARTER_KEY_CREATED", "StarterKey", row.id, { ipAddress });
      return row;
    });
    return { ...created, key };
  }

  async revoke(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const changed = await this.prisma.starterKey.updateMany({ where: { id, organizationId: user.organizationId, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!changed.count) throw new NotFoundException("That key wasn't found, or it's already off.");
    await recordAudit(this.prisma, user, "STARTER_KEY_REVOKED", "StarterKey", id, { ipAddress });
    return { revoked: true };
  }

  /** Like MSK-7XQ4-9KMB-2RTD: about 78 bits, easy to read aloud. */
  private generate() {
    const part = () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
    return `MSK-${part()}-${part()}-${part()}-${part()}`;
  }
}
