// API › Clinical care › clinical · business logic (service) · used by: Doctor and Patient (health record)
// What it does: Saved phrases (text snippets) for notes.
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { PrismaService } from "../../platform/prisma/prisma.service";

export type PhraseInput = { shortcut?: string; title?: string; body?: string; shared?: boolean };

/** Starter phrases every clinician can use straight away (and copy to edit). */
const STARTERS = [
  {
    shortcut: "normalexam",
    title: "Normal physical exam",
    body: "General: well-appearing, no acute distress.\nHEENT: normocephalic, atraumatic; oropharynx clear.\nCardiovascular: regular rate and rhythm, no murmurs.\nRespiratory: clear to auscultation bilaterally.\nAbdomen: soft, non-tender, non-distended.\nSkin: warm and dry, no rashes.\nNeuro: alert and oriented ×3, no focal deficits.",
  },
  {
    shortcut: "rosneg",
    title: "Review of systems negative",
    body: "Review of systems negative except as noted in the history of present illness.",
  },
  {
    shortcut: "hpi",
    title: "History opener",
    body: "{patient.firstName} is a {patient.age}-year-old {patient.sex} presenting with ***. Onset ***, duration ***. Allergies: {patient.allergies}.",
  },
  {
    shortcut: "fu",
    title: "Follow-up plan",
    body: "Return in *** weeks, or sooner if symptoms worsen. Patient verbalized understanding of the plan.",
  },
  {
    shortcut: "consent",
    title: "Verbal consent",
    body: "Risks, benefits and alternatives were discussed with {patient.name}, who gave verbal consent on {today}.",
  },
];

const SHORTCUT = /^[a-z0-9][a-z0-9-]{1,29}$/;

/**
 * Saved phrases (text snippets) for notes. Personal phrases belong to one clinician;
 * shared phrases are the practice's library. Smart fields like {patient.firstName}
 * are filled in by the editor, and *** marks a blank the clinician must complete.
 */
@Injectable()
export class PhrasesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthenticatedUser) {
    const phrases = await this.prisma.notePhrase.findMany({
      where: { organizationId: user.organizationId, OR: [{ ownerId: user.id }, { ownerId: null }] },
      orderBy: [{ shortcut: "asc" }],
    });
    const taken = new Set(phrases.map((phrase) => phrase.shortcut));
    return {
      phrases: phrases.map((phrase) => ({
        id: phrase.id,
        shortcut: phrase.shortcut,
        title: phrase.title,
        body: phrase.body,
        shared: phrase.ownerId === null,
        updatedAt: phrase.updatedAt,
      })),
      // Starters are hidden once a saved phrase uses the same shortcut.
      starters: STARTERS.filter((starter) => !taken.has(starter.shortcut)),
    };
  }

  private clean(input: PhraseInput, partial: boolean) {
    const shortcut = input.shortcut?.trim().replace(/^;/, "").toLowerCase();
    const title = input.title?.trim();
    const body = input.body?.replace(/\r\n/g, "\n").trim();
    if (!partial || shortcut !== undefined) {
      if (!shortcut || !SHORTCUT.test(shortcut)) throw new BadRequestException("Shortcuts are 2–30 lowercase letters, numbers or hyphens, like normalexam.");
    }
    if (!partial || title !== undefined) {
      if (!title || title.length > 120) throw new BadRequestException("Give the phrase a name (up to 120 characters).");
    }
    if (!partial || body !== undefined) {
      if (!body || body.length > 10_000) throw new BadRequestException("Write the phrase text (up to 10,000 characters).");
    }
    return { shortcut, title, body };
  }

  /** A shortcut must be unique among the phrases this clinician can use. */
  private async assertFree(user: AuthenticatedUser, shortcut: string, exceptId?: string) {
    const clash = await this.prisma.notePhrase.findFirst({
      where: {
        organizationId: user.organizationId,
        shortcut,
        OR: [{ ownerId: user.id }, { ownerId: null }],
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (clash) throw new ConflictException(`;${shortcut} is already used by another phrase.`);
  }

  async create(input: PhraseInput, user: AuthenticatedUser, ipAddress?: string) {
    const { shortcut, title, body } = this.clean(input, false);
    await this.assertFree(user, shortcut!);
    const count = await this.prisma.notePhrase.count({ where: { organizationId: user.organizationId, OR: [{ ownerId: user.id }, { ownerId: null }] } });
    if (count >= 500) throw new BadRequestException("You have reached the limit of 500 phrases.");
    const phrase = await this.prisma.notePhrase.create({
      data: { organizationId: user.organizationId, ownerId: input.shared ? null : user.id, shortcut: shortcut!, title: title!, body: body! },
    });
    await recordAudit(this.prisma, user, "NOTE_PHRASE_CREATED", "NotePhrase", phrase.id, { details: { shared: phrase.ownerId === null }, ipAddress });
    return { id: phrase.id };
  }

  private async own(id: string, user: AuthenticatedUser) {
    const phrase = await this.prisma.notePhrase.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!phrase) throw new NotFoundException("Phrase not found.");
    // Shared phrases are the team's library; personal ones belong to their owner.
    if (phrase.ownerId !== null && phrase.ownerId !== user.id) throw new ForbiddenException("This is another clinician's phrase.");
    return phrase;
  }

  async update(id: string, input: PhraseInput, user: AuthenticatedUser, ipAddress?: string) {
    const phrase = await this.own(id, user);
    const { shortcut, title, body } = this.clean(input, true);
    if (shortcut && shortcut !== phrase.shortcut) await this.assertFree(user, shortcut, phrase.id);
    await this.prisma.notePhrase.update({
      where: { id: phrase.id },
      data: {
        shortcut,
        title,
        body,
        ...(input.shared !== undefined ? { ownerId: input.shared ? null : user.id } : {}),
      },
    });
    await recordAudit(this.prisma, user, "NOTE_PHRASE_UPDATED", "NotePhrase", phrase.id, { ipAddress });
    return { id: phrase.id };
  }

  async remove(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const phrase = await this.own(id, user);
    await this.prisma.notePhrase.delete({ where: { id: phrase.id } });
    await recordAudit(this.prisma, user, "NOTE_PHRASE_DELETED", "NotePhrase", phrase.id, { ipAddress });
    return { removed: true };
  }
}
