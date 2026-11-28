import { ForbiddenException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { AiMessageRole, Prisma, UserRole } from "@prisma/client";
import Anthropic from "@anthropic-ai/sdk";
import { AuthenticatedUser } from "../auth/auth.types";
import { recordAudit } from "../common/audit";
import { zonedParts } from "../common/zoned-time";
import { PrismaService } from "../prisma/prisma.service";
import { AI_UNAVAILABLE_MESSAGES, AiSettings, AiUnavailableReason, aiEnvironment, parseAiSettings } from "./ai-settings";
import { AiToolsService } from "./ai-tools.service";
import { EMERGENCY_GUIDANCE, looksLikeEmergency } from "./emergency";
import { contextPrompt, stablePrompt } from "./prompts";

/** Events streamed to the browser while MedBot answers. */
export type ChatEvent =
  | { type: "conversation"; id: string; title: string }
  | { type: "emergency"; guidance: string }
  | { type: "tool"; name: string; label: string }
  | { type: "text"; delta: string }
  | { type: "notice"; message: string }
  | { type: "error"; message: string }
  | { type: "done"; messageId: string };

type Prepared = {
  conversationId: string;
  title: string;
  isNew: boolean;
  message: string;
  history: Anthropic.Beta.BetaMessageParam[];
  system: Anthropic.Beta.BetaTextBlockParam[];
  sandbox: boolean;
};

const MAX_MESSAGE_CHARS = 4000;
/** Per user, per rolling hour. */
const HOURLY_MESSAGE_LIMIT = 40;
/** Conversations are replayed whole (never trimmed), so they have a length limit instead. */
const MAX_TURNS_PER_CONVERSATION = 50;
/** Model round trips per reply (each tool lookup is one). */
const MAX_ROUNDS = 6;
const MAX_OUTPUT_TOKENS = 8000;

const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "practice administrator",
  DOCTOR: "clinician",
  RECEPTIONIST: "front desk",
  BILLING_SPECIALIST: "billing specialist",
  PATIENT: "patient",
};

/** Models that accept the server-side refusal fallback (`fallbacks: "default"`). */
function supportsFallback(model: string): boolean {
  return /^claude-(opus-5|fable-5|sonnet-5-5)/.test(model);
}

function textOf(content: Anthropic.Beta.BetaContentBlock[]): string {
  return content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private client: Anthropic | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tools: AiToolsService,
  ) {}

  /* ---------- Availability and settings ---------- */

  private async organization(user: AuthenticatedUser) {
    const organization = await this.prisma.organization.findUnique({
      where: { id: user.organizationId },
      select: { name: true, timezone: true, isSandbox: true, aiSettings: true },
    });
    if (!organization) throw new NotFoundException("Organization not found.");
    return { ...organization, settings: parseAiSettings(organization.aiSettings) };
  }

  private unavailableReason(user: AuthenticatedUser, organization: { isSandbox: boolean; settings: AiSettings }): AiUnavailableReason | null {
    const environment = aiEnvironment();
    if (!environment.apiKey) return "NOT_CONFIGURED";
    // Real patient data may only reach the AI provider under a business associate agreement.
    if (!organization.isSandbox && !environment.baaInPlace) return "NOT_SANDBOX";
    if (!organization.settings.enabled) return "DISABLED";
    if (!organization.settings.roles.includes(user.role)) return "ROLE_DISABLED";
    return null;
  }

  async status(user: AuthenticatedUser) {
    const organization = await this.organization(user);
    const reason = this.unavailableReason(user, organization);
    const environment = aiEnvironment();
    return {
      available: reason === null,
      reason,
      message: reason ? AI_UNAVAILABLE_MESSAGES[reason] : null,
      model: environment.model,
      dataMode: organization.isSandbox ? "SANDBOX" : environment.baaInPlace ? "BAA" : "BLOCKED",
      tools: this.tools.forUser(user).map((tool) => tool.label),
    };
  }

  async settings(user: AuthenticatedUser) {
    const organization = await this.organization(user);
    const environment = aiEnvironment();
    return {
      ...organization.settings,
      configured: Boolean(environment.apiKey),
      model: environment.model,
      sandbox: organization.isSandbox,
      baaInPlace: environment.baaInPlace,
    };
  }

  async updateSettings(update: Partial<AiSettings>, user: AuthenticatedUser, ipAddress?: string) {
    const current = (await this.organization(user)).settings;
    const next: AiSettings = {
      enabled: update.enabled ?? current.enabled,
      roles: update.roles ? Object.values(UserRole).filter((role) => update.roles!.includes(role)) : current.roles,
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({ where: { id: user.organizationId }, data: { aiSettings: next } });
      await recordAudit(tx, user, "AI_SETTINGS_UPDATED", "Organization", user.organizationId, {
        details: { enabled: next.enabled, roles: next.roles },
        ipAddress,
      });
    });
    return this.settings(user);
  }

  /* ---------- Conversation history (owner only) ---------- */

  async conversations(user: AuthenticatedUser) {
    return this.prisma.aiConversation.findMany({
      where: { organizationId: user.organizationId, userId: user.id },
      select: { id: true, title: true, lastMessageAt: true, createdAt: true },
      orderBy: { lastMessageAt: "desc" },
      take: 100,
    });
  }

  async conversation(id: string, user: AuthenticatedUser) {
    const conversation = await this.prisma.aiConversation.findFirst({
      where: { id, organizationId: user.organizationId, userId: user.id },
      select: {
        id: true,
        title: true,
        lastMessageAt: true,
        createdAt: true,
        messages: {
          orderBy: { createdAt: "asc" },
          select: { id: true, role: true, text: true, toolNames: true, emergency: true, createdAt: true },
        },
      },
    });
    if (!conversation) throw new NotFoundException("Conversation not found.");
    return {
      ...conversation,
      messages: conversation.messages.map((message) => ({
        ...message,
        tools: message.toolNames.map((name) => this.tools.label(name)),
      })),
    };
  }

  async deleteConversation(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const deleted = await this.prisma.$transaction(async (tx) => {
      const result = await tx.aiConversation.deleteMany({ where: { id, organizationId: user.organizationId, userId: user.id } });
      if (result.count) await recordAudit(tx, user, "AI_CONVERSATION_DELETED", "AiConversation", id, { ipAddress });
      return result.count;
    });
    if (!deleted) throw new NotFoundException("Conversation not found.");
  }

  async deleteAllConversations(user: AuthenticatedUser, ipAddress?: string) {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.aiConversation.deleteMany({ where: { organizationId: user.organizationId, userId: user.id } });
      await recordAudit(tx, user, "AI_CONVERSATIONS_CLEARED", "AiConversation", null, { details: { count: result.count }, ipAddress });
      return { deleted: result.count };
    });
  }

  /* ---------- Chat ---------- */

  /**
   * Checks everything that can fail before the reply starts streaming, so those
   * failures return ordinary JSON errors.
   */
  async prepare(input: { conversationId?: string; message: string }, user: AuthenticatedUser): Promise<Prepared> {
    const organization = await this.organization(user);
    const reason = this.unavailableReason(user, organization);
    if (reason) throw new ForbiddenException({ message: AI_UNAVAILABLE_MESSAGES[reason], code: `AI_${reason}` });

    const message = input.message.trim();
    if (!message) throw new HttpException("Type a message first.", HttpStatus.BAD_REQUEST);
    if (message.length > MAX_MESSAGE_CHARS) throw new HttpException(`Messages can be up to ${MAX_MESSAGE_CHARS} characters.`, HttpStatus.BAD_REQUEST);

    const recent = await this.prisma.aiMessage.count({
      where: {
        organizationId: user.organizationId,
        role: AiMessageRole.USER,
        createdAt: { gte: new Date(Date.now() - 3_600_000) },
        conversation: { userId: user.id },
      },
    });
    if (recent >= HOURLY_MESSAGE_LIMIT) {
      throw new HttpException(`You've reached MedBot's limit of ${HOURLY_MESSAGE_LIMIT} messages an hour. Try again later.`, HttpStatus.TOO_MANY_REQUESTS);
    }

    let conversationId: string;
    let title: string;
    let history: Anthropic.Beta.BetaMessageParam[] = [];
    const isNew = !input.conversationId;
    if (input.conversationId) {
      const conversation = await this.prisma.aiConversation.findFirst({
        where: { id: input.conversationId, organizationId: user.organizationId, userId: user.id },
        select: { id: true, title: true, messages: { orderBy: { createdAt: "asc" }, select: { role: true, content: true } } },
      });
      if (!conversation) throw new NotFoundException("Conversation not found.");
      const turns = conversation.messages.filter((stored) => stored.role === AiMessageRole.USER).length;
      if (turns >= MAX_TURNS_PER_CONVERSATION) {
        throw new HttpException("This conversation is at its length limit. Start a new conversation to keep going.", HttpStatus.CONFLICT);
      }
      conversationId = conversation.id;
      title = conversation.title;
      // Replayed exactly as stored: earlier turns are never edited or trimmed.
      history = conversation.messages.flatMap((stored) => stored.content as unknown as Anthropic.Beta.BetaMessageParam[]);
    } else {
      title = message.replace(/\s+/g, " ").slice(0, 80);
      const created = await this.prisma.aiConversation.create({
        data: { organizationId: user.organizationId, userId: user.id, title },
        select: { id: true },
      });
      conversationId = created.id;
    }

    const person = await this.prisma.user.findUnique({ where: { id: user.id }, select: { firstName: true, lastName: true } });
    const name = [person?.firstName, person?.lastName].filter(Boolean).join(" ") || "MedSync user";
    const system: Anthropic.Beta.BetaTextBlockParam[] = [
      { type: "text", text: stablePrompt(user.role), cache_control: { type: "ephemeral" } },
      {
        type: "text",
        text: contextPrompt({
          name,
          role: ROLE_LABELS[user.role],
          practice: organization.name,
          today: zonedParts(new Date(), organization.timezone).date,
          timeZone: organization.timezone,
          sandbox: organization.isSandbox,
        }),
      },
    ];
    return { conversationId, title, isNew, message, history, system, sandbox: organization.isSandbox };
  }

  /** Streams one reply. Never throws: failures become an "error" event and a saved note. */
  async respond(prepared: Prepared, user: AuthenticatedUser, emit: (event: ChatEvent) => void, signal: AbortSignal, ipAddress?: string) {
    const environment = aiEnvironment();
    const emergency = user.role === UserRole.PATIENT && looksLikeEmergency(prepared.message);
    emit({ type: "conversation", id: prepared.conversationId, title: prepared.title });
    if (emergency) emit({ type: "emergency", guidance: EMERGENCY_GUIDANCE });

    const userTurn: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prepared.message }];
    await this.prisma.aiMessage.create({
      data: {
        organizationId: user.organizationId,
        conversationId: prepared.conversationId,
        role: AiMessageRole.USER,
        text: prepared.message,
        content: userTurn as unknown as Prisma.InputJsonValue,
        toolNames: [],
        emergency,
      },
    });

    // Messages produced during this reply; stored only in complete, valid pairs.
    const turn: Anthropic.Beta.BetaMessageParam[] = [];
    const toolNames: string[] = [];
    const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    let stopReason: string | null = null;
    let failure: string | null = null;
    let notice: string | null = null;

    try {
      this.client ??= new Anthropic({ apiKey: environment.apiKey ?? undefined, maxRetries: 2, timeout: 120_000 });
      const definitions = this.tools.definitions(user);
      for (let round = 0; round < MAX_ROUNDS; round += 1) {
        const stream = this.client.beta.messages.stream(
          {
            model: environment.model,
            max_tokens: MAX_OUTPUT_TOKENS,
            system: prepared.system,
            ...(definitions.length ? { tools: definitions } : {}),
            messages: [...prepared.history, ...userTurn, ...turn],
            cache_control: { type: "ephemeral" },
            output_config: { effort: "medium" },
            ...(supportsFallback(environment.model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
          },
          { signal },
        );
        stream.on("text", (delta) => emit({ type: "text", delta }));
        const message = await stream.finalMessage();
        usage.input += message.usage.input_tokens;
        usage.output += message.usage.output_tokens;
        usage.cacheRead += message.usage.cache_read_input_tokens ?? 0;
        usage.cacheWrite += message.usage.cache_creation_input_tokens ?? 0;
        stopReason = message.stop_reason;

        if (message.stop_reason === "refusal") {
          // Partial output from a declined reply is discarded, not stored.
          notice = "MedBot can't help with that request. Try asking another way.";
          break;
        }
        const toolUses = message.content.filter((block): block is Anthropic.Beta.BetaToolUseBlock => block.type === "tool_use");
        if (toolUses.length === 0) {
          turn.push({ role: "assistant", content: message.content });
          if (message.stop_reason === "max_tokens") notice = "MedBot's reply was cut short. Ask it to continue.";
          break;
        }
        if (message.stop_reason === "max_tokens") {
          // A tool call cut off mid-input must not run.
          notice = "MedBot's reply was cut short. Try a narrower question.";
          break;
        }

        const results = await Promise.all(
          toolUses.map(async (block) => {
            emit({ type: "tool", name: block.name, label: this.tools.label(block.name) });
            toolNames.push(block.name);
            const result = await this.tools.run(block.name, block.input, user);
            return { type: "tool_result" as const, tool_use_id: block.id, content: result.content, is_error: result.isError };
          }),
        );
        // All results go back together in one user message.
        turn.push({ role: "assistant", content: message.content }, { role: "user", content: results });
        if (round === MAX_ROUNDS - 1) notice = "MedBot stopped after several lookups. Ask a narrower question to continue.";
      }
    } catch (error) {
      failure = this.describeFailure(error);
      if (!(error instanceof Anthropic.APIUserAbortError)) this.logger.warn(`MedBot reply failed: ${error instanceof Error ? error.name : "unknown"}`);
    }

    const text = turn
      .filter((entry) => entry.role === "assistant")
      .map((entry) => textOf(entry.content as Anthropic.Beta.BetaContentBlock[]))
      .filter(Boolean)
      .join("\n\n");
    const shown = [text, notice ?? failure].filter(Boolean).join("\n\n") || "MedBot couldn't finish this reply.";

    const saved = await this.prisma.$transaction(async (tx) => {
      const record = await tx.aiMessage.create({
        data: {
          organizationId: user.organizationId,
          conversationId: prepared.conversationId,
          role: AiMessageRole.ASSISTANT,
          text: shown,
          content: turn as unknown as Prisma.InputJsonValue,
          toolNames: [...new Set(toolNames)],
          inputTokens: usage.input + usage.cacheRead + usage.cacheWrite,
          outputTokens: usage.output,
        },
        select: { id: true },
      });
      await tx.aiConversation.update({ where: { id: prepared.conversationId }, data: { lastMessageAt: new Date() } });
      // Identifiers and counts only: message text is never written to the audit log.
      await recordAudit(tx, user, "AI_MESSAGE", "AiConversation", prepared.conversationId, {
        details: {
          model: environment.model,
          tools: [...new Set(toolNames)],
          stopReason,
          failed: Boolean(failure),
          emergency,
          sandbox: prepared.sandbox,
          inputTokens: usage.input,
          cacheReadTokens: usage.cacheRead,
          cacheWriteTokens: usage.cacheWrite,
          outputTokens: usage.output,
        },
        ipAddress,
      });
      return record;
    });

    if (failure) emit({ type: "error", message: failure });
    else if (notice) emit({ type: "notice", message: notice });
    emit({ type: "done", messageId: saved.id });
  }

  /* ---------- AI scribe ---------- */

  /**
   * Turns a clinician's dictated or typed visit summary into a draft SOAP note.
   * The draft is returned for the clinician to review and edit; nothing is saved here.
   * The transcript itself is never stored or written to the audit log.
   */
  async scribe(input: { transcript: string; encounterId: string }, user: AuthenticatedUser, ipAddress?: string) {
    const organization = await this.organization(user);
    const reason = this.unavailableReason(user, organization);
    if (reason) throw new ForbiddenException(AI_UNAVAILABLE_MESSAGES[reason]);
    const encounter = await this.prisma.encounter.findFirst({
      where: { id: input.encounterId, organizationId: user.organizationId },
      select: { id: true, status: true, provider: { select: { userId: true } }, patient: { select: { sex: true, dateOfBirth: true } } },
    });
    if (!encounter) throw new NotFoundException("Encounter not found.");
    if (encounter.status !== "OPEN") throw new ForbiddenException("Only draft notes can be written with the scribe.");
    if (encounter.provider.userId !== user.id) throw new ForbiddenException("Only the clinician writing this note can use the scribe on it.");

    const environment = aiEnvironment();
    this.client ??= new Anthropic({ apiKey: environment.apiKey ?? undefined, maxRetries: 2, timeout: 120_000 });
    const age = encounter.patient.dateOfBirth ? Math.floor((Date.now() - encounter.patient.dateOfBirth.getTime()) / (365.25 * 86_400_000)) : null;

    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await this.client.beta.messages.create({
        model: environment.model,
        max_tokens: 16000,
        system: [
          "You are a medical scribe drafting a visit note for a clinician to review and sign.",
          "Write only what the dictation states. Never add findings, vital signs, diagnoses, doses or plans that were not said; if a section has nothing, return an empty string for it.",
          "Use concise clinical style and standard abbreviations. Keep numbers exactly as dictated.",
          "chiefComplaint: one short line. clinicalNote: subjective history then examination findings, as short labelled paragraphs or bullet lines. assessment: numbered problems with status if stated. plan: bullet lines per problem (tests, medications, education, follow-up).",
          "Also list anything ambiguous or that the clinician should double-check (misheard drug names, unclear numbers) in reviewNotes.",
        ].join("\n"),
        messages: [
          {
            role: "user",
            content: `Patient: ${age !== null ? `${age}-year-old` : "age not recorded"}${encounter.patient.sex ? `, ${encounter.patient.sex.toLowerCase()}` : ""}.\n\nDictation:\n<dictation>\n${input.transcript}\n</dictation>`,
          },
        ],
        output_config: {
          effort: "low",
          format: {
            type: "json_schema",
            schema: {
              type: "object",
              properties: {
                chiefComplaint: { type: "string" },
                clinicalNote: { type: "string" },
                assessment: { type: "string" },
                plan: { type: "string" },
                reviewNotes: { type: "array", items: { type: "string" } },
              },
              required: ["chiefComplaint", "clinicalNote", "assessment", "plan", "reviewNotes"],
              additionalProperties: false,
            },
          },
        },
        ...(supportsFallback(environment.model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      });
    } catch (error) {
      this.logger.warn(`Scribe request failed: ${error instanceof Error ? error.name : "unknown"}`);
      throw new HttpException(this.describeFailure(error).replace(/MedBot/g, "The scribe"), HttpStatus.BAD_GATEWAY);
    }

    if (message.stop_reason === "refusal") throw new HttpException("The scribe couldn't draft this note. Write it manually.", HttpStatus.UNPROCESSABLE_ENTITY);
    if (message.stop_reason === "max_tokens") throw new HttpException("The dictation was too long to draft in one go. Split it into parts.", HttpStatus.UNPROCESSABLE_ENTITY);
    let draft: { chiefComplaint: string; clinicalNote: string; assessment: string; plan: string; reviewNotes: string[] };
    try {
      draft = JSON.parse(textOf(message.content));
    } catch {
      throw new HttpException("The scribe returned an unreadable draft. Try again.", HttpStatus.BAD_GATEWAY);
    }
    await recordAudit(this.prisma, user, "AI_SCRIBE_DRAFTED", "Encounter", encounter.id, {
      details: { model: message.model, inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens },
      ipAddress,
    });
    return {
      chiefComplaint: draft.chiefComplaint.slice(0, 500),
      clinicalNote: draft.clinicalNote.slice(0, 20_000),
      assessment: draft.assessment.slice(0, 20_000),
      plan: draft.plan.slice(0, 20_000),
      reviewNotes: (draft.reviewNotes ?? []).slice(0, 20).map((note) => note.slice(0, 300)),
      model: message.model,
    };
  }

  private describeFailure(error: unknown): string {
    if (error instanceof Anthropic.APIUserAbortError) return "The reply was stopped.";
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
      return "MedBot's AI provider rejected the server's API key. An administrator needs to check it.";
    }
    if (error instanceof Anthropic.RateLimitError) return "MedBot is busy right now. Try again in a minute.";
    if (error instanceof Anthropic.BadRequestError) return "MedBot couldn't process this conversation. Start a new conversation and try again.";
    if (error instanceof Anthropic.APIConnectionError) return "MedBot couldn't reach its AI provider. Try again shortly.";
    if (error instanceof Anthropic.APIError) return "MedBot's AI provider had a problem. Try again shortly.";
    return "MedBot couldn't finish this reply. Try again.";
  }
}
