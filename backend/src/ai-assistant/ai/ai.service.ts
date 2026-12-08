// API › AI assistant › ai · business logic (service) · used by: all portals (MedBot)
// What it does: MedBot conversations: stores messages and streams the assistant's answers.
import { ForbiddenException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { AiMessageRole, Prisma, UserRole } from "@prisma/client";
import Anthropic from "@anthropic-ai/sdk";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { planEndedMessage, planOf } from "../../platform/common/plan";
import { zonedParts } from "../../platform/common/zoned-time";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { AI_UNAVAILABLE_MESSAGES, AiSettings, AiUnavailableReason, aiEnvironment, parseAiSettings } from "./ai-settings";
import { AiToolsService } from "./ai-tools.service";
import { ActionsService, type ActionSummary } from "./assistant/actions.service";
import { AssistantReply, AssistantService } from "./assistant/assistant.service";
import { KnowledgeService, type Source } from "./assistant/knowledge.service";
import { MedicalSourcesService } from "./assistant/sources/medical-sources.service";
import { assessEmergency, emergencyFirstAid, emergencyGuidance, whileYouWait, type EmergencyLevel } from "./emergency";
import { firstAidUrl } from "./assistant/first-aid";
import { FIRST_AID_PUBLISHER } from "./assistant/knowledge.service";
import { contextPrompt, stablePrompt } from "./prompts";

/** Events streamed to the browser while MedBot answers. */
export type ChatEvent =
  | { type: "conversation"; id: string; title: string }
  | { type: "emergency"; guidance: string }
  | { type: "tool"; name: string; label: string }
  | { type: "text"; delta: string }
  | { type: "sources"; sources: Source[] }
  | { type: "suggestions"; suggestions: string[] }
  | { type: "action"; action: { id: string; summary: ActionSummary; status: string; expiresAt: Date } }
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
  engine: "free" | "claude";
  state: Prisma.JsonValue;
  emergency: EmergencyLevel | null;
  guidance: string;
};

const MAX_MESSAGE_CHARS = 4000;
/** Per user, per rolling hour. Claude costs money per message; the built-in assistant doesn't. */
const HOURLY_MESSAGE_LIMIT = { free: 300, claude: 40 };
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
    private readonly assistant: AssistantService,
    private readonly actions: ActionsService,
    private readonly knowledge: KnowledgeService,
    private readonly liveSources: MedicalSourcesService,
  ) {}

  /* ---------- Availability and settings ---------- */

  private async organization(user: AuthenticatedUser) {
    const organization = await this.prisma.organization.findUnique({
      where: { id: user.organizationId },
      select: { name: true, timezone: true, currency: true, isSandbox: true, aiSettings: true },
    });
    if (!organization) throw new NotFoundException("Organization not found.");
    return { ...organization, settings: parseAiSettings(organization.aiSettings) };
  }

  /** `claude` is always true for the scribe, whichever assistant answers the chat. */
  private async unavailable(
    user: AuthenticatedUser,
    organization: { isSandbox: boolean; settings: AiSettings },
    claude: boolean,
  ): Promise<{ reason: AiUnavailableReason; message: string } | null> {
    const because = (reason: AiUnavailableReason, message = AI_UNAVAILABLE_MESSAGES[reason]) => ({ reason, message });
    if (claude) {
      const environment = aiEnvironment();
      if (!environment.apiKey) return because("NOT_CONFIGURED");
      // Real patient data may only reach the AI provider under a business associate agreement.
      if (!organization.isSandbox && !environment.baaInPlace) return because("NOT_SANDBOX");
    }
    if (!organization.settings.enabled) return because("DISABLED");
    if (!organization.settings.roles.includes(user.role)) return because("ROLE_DISABLED");
    const plan = await planOf(this.prisma, user);
    return plan?.ended ? because("PLAN_ENDED", planEndedMessage(plan)) : null;
  }

  async status(user: AuthenticatedUser) {
    const organization = await this.organization(user);
    const environment = aiEnvironment();
    const claude = environment.engine === "claude";
    const [off, scribeOff] = [await this.unavailable(user, organization, claude), await this.unavailable(user, organization, true)];
    return {
      scribeAvailable: !scribeOff,
      available: !off,
      reason: off?.reason ?? null,
      message: off?.message ?? null,
      engine: environment.engine,
      emergencyGuidance: emergencyGuidance(organization.timezone),
      model: claude ? environment.model : "Built-in assistant",
      dataMode: !claude ? "LOCAL" : organization.isSandbox ? "SANDBOX" : environment.baaInPlace ? "BAA" : "BLOCKED",
      tools: [...new Set(this.tools.forUser(user).map((tool) => tool.label))],
    };
  }

  /** For confirming a change: the assistant must still be on for this person. */
  async assertAvailable(user: AuthenticatedUser) {
    const off = await this.unavailable(user, await this.organization(user), aiEnvironment().engine === "claude");
    if (off) throw new ForbiddenException({ message: off.message, code: `AI_${off.reason}` });
  }

  async settings(user: AuthenticatedUser) {
    const organization = await this.organization(user);
    const environment = aiEnvironment();
    return {
      ...organization.settings,
      configured: Boolean(environment.apiKey),
      engine: environment.engine,
      model: environment.engine === "claude" ? environment.model : "Built-in assistant",
      sandbox: organization.isSandbox,
      baaInPlace: environment.baaInPlace,
      knowledge: { ...(await this.knowledge.status()), live: this.liveSources.enabled() ? this.liveSources.status() : [] },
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
          select: { id: true, role: true, text: true, toolNames: true, emergency: true, extras: true, createdAt: true },
        },
      },
    });
    if (!conversation) throw new NotFoundException("Conversation not found.");
    const [actions, { timezone }] = await Promise.all([this.actions.forConversation(id, user), this.organization(user)]);
    return {
      ...conversation,
      messages: conversation.messages.map(({ extras, ...message }) => {
        const saved = (extras ?? {}) as { sources?: Source[]; suggestions?: string[]; actionId?: string };
        return {
          ...message,
          tools: message.toolNames.map((name) => this.tools.label(name)),
          guidance: message.emergency ? emergencyGuidance(timezone) : null,
          sources: saved.sources ?? [],
          suggestions: saved.suggestions ?? [],
          // The card's current status, so a finished one can't be confirmed again.
          action: saved.actionId ? (actions.get(saved.actionId) ?? null) : null,
        };
      }),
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
    const message = input.message.trim();
    if (!message) throw new HttpException("Type a message first.", HttpStatus.BAD_REQUEST);
    if (message.length > MAX_MESSAGE_CHARS) throw new HttpException(`Messages can be up to ${MAX_MESSAGE_CHARS} characters.`, HttpStatus.BAD_REQUEST);

    // Only patients describe their own symptoms here. Staff also need to ask about emergencies.
    const emergency = user.role === UserRole.PATIENT ? assessEmergency(message) : null;
    const guidance = emergencyGuidance(organization.timezone);
    const { engine } = aiEnvironment();
    const base = { message, history: [], system: [], sandbox: organization.isSandbox, engine, state: {}, emergency, guidance };
    // Emergency guidance comes before every limit: an ended plan, a switched-off assistant or too many messages.
    if (emergency === "STOP") return { ...base, conversationId: input.conversationId ?? "", title: "Emergency help", isNew: !input.conversationId };

    const off = await this.unavailable(user, organization, engine === "claude");
    if (off) throw new ForbiddenException({ message: off.message, code: `AI_${off.reason}` });

    const recent = await this.prisma.aiMessage.count({
      where: {
        organizationId: user.organizationId,
        role: AiMessageRole.USER,
        createdAt: { gte: new Date(Date.now() - 3_600_000) },
        conversation: { userId: user.id },
      },
    });
    const limit = HOURLY_MESSAGE_LIMIT[engine];
    if (recent >= limit) {
      throw new HttpException(`You've reached MedBot's limit of ${limit} messages an hour. Try again later.`, HttpStatus.TOO_MANY_REQUESTS);
    }

    let conversationId: string;
    let title: string;
    let history: Anthropic.Beta.BetaMessageParam[] = [];
    let state: Prisma.JsonValue = {};
    const isNew = !input.conversationId;
    if (input.conversationId) {
      const conversation = await this.prisma.aiConversation.findFirst({
        where: { id: input.conversationId, organizationId: user.organizationId, userId: user.id },
        select: { id: true, title: true, state: true, messages: { orderBy: { createdAt: "asc" }, select: { role: true, content: true } } },
      });
      if (!conversation) throw new NotFoundException("Conversation not found.");
      state = conversation.state;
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

    if (engine === "free") return { ...base, conversationId, title, isNew, state };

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
          currency: organization.currency,
        }),
      },
    ];
    return { ...base, conversationId, title, isNew, history, system, state };
  }

  /** Shows the guidance at once and ends the reply. Saving it comes after, and can't delay it. */
  private async respondToEmergency(prepared: Prepared, user: AuthenticatedUser, emit: (event: ChatEvent) => void, ipAddress?: string) {
    emit({ type: "emergency", guidance: prepared.guidance });
    // Then first-aid steps for while help is on the way, from MedSync's guide (no lookup, so no delay).
    const topic = emergencyFirstAid(prepared.message);
    const steps = topic ? whileYouWait(topic) : "";
    const sources: Source[] = topic ? [{ title: `${topic.title} (${topic.id})`, url: firstAidUrl(topic.id), publisher: FIRST_AID_PUBLISHER }] : [];
    if (steps) {
      emit({ type: "text", delta: steps });
      emit({ type: "sources", sources });
    }
    try {
      const existing = prepared.isNew
        ? null
        : await this.prisma.aiConversation.findFirst({ where: { id: prepared.conversationId, organizationId: user.organizationId, userId: user.id }, select: { id: true, title: true } });
      const saved = await this.prisma.$transaction(async (tx) => {
        const conversation = existing ?? (await tx.aiConversation.create({ data: { organizationId: user.organizationId, userId: user.id, title: prepared.title }, select: { id: true, title: true } }));
        const common = { organizationId: user.organizationId, conversationId: conversation.id, toolNames: [] };
        const sentAt = new Date();
        await tx.aiMessage.create({ data: { ...common, role: AiMessageRole.USER, text: prepared.message, content: [{ role: "user", content: prepared.message }], createdAt: sentAt } });
        // The same time on both would make their order uncertain.
        const reply = await tx.aiMessage.create({
          data: {
            ...common, role: AiMessageRole.ASSISTANT, text: steps, content: [{ role: "assistant", content: steps ? `${prepared.guidance}\n\n${steps}` : prepared.guidance }],
            emergency: true, createdAt: new Date(sentAt.getTime() + 1),
            ...(sources.length ? { extras: { sources } as unknown as Prisma.InputJsonValue } : {}),
          },
          select: { id: true },
        });
        // Nothing from before the emergency carries on, and "yes" can't confirm an old card.
        await tx.aiConversation.update({ where: { id: conversation.id }, data: { lastMessageAt: new Date(), state: {} } });
        await tx.aiAction.updateMany({ where: { conversationId: conversation.id, organizationId: user.organizationId, userId: user.id, status: "PENDING" }, data: { status: "CANCELLED", completedAt: new Date() } });
        await recordAudit(tx, user, "AI_EMERGENCY_GUIDANCE", "AiConversation", conversation.id, { ipAddress });
        return { conversation, replyId: reply.id };
      });
      emit({ type: "conversation", id: saved.conversation.id, title: saved.conversation.title });
      emit({ type: "done", messageId: saved.replyId });
    } catch (error) {
      this.logger.error(`Emergency guidance was shown but not saved: ${error instanceof Error ? error.name : "unknown"}`);
      emit({ type: "done", messageId: `emergency-${Date.now()}` });
    }
  }

  /** The built-in assistant: one quick answer, worked out on this server. */
  private async respondFree(prepared: Prepared, user: AuthenticatedUser, emit: (event: ChatEvent) => void, ipAddress?: string) {
    const reply: AssistantReply = await this.assistant.reply(prepared.message, prepared.conversationId, prepared.state, user, ipAddress);
    for (const name of reply.tools) emit({ type: "tool", name, label: this.tools.label(name) });
    // In short pieces, so it appears the way a typed answer does.
    for (const delta of reply.text.match(/[\s\S]{1,60}(?:\s|$)|[\s\S]{1,60}/g) ?? []) emit({ type: "text", delta });
    if (reply.sources?.length) emit({ type: "sources", sources: reply.sources });
    if (reply.actionId) emit({ type: "action", action: await this.actions.get(reply.actionId, user) });
    if (reply.suggestions?.length) emit({ type: "suggestions", suggestions: reply.suggestions });

    const extras = {
      ...(reply.sources?.length ? { sources: reply.sources } : {}),
      ...(reply.suggestions?.length ? { suggestions: reply.suggestions } : {}),
      ...(reply.actionId ? { actionId: reply.actionId } : {}),
    };
    return this.prisma.$transaction(async (tx) => {
      const record = await tx.aiMessage.create({
        data: {
          organizationId: user.organizationId, conversationId: prepared.conversationId, role: AiMessageRole.ASSISTANT,
          text: reply.text, content: [{ role: "assistant", content: reply.text }], toolNames: reply.tools,
          emergency: prepared.emergency === "INFO", extras: extras as unknown as Prisma.InputJsonValue,
        },
        select: { id: true },
      });
      await tx.aiConversation.update({ where: { id: prepared.conversationId }, data: { lastMessageAt: new Date(), state: JSON.parse(JSON.stringify(reply.state)) } });
      // Which lookups ran, never the question or the answer.
      await recordAudit(tx, user, "AI_MESSAGE", "AiConversation", prepared.conversationId, {
        details: { model: "built-in", tools: reply.tools, failed: Boolean(reply.failed), emergency: Boolean(prepared.emergency) },
        ipAddress,
      });
      return record;
    });
  }

  /** Streams one reply. Never throws: failures become an "error" event and a saved note. */
  async respond(prepared: Prepared, user: AuthenticatedUser, emit: (event: ChatEvent) => void, signal: AbortSignal, ipAddress?: string) {
    if (prepared.emergency === "STOP") return this.respondToEmergency(prepared, user, emit, ipAddress);
    const environment = aiEnvironment();
    const emergency = prepared.emergency === "INFO";
    emit({ type: "conversation", id: prepared.conversationId, title: prepared.title });
    if (emergency) emit({ type: "emergency", guidance: prepared.guidance });

    const userTurn: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prepared.message }];
    await this.prisma.aiMessage.create({
      data: {
        organizationId: user.organizationId,
        conversationId: prepared.conversationId,
        role: AiMessageRole.USER,
        text: prepared.message,
        content: userTurn as unknown as Prisma.InputJsonValue,
        toolNames: [],
        // The guidance is saved with the reply it's shown on.
        emergency: false,
      },
    });

    if (prepared.engine === "free") {
      try {
        const saved = await this.respondFree(prepared, user, emit, ipAddress);
        emit({ type: "done", messageId: saved.id });
      } catch (error) {
        this.logger.error(`The built-in assistant failed: ${error instanceof Error ? error.name : "unknown"}`);
        emit({ type: "error", message: "MedBot couldn't finish this reply. Try again." });
      }
      return;
    }

    // Messages produced during this reply; stored only in complete, valid pairs.
    const turn: Anthropic.Beta.BetaMessageParam[] = [];
    const toolNames: string[] = [];
    const sources: Source[] = [];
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
            if (block.name === "search_health_information" && !result.isError) sources.push(...this.sourcesIn(result.content));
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
          emergency,
          extras: sources.length ? { sources: sources.slice(0, 6) } : {},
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

    if (sources.length) emit({ type: "sources", sources: sources.slice(0, 6) });
    if (failure) emit({ type: "error", message: failure });
    else if (notice) emit({ type: "notice", message: notice });
    emit({ type: "done", messageId: saved.id });
  }

  /** The links from a health lookup. They come from saved articles, never from the model's text. */
  private sourcesIn(content: string): Source[] {
    try {
      return (JSON.parse(content) as Array<{ sources?: Source[] }>).flatMap((hit) => hit.sources ?? []);
    } catch {
      // A very long result is cut short, so it can't be read here.
      return [];
    }
  }

  /* ---------- AI scribe ---------- */

  /**
   * Turns a clinician's dictated or typed visit summary into a draft SOAP note.
   * The draft is returned for the clinician to review and edit; nothing is saved here.
   * The transcript itself is never stored or written to the audit log.
   */
  async scribe(input: { transcript: string; encounterId: string }, user: AuthenticatedUser, ipAddress?: string) {
    const organization = await this.organization(user);
    // The scribe always uses Claude, so it always needs the key and the data agreement.
    const off = await this.unavailable(user, organization, true);
    if (off) throw new ForbiddenException(off.message);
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
