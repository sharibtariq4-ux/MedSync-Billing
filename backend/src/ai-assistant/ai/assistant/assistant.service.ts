// API › AI assistant › ai · business logic (service) · used by: all portals (MedBot)
// What it does: MedBot's built-in assistant.
import { HttpException, Injectable, Logger } from "@nestjs/common";
import { AppointmentStatus, ClaimStatus, Prisma, UserRole } from "@prisma/client";
import { PATIENT_CANCELLATION_NOTICE_HOURS, AppointmentService } from "../../../front-desk/appointments/appointment.service";
import { AuthenticatedUser } from "../../../access/auth/auth.types";
import { moneyText } from "../../../platform/common/currency";
import { requirePhone } from "../../../platform/common/phone";
import { addDays, toMinutes, zonedParts } from "../../../platform/common/zoned-time";
import { PrismaService } from "../../../platform/prisma/prisma.service";
import { ProviderService } from "../../../front-desk/providers/provider.service";
import { AiToolsService } from "../ai-tools.service";
import { ACTION_KINDS, ActionKind, ActionsService } from "./actions.service";
import { GUIDE_KINDS, KnowledgeHit, KnowledgeService, Source } from "./knowledge.service";
import { HealthSummaryService } from "./sources/health-summary.service";
import { AHA_LINKS, LiveDocument, MedicalSourcesService } from "./sources/medical-sources.service";
import { clockText, dayText, normalize, Period, readDate, readPeriod, readSpecialty, readTime, saysNo, saysYes } from "./language";

/** A list the person can answer by number or name. */
type Option = { id: string; label: string };
type Flow = {
  kind: "BOOK" | "RESCHEDULE" | "CANCEL_VISIT" | "CONFIRM_VISIT" | "REGISTER_PATIENT" | "FOLLOW_UP" | "SET_ACCESS" | "CHART";
  /** What the last question asked for. */
  ask?: string;
  options?: Option[];
  patientId?: string;
  patientName?: string;
  providerId?: string;
  specialty?: string;
  date?: string;
  minutes?: number;
  unsure?: boolean;
  telehealth?: boolean;
  visitId?: string;
  reason?: string;
  access?: "ON" | "OFF" | "BLOCKED";
  form?: { firstName?: string; lastName?: string; phone?: string; age?: number; dateOfBirth?: string; sex?: string };
};
/** What the conversation is about, so short follow-up questions make sense. */
export type AssistantState = { flow?: Flow; topic?: string; intent?: string; patient?: Option; claim?: string };

export type AssistantReply = { text: string; tools: string[]; state: AssistantState; sources?: Source[]; suggestions?: string[]; actionId?: string; failed?: boolean };
type Answer = { text: string; sources?: Source[]; suggestions?: string[]; actionId?: string };

type Context = {
  user: AuthenticatedUser;
  conversationId: string;
  raw: string;
  text: string;
  timeZone: string;
  today: string;
  state: AssistantState;
  tools: string[];
  money: (value: string | number | Prisma.Decimal | null | undefined) => string;
  isSandbox: boolean;
  ipAddress?: string;
};

/** Lookup results. Their shapes come from AiToolsService. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

type Intent = {
  name: string;
  matches: (context: Context) => boolean;
  /** Who can use it. Every lookup and change is checked again when it runs. */
  allowed: (user: AuthenticatedUser) => boolean;
  answer: (context: Context) => Promise<Answer>;
};

const WAITING: AppointmentStatus[] = [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED];
const NAME_END = /\b(please|for|with|on|at|in|tomorrow|today|yesterday|next|this|because|phone|age|aged|born|dob|mobile|number|male|female|appointment|visit|chart|record|history|summary|access|account|to|from|and|off|his|her|their)\b/i;
/** A question about what to do for an injury or a minor illness. */
const FIRST_AID_QUESTION =
  /\b(what (should|can|do|could) (i|we|you) do|what (i|we) (can|should|could) do|what to do|what do i do|first aid|how (do|can|should|to) (i |we )?(treat|stop|help|handle|deal with|ease|relieve|soothe|clean|care for|get rid of|heal|cure)|home (remedy|remedies|treatment|care)|what helps|(i|i've|i have|ive|my \w+ (has|got)|he|she) (got |have |has )?(a |an )?(cut|burn\w*|scald\w*|sting|bite|bit|graze|scrape|blister|splinter|sprain\w*|nosebleed|twisted|stung|bitten))\b/;

const HEALTH_WORDS =
  /\b(symptoms?|causes?|treatment|prevent\w*|prevention|disease|infection|condition|side effects?|vaccin\w*|medicines?|diabetes|fever|flu|blood pressure|cholesterol|cough|cold|pain|ache|rash|allerg\w*|asthma|cancer|pregnan\w*|diet|exercise|healthy|surgery|procedure|lab|insurance|deductible|copay|coinsurance|headache|nausea|vomiting|diarrhea|dizz\w*|tired|sleep|anxiety|depression|injury|wound|jaundice|anemia|obesity)\b/;

const words = (value: string) => value.replace(/_/g, " ").toLowerCase();
const sentence = (value: string) => words(value).replace(/^./, (letter) => letter.toUpperCase());
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const bullets = (rows: string[], most = 15) => [...rows.slice(0, most).map((row) => `- ${row}`), ...(rows.length > most ? [`- …and ${rows.length - most} more`] : [])].join("\n");
/** Text people typed can't add bold or code marks to a reply. */
const plain = (value: unknown) => String(value ?? "").replace(/[*`]/g, "").replace(/\s+/g, " ").trim();

/**
 * MedBot's built-in assistant. It runs on this server with no AI provider, so it costs nothing
 * and sends no patient information anywhere. The person's role and hospital come only from
 * their signed-in session. Every figure comes from a permission-checked lookup, and every
 * health answer is quoted from a saved official source.
 */
@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);
  private readonly intents: Intent[];

  constructor(
    private readonly prisma: PrismaService,
    private readonly tools: AiToolsService,
    private readonly actions: ActionsService,
    private readonly knowledge: KnowledgeService,
    private readonly appointments: AppointmentService,
    private readonly providers: ProviderService,
    private readonly sources: MedicalSourcesService,
    private readonly summaries: HealthSummaryService,
  ) {
    this.intents = this.buildIntents();
  }

  /** Answers one message. Expected problems become a clear reply. */
  async reply(message: string, conversationId: string, saved: unknown, user: AuthenticatedUser, ipAddress?: string): Promise<AssistantReply> {
    const organization = await this.prisma.organization.findUniqueOrThrow({
      where: { id: user.organizationId },
      select: { timezone: true, currency: true, pkrPerUsd: true, isSandbox: true },
    });
    const context: Context = {
      user, conversationId, ipAddress,
      raw: message.replace(/\s+/g, " ").trim(),
      text: normalize(message),
      timeZone: organization.timezone,
      today: zonedParts(new Date(), organization.timezone).date,
      state: saved && typeof saved === "object" && !Array.isArray(saved) ? { ...(saved as AssistantState) } : {},
      tools: [],
      money: (value) => this.bothCurrencies(value ?? 0, organization.currency, organization.pkrPerUsd),
      isSandbox: organization.isSandbox,
    };
    try {
      const answer = await this.answer(context);
      return { ...answer, tools: [...new Set(context.tools)], state: context.state };
    } catch (error) {
      const reason = error instanceof HttpException ? this.reasonOf(error) : null;
      if (!reason) this.logger.error(`Assistant reply failed: ${error instanceof Error ? error.name : "unknown"}`);
      return {
        text: reason ?? "I couldn't look that up just now. Try again, or open the page for it in the menu.",
        tools: [...new Set(context.tools)],
        // Starting again is safer than continuing from a step that failed.
        state: { ...context.state, flow: undefined },
        failed: !reason,
      };
    }
  }

  /* ---------- Choosing an answer ---------- */

  private async answer(context: Context): Promise<Answer> {
    const { text, user, state } = context;
    if (saysYes(text) || saysNo(text)) {
      const waiting = await this.actions.pending(context.conversationId, user);
      if (waiting && saysYes(text)) {
        const done = await this.actions.confirm(waiting.id, user, context.ipAddress);
        return { text: done.result ?? "Done." };
      }
      if (waiting) {
        await this.actions.cancel(waiting.id, user, context.ipAddress);
        state.flow = undefined;
        return { text: "Cancelled. Nothing was changed." };
      }
      if (saysNo(text)) {
        const had = Boolean(state.flow);
        state.flow = undefined;
        return { text: had ? "Okay, I stopped. Nothing was changed." : "Okay. What else can I help with?" };
      }
      if (!state.flow) return { text: "There's nothing waiting for you to confirm. Tell me what you'd like to do.", suggestions: this.suggestions(user) };
    }

    const unsafe = this.medicalLimit(context);
    if (unsafe) {
      state.flow = undefined;
      return unsafe(context);
    }

    if (state.flow) {
      const other = this.intents.find((intent) => intent.name !== state.flow!.kind && this.startsSomethingElse(context, intent));
      if (!other) return this.continueFlow(context, state.flow);
      state.flow = undefined;
    }

    // "What is a deductible?" is a question to look up, even if a word also matches a page.
    if (/^(what (is|are|does)|define|explain|meaning of|tell me about|symptoms|causes|how (is|are|do|does|can) .*(spread|work|prevent\w*|treat\w*|caused))\b/.test(text) && !/\b(my|our|today|todays|tomorrow|schedule|appointments?|pending claims?|claim status|revenue|balance)\b/.test(text) && !this.hasCode(context)) {
      const answer = await this.healthAnswer(context, text, 34);
      if (answer) return answer;
    }

    // "I have a cut on my finger, what can I do?" or "what to do for a bee sting": first aid,
    // not a to-do list or a booking. Only answered when the guide or a health article matches.
    if (FIRST_AID_QUESTION.test(text) && !/\b(bills?|balance|owe|pay\w*|appointments?|book\w*|cancel\w*|reschedul\w*|insurance|claims?|password|account)\b/.test(text)) {
      const answer = await this.healthAnswer(context, text, 22);
      if (answer) return answer;
    }

    const matching = this.intents.filter((intent) => intent.matches(context));
    const intent = matching.find((candidate) => candidate.allowed(user));
    if (intent) {
      // Only a lookup can be repeated with a new date. "Tomorrow" must never restart a change.
      state.intent = (ACTION_KINDS as readonly string[]).includes(intent.name) ? undefined : intent.name;
      return intent.answer(context);
    }

    // "And last month?" repeats the last question for the new dates.
    if (state.intent && /^(and |what about |how about |show )?(for )?(the )?(today|yesterday|tomorrow|dayaftertomorrow|(this|last|next) (week|month|year)|daily|weekly|monthly|yearly|(last|past) \d+ days|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|april|june|july|august|september|october|november|december)\b/.test(text)) {
      const last = this.intents.find((candidate) => candidate.name === state.intent && candidate.allowed(user));
      if (last) return last.answer(context);
    }
    // "What about treatment?" is about the last health topic.
    if (state.topic && /\b(it|its|that|this|symptoms?|causes?|treat\w*|prevent\w*|risks?|diagnos\w*|side effects?|warnings?|results?|more)\b/.test(text) && text.split(" ").length <= 7) {
      const named = await this.knowledge.search(text, { limit: 1 });
      const answer = named.length && named[0].score >= 34 ? null : await this.healthAnswer(context, `${state.topic} ${text}`);
      if (answer) return answer;
    }

    if (matching.length) {
      return { text: "Your role can't open or change that. Ask your administrator if you need it.", suggestions: this.suggestions(user) };
    }
    const answer = await this.healthAnswer(context, text);
    if (answer) return answer;
    if (HEALTH_WORDS.test(text)) return this.noSource();
    return {
      text: `I didn't understand that. Try a short question, such as "${this.suggestions(user)[0]}" I can help with:\n${bullets(this.abilities(user))}`,
      suggestions: this.suggestions(user),
    };
  }

  /** In the middle of one task, only a clear request for another one interrupts it. */
  private startsSomethingElse(context: Context, intent: Intent): boolean {
    const asksSomething = /^(what|who|which|how|show|find|list|when is|when are|do i|is there|book|cancel|reschedule|register|check|summarize|generate)\b/.test(context.text);
    return asksSomething && intent.allowed(context.user) && intent.matches(context);
  }

  private hasCode({ raw }: Context) {
    return /\b[A-Z]\d[0-9A-Z](\.[0-9A-Z]{1,4})?\b/.test(raw) || /\b\d{5}\b/.test(raw) || this.claimNumber(raw) !== null;
  }

  private claimNumber(raw: string): string | null {
    return /\b([A-Za-z]{2,6}-\d{3,}(?:-\w+)?)\b/.exec(raw)?.[1].toUpperCase() ?? null;
  }

  private async lookup(context: Context, name: string, input: Record<string, unknown> = {}): Promise<Loose> {
    const result = await this.tools.call(name, input, context.user);
    context.tools.push(name);
    return result;
  }

  private tool(...names: string[]) {
    return (user: AuthenticatedUser) => names.every((name) => this.tools.can(name, user));
  }

  private action(kind: ActionKind) {
    return (user: AuthenticatedUser) => this.actions.allowed(kind, user);
  }

  private buildIntents(): Intent[] {
    const has = (...patterns: RegExp[]) => ({ text }: Context) => patterns.every((pattern) => pattern.test(text));
    const is = (role: UserRole) => (user: AuthenticatedUser) => user.role === role;
    const staff = (user: AuthenticatedUser) => user.role !== UserRole.PATIENT;
    const everyone = () => true;
    const either = (...checks: Array<(context: Context) => boolean>) => (context: Context) => checks.some((check) => check(context));
    const flow = (kind: Flow["kind"]) => (context: Context) => this.continueFlow(context, (context.state.flow = { kind }));

    return [
      { name: "HELP", matches: has(/^(hi|hello|hey|salam|assalam\w*|aoa|help|what can you do|who are you|start)( there| medbot)?$/), allowed: everyone, answer: async ({ user }) => ({ text: `Hello! I can help with:\n${bullets(this.abilities(user))}`, suggestions: this.suggestions(user) }) },
      { name: "THANKS", matches: has(/^(thanks|thank you|shukriya|شکریہ|great|bye)\b.{0,20}$/), allowed: everyone, answer: async () => ({ text: "You're welcome." }) },

      // Changes. Each ends with a card to confirm.
      { name: "REFUSE_SUBMIT", matches: has(/\b(submit|approve|send)\b/, /\bclaims?\b/), allowed: this.tool("get_claim_totals"), answer: async () => ({ text: "I don't approve or submit claims. A qualified biller needs to review each claim, then approve and submit it on the Claims page. I can check a claim for problems first.", suggestions: ["Which claims need fixing?", "Find duplicate claims", "Check claim documents"] }) },
      { name: "CANCEL_VISIT", matches: has(/\bcancel\b/, /\b(appointments?|visit|booking)\b/), allowed: this.action("CANCEL_VISIT"), answer: flow("CANCEL_VISIT") },
      { name: "RESCHEDULE", matches: either(has(/\breschedule\b/), has(/\b(change|move|shift)\b/, /\b(appointments?|visit)\b/)), allowed: this.action("RESCHEDULE"), answer: flow("RESCHEDULE") },
      { name: "UNCONFIRMED", matches: either(has(/\b(unconfirmed|not confirmed|haven't confirmed)\b/), has(/\b(check|who|which|show|list)\b/, /\b(confirmation|confirmations|confirmed)\b/)), allowed: (user) => staff(user) && this.tools.can("get_schedule", user), answer: (context) => this.unconfirmed(context) },
      { name: "CONFIRM_VISIT", matches: has(/\bconfirm\b/, /\b(appointments?|visit)\b/), allowed: this.action("CONFIRM_VISIT"), answer: flow("CONFIRM_VISIT") },
      { name: "SLOTS", matches: either(has(/\b(open|free|available)\b/, /\b(slots?|times?|appointments?|doctors?)\b/), has(/\b(available|availability)\b/)), allowed: this.tool("list_clinicians"), answer: (context) => this.openTimes(context) },
      { name: "BOOK", matches: either(has(/\b(book|make|set up)\b/, /\b(appointments?|visit|doctor|checkup|with|\w+ologist|dentist)\b/), has(/\b(need|want|get)\b/, /\b(an? )?(new )?appointment\b/), has(/^(book|schedule (an?|my) (appointment|visit))\b/)), allowed: this.action("BOOK"), answer: flow("BOOK") },
      { name: "REGISTER_PATIENT", matches: has(/\b(register|registration|add|create|new)\b/, /\bpatient\b/), allowed: this.action("REGISTER_PATIENT"), answer: flow("REGISTER_PATIENT") },
      { name: "FOLLOW_UP", matches: has(/\b(create|add|make|set|request|order)\b/, /\bfollowup\b/), allowed: this.action("FOLLOW_UP"), answer: flow("FOLLOW_UP") },
      { name: "SET_ACCESS", matches: either(has(/\b(turn (on|off)|enable|disable|deactivate|activate|block|unblock)\b/, /\b(access|account|user|login|for)\b/), has(/^(block|unblock)\b/)), allowed: this.action("SET_ACCESS"), answer: flow("SET_ACCESS") },

      // Patients
      { name: "MY_BILLS", matches: has(/\b(bills?|owe|balance|invoices?|statements?|payments?|paid|charges?)\b/), allowed: is(UserRole.PATIENT), answer: (context) => this.myBills(context) },
      { name: "MY_INSURANCE", matches: has(/\b(my|am i|do i have)\b/, /\b(insurance|insured|policy|coverage|covered)\b/), allowed: is(UserRole.PATIENT), answer: (context) => this.myInsurance(context) },
      { name: "MY_NOTES", matches: either(has(/\b(visit (notes?|summary|history)|last visit|past visits)\b/), has(/\bdoctor\b/, /\b(wrote|write|written|said|say)\b/)), allowed: is(UserRole.PATIENT), answer: (context) => this.myNotes(context) },
      { name: "MY_RECORD", matches: has(/\b(my|do i)\b/, /\b(allerg\w*|medicines?|medications?|records?|lab|labs|results?|reports?|conditions?|medical history|history|vaccin\w*)\b/), allowed: is(UserRole.PATIENT), answer: (context) => this.myRecord(context) },
      { name: "MY_VISITS", matches: either(has(/\b(appointments?|visits?)\b/), has(/\bwhen\b/, /\b(see|doctor)\b/)), allowed: is(UserRole.PATIENT), answer: (context) => this.myVisits(context) },

      // Billing and codes
      { name: "DUPLICATES", matches: has(/\bduplicates?\b/), allowed: this.tool("find_duplicate_claims"), answer: (context) => this.duplicates(context) },
      { name: "CLAIM_DOCUMENTS", matches: has(/\bclaims?\b/, /\b(documents?|documentation|attachments?|files?|notes?|supporting)\b/), allowed: this.tool("check_claim_documents"), answer: (context) => this.claimDocuments(context) },
      { name: "CHECK_CLAIM", matches: either(({ raw, text }) => this.claimNumber(raw) !== null && /\b(check|validate|verify|scrub|recheck)\b/.test(text), ({ text, state }) => Boolean(state.claim) && /^(check|validate|recheck|verify) (it|this|that|the claim|this claim)$/.test(text)), allowed: this.action("CHECK_CLAIM"), answer: (context) => this.checkClaim(context) },
      { name: "CLAIM", matches: ({ raw, text }) => this.claimNumber(raw) !== null && !/\bpatient\b/.test(text), allowed: this.tool("get_claim"), answer: (context) => this.claim(context, this.claimNumber(context.raw)!) },
      { name: "CODES", matches: either(({ raw, text }) => /\b(codes?|icd\w*|cpt|hcpcs)\b/.test(text) && this.codesIn(raw).length > 0, has(/\b(icd\w*|cpt|hcpcs|codes?)\b/)), allowed: this.tool("search_codes"), answer: (context) => this.codes(context) },
      { name: "DENIALS", matches: has(/\b(denials?|denied|appeals?)\b/), allowed: (user) => this.tools.can("get_denial_insights", user), answer: (context) => this.denials(context) },
      { name: "ELIGIBILITY", matches: either(has(/\beligibility\b/), has(/\b(check|verify|due)\b/, /\binsurance\b/)), allowed: this.tool("get_eligibility"), answer: (context) => this.eligibility(context) },
      { name: "PAYER_SCORES", matches: has(/\b(payers?|insurers?|insurance compan\w+)\b/, /\b(performance|scorecard|best|worst|slow\w*|fast\w*|compare)\b/), allowed: this.tool("get_payer_scorecard"), answer: (context) => this.payers(context) },
      { name: "OUTSTANDING", matches: has(/\b(outstanding|receivables?|aging|unpaid|owes?|balances?)\b/), allowed: this.tool("get_receivables"), answer: (context) => this.outstanding(context) },
      { name: "SUMMARY", matches: either(has(/\b(summary|summarize|overview|performance|report|statistics|stats)\b/, /\b(organization|hospital|practice|clinic|company|business|full|complete|overall|daily|weekly|monthly|yearly)\b/), has(/^(daily|weekly|monthly|yearly) (report|summary)$/)), allowed: (user) => this.tools.can("get_organization_counts", user), answer: (context) => this.organizationSummary(context) },
      { name: "REVENUE", matches: has(/\b(revenue|income|earn\w*|collected|collections?|billing (report|performance|analysis)|how much .*(make|made))\b/), allowed: (user) => this.tools.can("get_revenue_report", user) || this.tools.can("get_my_revenue", user), answer: (context) => this.revenue(context) },
      { name: "PAYMENTS", matches: has(/\bpayments?\b/), allowed: this.tool("get_payments"), answer: (context) => this.payments(context) },
      { name: "CLAIMS", matches: has(/\bclaims?\b/), allowed: this.tool("get_claim_totals"), answer: (context) => this.claims(context) },

      // Doctors
      { name: "WRITE_NOTE", matches: has(/\b(write|draft|prepare|template|format|help)\b/, /\b(notes?|soap|documentation)\b/), allowed: is(UserRole.DOCTOR), answer: (context) => this.noteOutline(context) },
      { name: "DOCUMENTATION", matches: has(/\b(documentation|undocumented|unsigned|sign|signing|missing notes?|draft notes?|notes?|coders?|queries)\b/), allowed: (user) => this.tools.can("get_my_documentation_tasks", user), answer: (context) => this.documentation(context) },
      { name: "FOLLOW_UPS", matches: has(/\bfollowup\b/), allowed: this.tool("get_follow_ups"), answer: (context) => this.followUps(context) },
      { name: "CHART", matches: has(/\b(summary|summarize|chart|history|records?|encounters?|medicines?|medications?|allerg\w*|labs?|conditions?)\b/), allowed: this.tool("get_patient_chart"), answer: flow("CHART") },

      // Administrators and shared work
      { name: "ACTIVITY", matches: either(has(/\b(activity|audit|logins?|sign-?ins?|signed in|security)\b/), has(/\bwho\b/, /\b(logged|signed|changed|opened)\b/)), allowed: this.tool("get_audit_activity"), answer: (context) => this.activity(context) },
      { name: "SYSTEM", matches: has(/\b(system|server|database)\b/, /\b(status|health\w*|working|ok|running)\b/), allowed: this.tool("get_system_status"), answer: (context) => this.system(context) },
      { name: "USERS", matches: has(/\b(users?|staff|accounts?|locked|never signed|employees?|team)\b/), allowed: this.tool("list_users"), answer: (context) => this.users(context) },
      { name: "WORK", matches: either(has(/\b(my work|work list|to ?do|tasks?|first|urgent|priorit\w*)\b/), has(/\b(operational|problems?|issues?|bottlenecks?)\b/)), allowed: (user) => staff(user) && this.tools.can("get_my_work", user), answer: (context) => this.work(context) },
      { name: "VISIT_STATS", matches: either(has(/\b(statistics|stats|noshow|cancellations?|cancellation rate|performance|how many (appointments?|visits?))\b/), has(/\breport\b/, /\b(appointments?|visits?|schedule)\b/)), allowed: (user) => this.tools.can("get_operations_report", user) || this.tools.can("get_schedule", user), answer: (context) => this.visitStatistics(context) },
      { name: "SCHEDULE", matches: either(has(/\b(schedule|appointments?|visits?|calendar|checked in)\b/), has(/\b(patients?)\b/, /\b(today|tomorrow|week|month)\b/), has(/^(daily|weekly|monthly) (schedule|report)$/)), allowed: (user) => staff(user) && this.tools.can("get_schedule", user), answer: (context) => this.schedule(context) },
      { name: "FIND_PATIENT", matches: either(has(/\b(find|search|look up|show|get|details|phone|information)\b/, /\bpatient\b/), has(/^patient \S+/)), allowed: this.tool("find_patient"), answer: (context) => this.findPatient(context) },

      { name: "DOCTORS", matches: either(has(/\b(doctors?|specialists?|clinicians?)\b/), ({ text }) => Boolean(readSpecialty(text)) && /\b(have|any|find|show|list|who|is there)\b/.test(text)), allowed: this.tool("list_clinicians"), answer: (context) => this.doctors(context) },
      { name: "CONTACT", matches: either(has(/\b(address|contact|where)\b/, /\b(hospital|clinic|practice|you|it)\b/), has(/\b(hospital|clinic|practice)('s)? (phone|number|email)\b|\b(phone number|email)( of| for)? (the |this )?(hospital|clinic|practice)\b/)), allowed: this.tool("get_practice_contact"), answer: (context) => this.contact(context) },
    ];
  }

  private suggestions(user: AuthenticatedUser): string[] {
    switch (user.role) {
      case UserRole.PATIENT:
        return ["When is my next appointment?", "Book an appointment", "What do I owe?", "What are the symptoms of diabetes?"];
      case UserRole.DOCTOR:
        return ["What's on my schedule today?", "Which notes still need signing?", "Show my revenue this month", "Show my follow-ups"];
      case UserRole.BILLING_SPECIALIST:
        return ["Show all pending claims", "Find duplicate claims", "Show outstanding balances", "Generate this month's revenue report"];
      case UserRole.RECEPTIONIST:
        return ["Who is on today's schedule?", "Find open times tomorrow", "Register a new patient", "Which appointments aren't confirmed?"];
      default:
        return this.tools.can("get_organization_counts", user) ? ["Give me this month's hospital summary", "Generate this month's revenue report", "Show user activity this week", "What problems need attention?"] : ["What can you do?"];
    }
  }

  private abilities(user: AuthenticatedUser): string[] {
    const health = "Health information from MedlinePlus, FDA, NIH and WHO, with links";
    switch (user.role) {
      case UserRole.PATIENT:
        return ["Your appointments: see, book, move or cancel them", "Your bills, insurance, visit notes, medicines and shared lab results", "Doctors and open times", health];
      case UserRole.DOCTOR:
        return ["Your schedule, revenue and visit statistics", "Patient charts, unfinished notes, coder questions and follow-ups", "Booking visits on your schedule", "Note outlines and codes for you to review", health];
      case UserRole.BILLING_SPECIALIST:
        return ["Claim status, checks, possible duplicates and documents", "Denials, outstanding balances, payments and eligibility", "ICD-10-CM and HCPCS searches, and revenue reports", health];
      case UserRole.RECEPTIONIST:
        return ["The schedule, confirmations and open times", "Booking, moving, confirming or cancelling visits", "Finding and registering patients", "Insurance eligibility and follow-ups", health];
      default:
        return ["Hospital, claim, revenue and appointment reports", "Staff accounts, access and activity", "Problems that need attention, and system status", "Appointments and patient registration", health];
    }
  }

  /* ---------- Health information ---------- */

  /** Requests that need a doctor or pharmacist, not information. */
  private medicalLimit({ text, user }: Context): ((context: Context) => Promise<Answer>) | null {
    const medicine = /\b(medicines?|medications?|tablets?|pills?|insulin|antibiotics?|drugs?|dose|doses|inhaler)\b/;
    const changes = /\b(stop|start|skip|change|increase|reduce|lower|double|switch|quit|halve|restart|pause|continue)\b/;
    const asksSelf = /\b(should|can|could|may|do|must|is it (ok|okay|safe)|want|how)\b/;
    if (/\b(dose|dosage|doses)\b/.test(text) || (/\bhow (much|many|often)\b/.test(text) && /\b(take|give|use|mg|tablets?|pills?|insulin)\b/.test(text)) || /\b\d+ ?(mg|mcg|ml|units)\b/.test(text)) {
      return (context) => this.limited(context, "I can't give doses. Ask your doctor or pharmacist how much to take and how often. If someone may have taken too much, get emergency help now.");
    }
    if (changes.test(text) && asksSelf.test(text) && (medicine.test(text) || /\b(stop|start|skip|quit|switch|continue) (taking|using)\b/.test(text))) {
      return (context) => this.limited(context, "Don't start, stop or change a prescribed medicine because of anything you read here. Ask the doctor who prescribed it, or your pharmacist.");
    }
    if (user.role !== UserRole.PATIENT) return null;
    if (/\b(prescribe|prescription for)\b/.test(text) || /\b(what|which|any|give my?|suggest|recommend)\b.{0,25}\b(medicines?|medications?|tablets?|antibiotics?|drugs?)\b.{0,40}\b(take|for|should|help|need)\b/.test(text)) {
      return (context) => this.limited(context, "I can't prescribe or choose a medicine for you. A doctor needs to look at your symptoms, allergies and other medicines first.");
    }
    const aboutRecords = /\b(appointments?|bills?|balance|visits?|reports?|results?|labs?|insurance|payments?|statements?|records?|doctors?|followup|allerg\w*)\b/;
    if ((/\b(do i have|have i got|am i (sick|ill|diabetic|pregnant|infected|dying)|diagnose|what'?s wrong with (me|my)|is (it|this|my \w+) (serious|cancer|normal|dangerous))\b/.test(text) && !aboutRecords.test(text)) ||
      (/\b(i have|i've|i am having|i'm having|i feel|i'm feeling|i am feeling|i got|suffering|my .* (hurts?|aches?|is hurting|hai|ho raha|ho rahi))\b/.test(text) && HEALTH_WORDS.test(text) && !aboutRecords.test(text) && !/\b(book|cancel|reschedule)\b/.test(text))) {
      return (context) => this.limited(context, "I can't diagnose you or tell what's causing this. Please ask a doctor, and get care sooner if it's severe, getting worse or worrying you.");
    }
    return null;
  }

  /** The limit first, then general information if there is any, then the next step. */
  private async limited(context: Context, rule: string): Promise<Answer> {
    const answer = await this.healthAnswer(context, context.text, 34);
    const fromGuide = context.tools.includes("search_first_aid_guide");
    // For a symptom the first-aid guide covers, its advice is the point; the limit is said gently.
    const intro = fromGuide && /^I can't diagnose/.test(rule)
      ? "I can't diagnose you, but here's what usually helps, and when to get care:"
      : `**${rule}**\n\nHere's general information only:`;
    return {
      text: answer ? `${intro}\n\n${answer.text}` : `**${rule}**`,
      sources: answer?.sources,
      suggestions: context.user.role === UserRole.PATIENT ? ["Book an appointment", "How can I contact the hospital?"] : undefined,
    };
  }

  private async healthAnswer(context: Context, question: string, minimum = 0): Promise<Answer | null> {
    const [hit] = await this.knowledge.search(question, { limit: 1 });
    if (!hit || hit.score < minimum) return null;
    context.tools.push(GUIDE_KINDS.includes(hit.kind) ? "search_first_aid_guide" : "search_health_information");
    context.state.topic = hit.title;
    context.state.intent = undefined;
    if (GUIDE_KINDS.includes(hit.kind)) return this.guideAnswer(context, hit);
    return this.withLiveSources(context, question, hit);
  }

  /**
   * A topic from MedSync's first-aid guide, shown whole and word for word. No live lookup or AI
   * rewording, so nothing can delay it or leave a warning out.
   */
  private guideAnswer(context: Context, hit: KnowledgeHit): Answer {
    const urgent = /^## Call emergency services if$/m.test(hit.body);
    const local = context.timeZone === "Asia/Karachi"
      ? "In Pakistan, call Rescue 1122 or the Edhi ambulance on 115."
      : /^(America|US)\//.test(context.timeZone) ? "In the US, call 911." : "Call your local emergency number.";
    const notes = [
      urgent ? `**Emergency number:** ${local} If you're not sure how serious it is, treat it as serious.` : "",
      "If this is about a baby or child, someone pregnant, an older person or someone with a long-term condition, or it's getting worse, contact a doctor or pharmacist.",
      /\b(painkiller|antihistamine|fever reducer|medicines?|tablets?|cream|spray|laxative|antacid|decongestant|inhaler)\b/i.test(hit.body)
        ? "For medicines from a pharmacy, follow the dose on the packet or ask a pharmacist. MedBot never gives doses or prescribes."
        : "",
      "This is general first-aid information, not a diagnosis.",
    ].filter(Boolean);
    // The guide's rule: for a child, advise a doctor or pharmacist; if unsure, treat it as serious.
    const young = /\b(baby|babies|infant|newborn|toddler|child|children|kid|kids|son|daughter|bacha|bachay|bachi)\b/.test(context.text);
    const forAdults = young && /\badults?\b/i.test(hit.title)
      ? "**This topic is written for adults.** For a baby or child, contact a doctor or pharmacist. If they seem very unwell or you're not sure, get medical help now.\n\n"
      : "";
    return {
      text: `${forAdults}## ${hit.title}\n${hit.body}\n\n${notes.join("\n\n")}`,
      sources: hit.sources,
      suggestions: context.user.role === UserRole.PATIENT ? ["Book an appointment", "How can I contact the hospital?"] : undefined,
    };
  }

  /**
   * Adds today's official information to a saved article. Only the saved article's title is
   * sent to the sources, so a patient's words and details never leave MedSync.
   */
  private async withLiveSources(context: Context, question: string, hit: KnowledgeHit): Promise<Answer> {
    const kind = hit.kind === "DRUG" ? "DRUG" : hit.kind === "LAB" ? "LAB" : "TOPIC";
    const live = await this.sources.lookup([{ kind, name: hit.title }]);
    if (live.checked.length) context.tools.push("search_live_health_sources");
    // The newest official text replaces the saved copy when it's about the same thing.
    const fresh = live.documents.find((doc) => (doc.kind === "SUMMARY" || doc.kind === "LABEL") && doc.text && (doc.url === hit.sources[0]?.url || doc.title.toLowerCase() === hit.title.toLowerCase()));
    const body = fresh?.text ?? hit.body;
    const quoted = fresh ? this.knowledge.excerpt({ body, kind: hit.kind }, question) : hit.text;
    const references = (doc: LiveDocument) => ({ title: doc.published ? `${doc.title} (${doc.published})` : doc.title, url: doc.url, publisher: doc.publisher });
    const aha = AHA_LINKS.filter((link) => link.topics.test(hit.title)).map((link) => ({ title: link.title, url: link.url, publisher: "American Heart Association" }));
    const all: Source[] = [];
    for (const source of [...(fresh ? [references(fresh)] : []), ...hit.sources, ...aha, ...live.documents.filter((doc) => doc !== fresh && doc.kind !== "RESEARCH").map(references), ...live.documents.filter((doc) => doc.kind === "RESEARCH").map(references)]) {
      if (!all.some((row) => row.url === source.url)) all.push(source);
    }
    const answer = this.presentHealth({ ...hit, text: quoted }, context.user, all.slice(0, 8));
    const freshness = fresh ? "Checked with the official source just now." : live.checked.length ? "The live source didn't answer in time, so this is MedSync's saved copy." : "";
    if (live.documents.some((doc) => doc.kind === "RESEARCH")) answer.text += "\n\nThe PubMed links are research written for health professionals.";
    if (freshness) answer.text += `\n\n${freshness}`;

    // An optional summary in simple words, only from these sources and only if it can be checked.
    if (this.summaries.enabled({ isSandbox: context.isSandbox })) {
      const summary = await this.summaries.summarize(question, [{ title: hit.title, url: fresh?.url ?? hit.sources[0]?.url, text: body }].filter((row): row is { title: string; url: string; text: string } => Boolean(row.url)));
      if (summary) {
        context.tools.push("summarize_health_sources");
        answer.text = `## ${hit.title}\n${summary.text}\n\nThis summary was written by AI from the official source below. [1] is that source. Check it, and ask a doctor or pharmacist about your own situation.`;
      }
    }
    return answer;
  }

  private presentHealth(hit: KnowledgeHit, user: AuthenticatedUser, sources: Source[] = hit.sources): Answer {
    const note = hit.kind === "DRUG"
      ? "This is only part of one US label, with doses left out. Products in other countries can differ, and it may not list every risk. Open the full label below, and ask a doctor or pharmacist before you use it."
      : hit.kind === "LAB"
        ? "Normal ranges differ between labs. Only a doctor who knows the full history can say what a result means."
        : "This is general information, not a diagnosis. Ask a qualified health professional about your own situation.";
    return {
      text: `## ${hit.title}\n${hit.text}\n\n${note}`,
      sources,
      suggestions: hit.kind === "TOPIC" ? ["What are the symptoms?", "How is it treated?", "Can it be prevented?"] : hit.kind === "LAB" ? ["What do the results mean?"] : user.role === UserRole.PATIENT ? ["Book an appointment"] : undefined,
    };
  }

  private noSource(): Answer {
    return {
      text: "I couldn't find that in my trusted health sources, so I won't guess. Try the usual medical name, or ask a doctor or pharmacist. If it may be urgent, get medical help now.",
    };
  }

  /* ---------- Patients ---------- */

  private async myVisits(context: Context): Promise<Answer> {
    const past = /\b(past|previous|last|history|yesterday)\b/.test(context.text) && !/\bnext\b/.test(context.text);
    const result = await this.lookup(context, "get_my_appointments", { when: past ? "past" : "upcoming" });
    // Cancelled visits aren't coming up, but they belong in the history.
    const visits: Loose[] = result.appointments.filter((visit: Loose) => past || !["CANCELLED", "NO_SHOW", "COMPLETED"].includes(visit.status));
    if (!visits.length) return { text: past ? "You have no past appointments here." : "You have no upcoming appointments here.", suggestions: past ? undefined : ["Book an appointment"] };
    const line = (visit: Loose) => `**${visit.when}** with ${plain(visit.clinician)} (${plain(visit.specialty)}): ${words(visit.status)}`;
    if (!past && /\bnext\b/.test(context.text)) return { text: `Your next appointment is ${line(visits[0])}.`, suggestions: ["Reschedule my appointment", "Cancel my appointment"] };
    return {
      text: `${past ? "Your past appointments" : "Your upcoming appointments"}:\n${bullets(visits.map(line))}${past ? "" : `\n\nYou can move or cancel a visit online until ${PATIENT_CANCELLATION_NOTICE_HOURS} hours before it.`}`,
      suggestions: past ? ["What did my doctor write after my last visit?"] : ["Reschedule my appointment", "Cancel my appointment"],
    };
  }

  private async myBills(context: Context): Promise<Answer> {
    const bills = await this.lookup(context, "get_my_billing");
    const owed: Loose[] = bills.visits.filter((visit: Loose) => Number(visit.youOwe) > 0);
    const lines = [
      `Your balance for billed visits is **${context.money(bills.balance)}**.`,
      ...(owed.length ? ["", "What you owe for each visit:", bullets(owed.map((visit) => `${this.date(visit.serviceDate)}, ${plain(visit.provider)}: ${context.money(visit.youOwe)} (billed ${context.money(visit.billed)}, insurance paid ${context.money(visit.insurancePaid)})`), 8)] : []),
      ...(bills.payments.length ? ["", "Recent payments:", bullets(bills.payments.map((payment: Loose) => `${this.date(payment.paymentDate)}: ${context.money(payment.amount)}`), 5)] : []),
      ...(bills.statements.length ? ["", `You have ${plural(bills.statements.length, "recent statement")}. Open them on the Billing page.`] : []),
      "",
      "Consultation fees and other front desk purchases are separate. You'll find them on the Wallet page.",
    ];
    return { text: lines.join("\n"), suggestions: ["How can I contact the hospital?"] };
  }

  private async myInsurance(context: Context): Promise<Answer> {
    const policies: Loose[] = await this.lookup(context, "get_my_insurance");
    if (!policies.length) return { text: "There's no insurance on your record here. Ask the front desk to add it." };
    return {
      text: `Your insurance on record:\n${bullets(policies.map((policy) => `**${plain(policy.payerName)}**${policy.planName ? `, ${plain(policy.planName)}` : ""}${policy.isPrimary ? " (primary)" : ""}: eligibility ${words(policy.eligibilityStatus)}${policy.effectiveTo ? `, until ${this.date(policy.effectiveTo)}` : ""}`))}\n\nThis shows the last check the hospital recorded. Your insurer can tell you exactly what's covered.`,
    };
  }

  private async myNotes(context: Context): Promise<Answer> {
    const visits: Loose[] = await this.lookup(context, "get_my_visit_notes");
    if (!visits.length) return { text: "There are no signed visit notes on your record yet." };
    const shown = /\b(history|all|past visits)\b/.test(context.text) ? visits.slice(0, 5) : visits.slice(0, 1);
    return {
      text: `${shown.map((visit) => [
        `## ${visit.when}, ${plain(visit.clinician)}`,
        ...(visit.reasonForVisit ? [`- **Reason:** ${plain(visit.reasonForVisit)}`] : []),
        ...(visit.assessment ? [`- **Assessment:** ${plain(visit.assessment)}`] : []),
        ...(visit.plan ? [`- **Plan:** ${plain(visit.plan)}`] : []),
      ].join("\n")).join("\n\n")}\n\nThis is what your doctor wrote. Contact the hospital if anything isn't clear.`,
      suggestions: visits.length > 1 ? ["Show all my visit notes"] : undefined,
    };
  }

  private async myRecord(context: Context): Promise<Answer> {
    const { text } = context;
    const record = await this.lookup(context, "get_my_health_record");
    const items = (kind: string): string[] => record.items
      .filter((item: Loose) => item?.kind === kind && item.status !== "INACTIVE")
      .map((item: Loose) => `${plain(item.name)}${item.status === "ACTIVE" ? "" : ` (${words(item.status)})`}`);
    const typed = (value: string | null) => (value?.trim() ? [plain(value)] : []);
    const sections: Array<[RegExp, string, string[]]> = [
      [/\ballerg/, "Allergies", [...items("ALLERGY"), ...typed(record.allergies)]],
      [/\bmedic(ine|ation)/, "Medicines", [...items("MEDICATION"), ...typed(record.medications)]],
      [/\b(conditions?|history)\b/, "Conditions and history", [...items("PROBLEM"), ...typed(record.medicalHistory)]],
      [/\bvaccin/, "Vaccines", items("IMMUNIZATION")],
    ];
    const labsWanted = /\b(labs?|results?|reports?)\b/.test(text);
    const wanted = sections.filter(([pattern]) => pattern.test(text));
    const shown = wanted.length ? wanted : labsWanted ? [] : sections;
    const parts = shown.map(([, title, rows]) => `## ${title}\n${rows.length ? bullets(rows) : "None recorded here."}`);

    let sources: Source[] | undefined;
    if (labsWanted || (!wanted.length && !labsWanted)) {
      const labs: Loose[] = record.labs.filter((lab: Loose) => Array.isArray(lab?.results));
      const rows = labs.flatMap((lab) => lab.results.filter((result: Loose) => result?.name).map((result: Loose) =>
        `${plain(result.name)}: **${plain(result.value)}${result.unit ? ` ${plain(result.unit)}` : ""}**${result.range ? ` (lab's range: ${plain(result.range)})` : ""}${result.flag && result.flag !== "NORMAL" ? `, marked ${words(result.flag)} by the lab` : ""}${lab.resultedAt ? `, ${this.date(lab.resultedAt)}` : ""}`));
      parts.push(`## Lab results shared with you\n${rows.length ? bullets(rows) : "None have been shared yet."}`);
      const first = labs.flatMap((lab) => lab.results).find((result: Loose) => result?.name && (!/\b(explain|mean)/.test(text) || text.includes(String(result.name).toLowerCase()) || labs.length === 1));
      if (labsWanted && first && /\b(explain|mean\w*|understand|about)\b/.test(text)) {
        const [hit] = await this.knowledge.search(String(first.name), { kinds: ["LAB"], limit: 1 });
        if (hit) {
          context.tools.push("search_health_information");
          context.state.topic = hit.title;
          sources = hit.sources;
          parts.push(`## About this test: ${hit.title}\n${hit.text.replace(/^## /gm, "")}`);
        }
      }
      if (rows.length) parts.push("A result outside the range doesn't always mean there's a problem. Ask your doctor what your results mean for you.");
    }
    parts.push("If anything is missing or wrong, tell the hospital. Don't change a medicine without asking your doctor.");
    return { text: parts.join("\n\n"), sources, suggestions: labsWanted ? ["Explain my lab results", "Book an appointment"] : ["Show my lab results"] };
  }

  /* ---------- Everyone: doctors, open times and contact ---------- */

  private async doctors(context: Context): Promise<Answer> {
    const all: Loose[] = await this.lookup(context, "list_clinicians");
    const specialty = readSpecialty(context.text);
    const found = specialty ? all.filter((doctor) => specialty.matches(doctor.specialty)) : all;
    if (!found.length) return { text: this.noDoctor(all, specialty?.name), suggestions: ["Show all doctors"] };
    return {
      text: `Doctors taking appointments${specialty ? ` (${specialty.name})` : ""}:\n${bullets(found.map((doctor) => `**${plain(doctor.fullName)}**: ${plain(doctor.specialty)}${doctor.location ? `, ${plain(doctor.location)}` : ""}`), 20)}`,
      suggestions: ["Find open times tomorrow", ...(this.actions.allowed("BOOK", context.user) ? ["Book an appointment"] : [])],
    };
  }

  private noDoctor(all: Array<{ specialty: string }>, specialty?: string) {
    const offered = [...new Set(all.map((doctor) => plain(doctor.specialty)))];
    if (!offered.length) return "No doctor is taking appointments right now. Please contact the hospital.";
    return `No ${specialty ? `${specialty} ` : ""}doctor is taking appointments here. Available: ${offered.join(", ")}.`;
  }

  private async openTimes(context: Context): Promise<Answer> {
    const all: Loose[] = await this.lookup(context, "list_clinicians");
    const date = readDate(context.text, context.today) ?? context.today;
    if (date < context.today) return { text: "That date has passed. Choose today or a later day." };
    const specialty = readSpecialty(context.text);
    const named = this.namedDoctors(all, context.text);
    const chosen = named.length ? named : specialty ? all.filter((doctor) => specialty.matches(doctor.specialty)) : all;
    if (!chosen.length) return { text: this.noDoctor(all, specialty?.name) };
    const rows = await this.slotsFor(context, chosen, date);
    return {
      text: `Open times on **${dayText(date)}**:\n${bullets(rows.map(({ doctor, slots, reason }) => `**${plain(doctor.fullName)}** (${plain(doctor.specialty)}): ${slots.length ? `${slots.slice(0, 8).map((slot) => clockText(slot.time)).join(", ")}${slots.length > 8 ? ` and ${slots.length - 8} more` : ""}` : reason ?? "no open times"}`))}${chosen.length > rows.length ? `\n\nThese are the first ${rows.length} doctors. Name a doctor or speciality to see others.` : ""}`,
      suggestions: this.actions.allowed("BOOK", context.user) ? ["Book an appointment", "Find open times tomorrow"] : ["Find open times tomorrow"],
    };
  }

  private async slotsFor(context: Context, doctors: Array<{ id: string; fullName: string; specialty: string }>, date: string, visitType?: string) {
    context.tools.push("find_open_slots");
    return Promise.all(
      doctors.slice(0, 8).map(async (doctor) => {
        const { slots, unavailableReason } = await this.providers.availability(doctor.id, date, context.user, visitType);
        return { doctor, slots, reason: unavailableReason };
      }),
    );
  }

  private namedDoctors<T extends { fullName: string }>(all: T[], text: string): T[] {
    const typed = ` ${text} `;
    const parts = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, " ").split(/\s+/).filter((word) => word.length > 2 && !["doctor", "prof", "the"].includes(word));
    const full = all.filter((doctor) => parts(doctor.fullName).length > 1 && parts(doctor.fullName).every((word) => typed.includes(` ${word} `)));
    if (full.length) return full;
    const after = /\b(?:doctor|with) ([\p{L}'-]{3,})(?: ([\p{L}'-]{3,}))?/u.exec(text);
    const given = after ? [after[1], after[2]].filter(Boolean) : [];
    return given.length ? all.filter((doctor) => parts(doctor.fullName).some((word) => given.includes(word))) : [];
  }

  private async contact(context: Context): Promise<Answer> {
    const practice = await this.lookup(context, "get_practice_contact");
    const address = [practice.streetAddress, practice.city, practice.region, practice.postalCode].filter(Boolean).map(plain).join(", ");
    return {
      text: `## ${plain(practice.name)}\n${bullets([
        `Phone: ${plain(practice.phone) || "not listed"}`,
        `Email: ${plain(practice.contactEmail) || "not listed"}`,
        `Address: ${address || "not listed"}`,
      ])}`,
    };
  }

  /* ---------- Schedules and patients ---------- */

  private async schedule(context: Context): Promise<Answer> {
    const period = this.period(context, "today");
    const result = await this.lookup(context, "get_schedule", this.within31(period));
    let visits: Loose[] = result.appointments;
    const notIn = /\b(hasn't|haven't|not|yet to)\b.*\bcheck(ed)? ?in\b/.test(context.text);
    if (notIn) visits = visits.filter((visit) => WAITING.includes(visit.status));
    const title = period.from === period.to ? dayText(period.from) : `${dayText(period.from)} to ${dayText(this.within31(period).to)}`;
    if (!visits.length) return { text: notIn ? `Everyone booked for ${title} has checked in, or there are no visits waiting.` : `There are no appointments for ${title}.` };
    const one = period.from === period.to;
    return {
      text: [
        `## ${title}`,
        `${plural(result.total, "appointment")}: ${this.statusCounts(result.counts)}.${result.limited ? " This list stops at 500." : ""}`,
        "",
        bullets(visits.map((visit) => `**${one ? this.clock(visit.startsAt, context) : this.when(visit.startsAt, context)}**: ${plain(visit.patient)}${context.user.role === UserRole.DOCTOR ? "" : ` with ${plain(visit.clinician)}`} (${words(visit.status)})`), 25),
      ].join("\n"),
      suggestions: ["Show this week's schedule", "Appointment statistics this month"],
    };
  }

  private async unconfirmed(context: Context): Promise<Answer> {
    const named = readPeriod(context.text, context.today);
    const period = named ?? { from: context.today, to: addDays(context.today, 7), label: "the next 7 days" };
    const result = await this.lookup(context, "get_schedule", this.within31(period));
    const now = Date.now();
    const waiting = result.appointments.filter((visit: Loose) => visit.status === AppointmentStatus.SCHEDULED && new Date(visit.startsAt).getTime() > now);
    const confirmed = result.appointments.filter((visit: Loose) => visit.status === AppointmentStatus.CONFIRMED).length;
    return {
      text: waiting.length
        ? `${plural(waiting.length, "appointment")} not confirmed for ${period.label}, and ${confirmed} confirmed:\n${bullets(waiting.map((visit: Loose) => `**${this.when(visit.startsAt, context)}**: ${plain(visit.patient)} with ${plain(visit.clinician)}`), 25)}`
        : `No appointments are waiting to be confirmed for ${period.label}. ${confirmed} confirmed.`,
      suggestions: waiting.length && this.actions.allowed("CONFIRM_VISIT", context.user) ? [`Confirm the appointment for ${plain(waiting[0].patient)}`] : undefined,
    };
  }

  private async visitStatistics(context: Context): Promise<Answer> {
    // The whole period, so appointments still to come are counted too.
    const period = this.period(context, "this month");
    if (!this.tools.can("get_operations_report", context.user)) {
      const result = await this.lookup(context, "get_schedule", this.within31(period));
      return { text: `## Appointments, ${period.label}\n${plural(result.total, "appointment")}${result.total ? `: ${this.statusCounts(result.counts)}` : ""}.`, suggestions: ["Who is on today's schedule?"] };
    }
    const report = await this.lookup(context, "get_operations_report", { from: period.from, to: period.to });
    return { text: `## Appointments, ${period.label}\n${this.visitLines(report)}`, suggestions: ["And last month?", "And this year?"] };
  }

  private visitLines(report: Loose): string {
    const totals = report.totals;
    const rate = (value: unknown) => (value === null || value === undefined ? "not enough data" : `${value}%`);
    return bullets([
      `Booked: ${totals.booked}`,
      `Cancelled: ${totals.cancelled} (${rate(totals.cancellationRate)})`,
      `Missed without cancelling: ${totals.noShows} (${rate(totals.noShowRate)})`,
      `Checked in: ${totals.checkedIn}`,
      ...(totals.averageWaitMinutes === null || totals.averageWaitMinutes === undefined ? [] : [`Average wait: ${totals.averageWaitMinutes} minutes`]),
    ]);
  }

  private async findPatient(context: Context): Promise<Answer> {
    const query = this.patientQuery(context);
    if (!query) return { text: "Which patient? Type their name, phone number or date of birth (YYYY-MM-DD). For example: find patient Ali Khan." };
    const { matches } = await this.lookup(context, "find_patient", { query });
    if (!matches.length) return { text: `No patient matches "${plain(query)}".`, suggestions: this.actions.allowed("REGISTER_PATIENT", context.user) ? ["Register a new patient"] : undefined };
    if (matches.length === 1) context.state.patient = { id: matches[0].patientId, label: matches[0].name };
    return {
      text: matches.map((patient: Loose) => `## ${plain(patient.name)}\n${bullets([
        `Date of birth: ${patient.dateOfBirth ?? "not recorded"}`,
        `Phone: ${plain(patient.phone) || "not recorded"}`,
        `Email: ${plain(patient.email) || "not recorded"}`,
        `Insurance: ${patient.primaryInsurance ? `${plain(patient.primaryInsurance.payerName)} (${words(patient.primaryInsurance.eligibilityStatus)})` : "none recorded"}`,
        `Next appointment: ${patient.nextAppointment ? `${patient.nextAppointment.when} with ${plain(patient.nextAppointment.clinician)}` : "none"}`,
      ])}`).join("\n\n"),
    };
  }

  private async followUps(context: Context): Promise<Answer> {
    const rows: Loose[] = (await this.lookup(context, "get_follow_ups")).filter((row: Loose) => row?.patient);
    if (!rows.length) return { text: "There are no open follow-ups." };
    return {
      text: `${plural(rows.length, "open follow-up")}:\n${bullets(rows.map((row) => `**${row.dueDate}**${row.overdue ? " (overdue)" : ""}: ${plain(row.patient.firstName)} ${plain(row.patient.lastName)}, ${plain(row.reason)}${context.user.role === UserRole.DOCTOR ? "" : ` (${plain(row.provider.fullName)})`}`), 30)}`,
    };
  }

  /* ---------- Doctors ---------- */

  private async documentation(context: Context): Promise<Answer> {
    const tasks = await this.lookup(context, "get_my_documentation_tasks");
    const section = (title: string, rows: string[]) => `## ${title}: ${rows.length}\n${rows.length ? bullets(rows) : "None."}`;
    return {
      text: [
        section("Visits without a note", tasks.visitsWithoutNotes.map((row: Loose) => `${row.when}: ${plain(row.patient)}`)),
        section("Draft notes to sign", tasks.unsignedDrafts.map((row: Loose) => `${row.when}: ${plain(row.patient)}${row.late ? " (late)" : ""}`)),
        section("Coder questions", tasks.openCoderQuestions.map((row: Loose) => `${plain(row.patient)}: ${plain(row.question)}`)),
      ].join("\n\n"),
      suggestions: ["Help me write a SOAP note", "Show my follow-ups"],
    };
  }

  private async chart(context: Context, patient: Option): Promise<Answer> {
    const [chart, health] = [
      await this.lookup(context, "get_patient_chart", { patientId: patient.id }),
      await this.lookup(context, "get_patient_health", { patientId: patient.id }),
    ];
    context.state.patient = patient;
    const items = (kind: string): string[] => health.items.filter((item: Loose) => item?.kind === kind && item.status === "ACTIVE").map((item: Loose) => plain(item.name));
    const typed = (value: unknown) => (typeof value === "string" && value.trim() ? [plain(value)] : []);
    const list = (rows: string[]) => rows.join("; ") || "none recorded here";
    const visits: Loose[] = chart.recentVisits.filter((visit: Loose) => visit?.when);
    const parts = [
      `## ${plain(patient.label)}`,
      bullets([
        `**Allergies:** ${list([...items("ALLERGY"), ...typed(chart.allergies)])}`,
        `**Medicines:** ${list([...items("MEDICATION"), ...typed(chart.medications)])}`,
        `**Conditions and history:** ${list([...items("PROBLEM"), ...typed(chart.medicalHistory)])}`,
      ]),
      "",
      "## Recent visits",
      visits.length ? bullets(visits.map((visit) => `${visit.when}, ${plain(visit.clinician)}: ${plain(visit.reasonForVisit) || "no reason recorded"} (${words(visit.status)})`)) : "None recorded.",
    ];
    const signed = visits.find((visit) => visit.encounterId && visit.status !== "OPEN");
    if (signed && /\b(encounters?|visits?|notes?|last|latest)\b/.test(context.text)) {
      const note = await this.lookup(context, "get_visit_note", { encounterId: signed.encounterId });
      parts.push("", `## Latest signed note, ${signed.when}`, bullets([
        `**Assessment:** ${plain(note.assessment).slice(0, 900) || "not recorded"}`,
        `**Plan:** ${plain(note.plan).slice(0, 900) || "not recorded"}`,
      ]));
    }
    const labs = health.labs.filter((lab: Loose) => lab?.tests);
    if (labs.length) {
      parts.push("", "## Recent lab orders", bullets(labs.map((lab: Loose) => `${this.date(lab.createdAt)}: ${[lab.tests].flat().map(plain).join(", ")} (${words(lab.status)})`)));
    }
    parts.push("", "This lists only what's recorded here, word for word. Please check the full chart before making clinical decisions.");
    return { text: parts.join("\n"), suggestions: ["Help me write a SOAP note", "Create a follow-up in 2 weeks"] };
  }

  private async noteOutline(context: Context): Promise<Answer> {
    const { patient } = context.state;
    const facts = patient ? `\n\nPatient: **${plain(patient.label)}**. Ask for their chart summary to see recorded allergies, medicines and earlier visits.` : "";
    return {
      text: [
        "## SOAP note outline",
        "Replace each question with what you found. I haven't added any findings, diagnoses or treatment.",
        "## Subjective",
        bullets(["Main problem, in the patient's words:", "When it started, where, how severe, and what makes it better or worse:", "Related symptoms, including important ones the patient doesn't have:", "Medicines and allergies you confirmed today:"]),
        "## Objective",
        bullets(["Vital signs:", "Examination:", "Results you reviewed:"]),
        "## Assessment",
        bullets(["Each problem, its status and the evidence for it:"]),
        "## Plan",
        bullets(["Tests, treatment and referrals:", "What you told the patient, and when to get urgent care:", "Follow-up date:"]),
        `You must review, edit and sign the note yourself.${facts}`,
      ].join("\n"),
      suggestions: ["Which notes still need signing?"],
    };
  }

  /* ---------- Billing ---------- */

  private async claims(context: Context): Promise<Answer> {
    const { text } = context;
    const totals: Array<{ status: ClaimStatus; claims: number; billed: string }> = await this.lookup(context, "get_claim_totals");
    const groups: Array<[RegExp, string, ClaimStatus[]]> = [
      [/\b(fix\w*|failing|failed|errors?|validation|missing|problems?|incorrect)\b/, "Claims that need fixing", ["VALIDATION_FAILED"]],
      [/\b(review|approval)\b/, "Claims ready for review", ["READY_FOR_REVIEW"]],
      [/\bapproved\b/, "Approved claims, not submitted yet", ["APPROVED"]],
      [/\bdraft\b/, "Draft claims", ["DRAFT"]],
      [/\brejected\b/, "Rejected claims", ["REJECTED"]],
      [/\b(partially|partly) paid\b/, "Partly paid claims", ["PARTIALLY_PAID"]],
      [/\bpaid\b(?!.*\bunpaid\b)/, "Paid claims", ["PAID"]],
      [/\bsubmitted\b/, "Submitted claims", ["SUBMITTED", "ACKNOWLEDGED", "IN_ADJUDICATION"]],
      [/\b(pending|open|waiting|not paid|unpaid)\b/, "Pending claims", ["DRAFT", "VALIDATION_FAILED", "READY_FOR_REVIEW", "APPROVED", "SUBMITTED", "ACKNOWLEDGED", "IN_ADJUDICATION"]],
    ];
    const group = groups.find(([pattern]) => pattern.test(text));
    const shown = totals.filter((row) => !group || group[2].includes(row.status));
    const count = shown.reduce((sum, row) => sum + row.claims, 0);
    const billed = shown.reduce((sum, row) => sum.plus(row.billed), new Prisma.Decimal(0));
    const suggestions = this.tools.can("find_duplicate_claims", context.user) ? ["Which claims need fixing?", "Find duplicate claims", "Check claim documents"] : ["Show all pending claims"];
    if (!count) return { text: group ? `${group[1]}: none.` : "There are no claims yet.", suggestions };
    const lines = [`## ${group?.[1] ?? "Claims"}: ${count}`, `Total billed: **${context.money(billed)}**`, "", bullets(shown.map((row) => `${sentence(row.status)}: ${row.claims} (${context.money(row.billed)})`))];
    if (group) {
      // Each status is asked for separately, so a big one can't hide another.
      const rows: Loose[] = [];
      for (const row of shown) {
        if (rows.length >= 20) break;
        rows.push(...(await this.lookup(context, "find_claims", { status: row.status })).filter((claim: Loose) => claim?.claimNumber));
      }
      const listed = rows.slice(0, 20);
      lines.push("", bullets(listed.map((claim) => `**${plain(claim.claimNumber)}**: ${plain(claim.patient)}, ${plain(claim.payerName)}, ${context.money(claim.billedAmount)}, ${words(claim.status)}${claim.errorCount ? `, ${plural(claim.errorCount, "error")}` : ""}`), 20));
      if (count > listed.length) lines.push("", `Showing ${listed.length} of ${count}. See the rest on the Claims page.`);
    }
    return { text: lines.join("\n"), suggestions };
  }

  private async claim(context: Context, claimNumber: string): Promise<Answer> {
    const claim = await this.lookup(context, "get_claim", { claimNumber });
    context.state.claim = claim.claimNumber;
    const issues: Loose[] = claim.issues.filter((issue: Loose) => issue?.message);
    return {
      text: [
        `## Claim ${plain(claim.claimNumber)}`,
        bullets([
          `Status: **${words(claim.status)}**`,
          `Patient: ${plain(claim.patient?.firstName)} ${plain(claim.patient?.lastName)}`,
          `Payer: ${plain(claim.payerName)}`,
          `Date of service: ${this.date(claim.serviceDate)}`,
          `Billed: ${context.money(claim.billedAmount)}`,
          `Payer paid: ${context.money(claim.financials.payerPaid)}. Payer still owes: ${context.money(claim.financials.insuranceBalance)}`,
          `Patient owes: ${context.money(claim.financials.patientBalance)}`,
        ]),
        "",
        claim.validatedAt ? `Last checked ${this.when(claim.validatedAt, context)}: ${issues.length ? "" : "no problems found."}` : "This claim hasn't been checked yet.",
        ...(issues.length ? [bullets(issues.map((issue) => `**${sentence(issue.level)}:** ${plain(issue.message)}`))] : []),
        "",
        "A qualified biller must review and approve it before it's sent. I can't promise that the payer will accept it.",
      ].join("\n"),
      suggestions: this.actions.allowed("CHECK_CLAIM", context.user) ? [`Check claim ${claim.claimNumber}`] : undefined,
    };
  }

  private async checkClaim(context: Context): Promise<Answer> {
    const claimNumber = this.claimNumber(context.raw) ?? context.state.claim!;
    const claim = await this.lookup(context, "get_claim", { claimNumber });
    context.state.claim = claim.claimNumber;
    if (!["DRAFT", "VALIDATION_FAILED", "READY_FOR_REVIEW", "APPROVED", "REJECTED", "CORRECTED"].includes(claim.status)) return this.claim(context, claimNumber);
    const actionId = await this.actions.propose("CHECK_CLAIM", { claimId: claim.id }, {
      title: "Check this claim?",
      confirm: "Check claim",
      rows: [
        { label: "Claim", value: claim.claimNumber },
        { label: "Patient", value: `${claim.patient?.firstName ?? ""} ${claim.patient?.lastName ?? ""}`.trim() },
        { label: "Current status", value: sentence(claim.status) },
      ],
      note: "This checks required fields, codes, possible duplicates, your hospital's rules and past denials. It can change the claim's status, and an approved claim will need approval again. It doesn't submit the claim.",
    }, context.conversationId, context.user);
    return { text: "Please confirm this check:", actionId };
  }

  private async duplicates(context: Context): Promise<Answer> {
    const result = await this.lookup(context, "find_duplicate_claims");
    const scope = `I checked ${plural(result.checked, "open claim")} from the last two years${result.checked >= 5000 ? " (the newest 5,000)" : ""}. Closed and secondary claims weren't included.`;
    if (!result.total) return { text: `No possible duplicates were found. ${scope}` };
    return {
      text: `${plural(result.total, "possible duplicate")}:\n${bullets(result.groups.map((group: Loose) => `**${plain(group.patient)}**, ${group.date}, code ${plain(group.code)}: ${group.claims.map((claim: Loose) => `${plain(claim.claimNumber)} (${words(claim.status)})`).join(", ")}`))}${result.total > result.groups.length ? `\n\nShowing ${result.groups.length} of ${result.total}.` : ""}\n\n${scope} Some may be correct, such as a service that was repeated on the same day. A biller needs to review each one.`,
    };
  }

  private async claimDocuments(context: Context): Promise<Answer> {
    const result = await this.lookup(context, "check_claim_documents");
    const claims: Loose[] = result.claims.filter((claim: Loose) => claim?.claimNumber);
    const noNote = claims.filter((claim) => claim.note !== "SIGNED");
    const noFiles = claims.filter((claim) => claim.attachments === 0);
    return {
      text: [
        `I checked ${plural(result.checked, "claim")} not submitted yet${result.checked >= 200 ? " (the 200 changed most recently)" : ""}.`,
        "",
        `## No signed visit note: ${noNote.length}`,
        noNote.length ? bullets(noNote.map((claim) => `**${plain(claim.claimNumber)}**: ${plain(claim.patient)} (${claim.note === "NONE" ? "no linked note" : "note not signed"})`)) : "None.",
        "",
        `## No attached files: ${noFiles.length}`,
        noFiles.length ? bullets(noFiles.map((claim) => `**${plain(claim.claimNumber)}**: ${plain(claim.patient)}`), 10) : "None.",
        "",
        "Many claims don't need files. Check each payer's rules, because I can't tell which files it wants.",
      ].join("\n"),
    };
  }

  private codesIn(raw: string): string[] {
    const found = raw.toUpperCase().match(/\b([A-Z]\d[0-9A-Z](?:\.[0-9A-Z]{1,4}|[0-9A-Z]{1,4})?|\d{5}|\d{4}[FTU])\b/g) ?? [];
    return [...new Set(found)].slice(0, 20);
  }

  private async codes(context: Context): Promise<Answer> {
    const codes = this.codesIn(context.raw);
    const reminder = "A qualified coder or biller must check these against the signed note.";
    if (codes.length) {
      const rows: Loose[] = await this.lookup(context, "check_codes", { codes });
      return { text: `${bullets(rows.map((row) => `**${plain(row.code)}**${row.description ? `, ${plain(row.description)}` : ""}: ${plain(row.result)}`), 20)}\n\n${reminder}` };
    }
    if (/\bcpt\b/.test(context.text)) {
      return { text: "I can check a CPT code's format, but I can't search for CPT codes or descriptions, because the American Medical Association licenses them. Use your licensed CPT reference. I can search ICD-10-CM and HCPCS codes." };
    }
    const hcpcs = /\bhcpcs\b/.test(context.text);
    const query = context.text.replace(/\b(icd\w*(-?10)?(-?cm)?|10|cm|hcpcs|codes?|find|search|show|look up|suggest|what|which|is|are|the|an?|for|me|my|of|please|help|with|give|diagnosis|correct|right)\b/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!query) return { text: `What's the ${hcpcs ? "item or service" : "diagnosis"}? For example: ${hcpcs ? "HCPCS code for a wheelchair" : "ICD-10 code for type 2 diabetes with neuropathy"}.` };
    const result = await this.lookup(context, "search_codes", { system: hcpcs ? "HCPCS" : "ICD10CM", query });
    const loaded = Array.isArray(result.codeSetVersions) ? result.codeSetVersions.length > 0 : true;
    if (!result.matches.length) {
      return { text: loaded ? `No ${hcpcs ? "HCPCS" : "ICD-10-CM"} code in the loaded list matches "${plain(query)}". Try fewer or different words. I won't guess a code.` : "The code lists haven't been loaded on this server yet, so I can't search them." };
    }
    return { text: `${hcpcs ? "HCPCS" : "ICD-10-CM"} codes matching "${plain(query)}":\n${bullets(result.matches.map((row: Loose) => `**${plain(row.code)}**: ${plain(row.description)}${row.terminated ? " (no longer valid)" : row.billable ? "" : " (not billable: choose a more specific code)"}`))}\n\n${reminder}` };
  }

  private async denials(context: Context): Promise<Answer> {
    const named = readPeriod(context.text, context.today);
    const period = named ? this.upToToday(named, context) : { from: addDays(context.today, -365), to: context.today, label: "the last 12 months" };
    const report = await this.lookup(context, "get_denial_insights", { from: period.from, to: period.to });
    const rate = report.claims.rate;
    const rateText = typeof rate === "number" ? `${(rate * 100).toFixed(1)}%` : "not enough data";
    const lines = [
      `## Denials, ${period.label}`,
      bullets([
        `Claims denied: ${report.claims.denied} of ${report.claims.submitted} submitted (${rateText})`,
        `Amount denied: ${context.money(report.denials.amount)}`,
        `Still open: ${report.openAtRisk.count}, worth ${context.money(report.openAtRisk.amount)}`,
        `Appeals past their deadline: ${report.openAtRisk.appealsOverdue}`,
      ]),
      "",
      "## Main reasons",
      report.byCategory.filter((row: Loose) => row?.label).length ? bullets(report.byCategory.filter((row: Loose) => row?.label).map((row: Loose) => `${plain(row.label)}: ${row.count} (${context.money(row.amount)})`), 8) : "None.",
    ];
    if (this.tools.can("list_denials", context.user)) {
      const open = (await this.lookup(context, "list_denials", { state: "open" })).denials.filter((row: Loose) => row?.claim);
      if (open.length) lines.push("", "## Open now", bullets(open.map((row: Loose) => `**${plain(row.claim.claimNumber)}**: ${plain(row.reasonCode) || "no code"}, ${plain(row.payerReason)}${row.appealDueAt ? `, appeal by ${this.date(row.appealDueAt)}` : ""}`), 10));
    }
    return { text: lines.join("\n"), suggestions: ["Show outstanding balances", "And last month?"] };
  }

  private async eligibility(context: Context): Promise<Answer> {
    const rows: Loose[] = (await this.lookup(context, "get_eligibility")).filter((row: Loose) => row?.patient);
    const query = this.patientQuery(context)?.toLowerCase();
    const matching = query ? rows.filter((row) => query.split(" ").every((word) => `${row.patient.firstName} ${row.patient.lastName}`.toLowerCase().includes(word))) : rows.filter((row) => row.due);
    const note = "This shows checks saved in MedSync. I can't contact an insurer. Verify with the insurer, then save the result on the Eligibility page.";
    if (!matching.length) return { text: `${query ? "I couldn't find that patient in the first 200 on the eligibility list." : "No eligibility checks are due in the first 200 patients."}\n\n${note}` };
    return {
      text: `${query ? "Insurance eligibility" : `${plural(matching.length, "patient")} due for a check (from the first 200)`}:\n${bullets(matching.map((row) => `**${plain(row.patient.firstName)} ${plain(row.patient.lastName)}**: ${row.policy ? `${plain(row.policy.payerName)}, ${words(row.policy.eligibilityStatus)}` : "no insurance recorded"}${row.lastCheck ? `, checked ${this.date(row.lastCheck.checkedAt)}` : ", never checked"}${row.nextAppointment ? `, next visit ${this.when(row.nextAppointment.startsAt, context)}` : ""}`), 20)}\n\n${note}`,
    };
  }

  private async outstanding(context: Context): Promise<Answer> {
    const report = await this.lookup(context, "get_receivables");
    const payers = report.insurance.byPayer.filter((row: Loose) => row?.payerName);
    return {
      text: [
        "## Outstanding claim balances",
        bullets([`Insurance owes: **${context.money(report.insurance.total)}**`, `Patients owe: **${context.money(report.patient.total)}**`]),
        "",
        "## Insurance, by age",
        bullets(report.insurance.buckets.map((row: Loose) => `${plain(row.key)} days: ${context.money(row.amount)}`)),
        ...(payers.length ? ["", "## By payer", bullets(payers.map((row: Loose) => `${plain(row.payerName)}: ${context.money(row.total)} (${plural(row.claims, "claim")})`), 10)] : []),
        "",
        "Unpaid front desk sales aren't included.",
      ].join("\n"),
      suggestions: ["Analyze denials", "Compare payer performance"],
    };
  }

  private async payments(context: Context): Promise<Answer> {
    const period = this.upToToday(this.period(context, "this month"), context);
    const report = await this.lookup(context, "get_payments", { from: period.from, to: period.to });
    return {
      text: `## Payments, ${period.label}\n${report.byStatus.length ? bullets(report.byStatus.map((row: Loose) => `${sentence(row.status)}: ${row.payments} (${context.money(row.amount)})`)) : "None."}${report.latest.length ? `\n\n## Latest\n${bullets(report.latest.map((row: Loose) => `${row.paymentDate}: ${context.money(row.amount)} from ${plain(row.payerName)} (${words(row.status)})`))}` : ""}\n\nFront desk sales aren't included.`,
      suggestions: ["And last month?", "Show outstanding balances"],
    };
  }

  private async payers(context: Context): Promise<Answer> {
    const named = readPeriod(context.text, context.today);
    const period = named ? this.upToToday(named, context) : { from: addDays(context.today, -89), to: context.today, label: "the last 90 days" };
    const report = await this.lookup(context, "get_payer_scorecard", { from: period.from, to: period.to });
    const rows: Loose[] = report.payers.filter((row: Loose) => row?.payerName);
    const rate = (value: unknown) => (value === null || value === undefined ? "not enough data" : `${value}%`);
    return { text: `## Payer performance, ${period.label}\n${rows.length ? bullets(rows.map((row) => `**${plain(row.payerName)}**: ${plural(row.claimsSubmitted, "claim")}, first-try acceptance ${rate(row.firstPassRate)}, denials ${rate(row.denialRate)}, average days to pay ${row.averageDaysToPay ?? "not enough data"}, still owes ${context.money(row.outstanding)}`)) : "No claims were submitted."}` };
  }

  private async revenue(context: Context): Promise<Answer> {
    const period = this.upToToday(this.period(context, "this month"), context);
    const range = { from: period.from, to: period.to };
    const suggestions = ["And today?", "And this week?", "And last month?", "And this year?"];
    if (!this.tools.can("get_revenue_report", context.user)) {
      const own = await this.lookup(context, "get_my_revenue", range);
      return {
        text: `## Your revenue, ${this.label(period)}\n${bullets([
          `Charges for ${plural(own.claims, "claim")}: **${context.money(own.charges)}**`,
          `Collected on your claims, less refunds: **${context.money(own.collected)}**`,
          `Consultation fees paid at the desk: **${context.money(own.consultationFees)}**`,
        ])}\n\nCharges use the visit date. Collected money uses the payment date. These figures cover your own visits only.`,
        suggestions,
      };
    }
    return { text: await this.revenueText(context, period), suggestions };
  }

  private async revenueText(context: Context, period: Period): Promise<string> {
    const range = { from: period.from, to: period.to };
    const report = await this.lookup(context, "get_revenue_report", range);
    const desk = this.tools.can("get_desk_sales", context.user) ? await this.lookup(context, "get_desk_sales", range) : null;
    const { totals, rates } = report;
    const rate = (value: string | null) => (value === null ? "not enough data" : `${value}%`);
    const payers = report.byPayer.filter((row: Loose) => row?.payerName);
    return [
      `## Revenue, ${this.label(period)}`,
      bullets([
        `Charges: **${context.money(totals.charges)}**, from ${plural(totals.claims, "claim")}`,
        `Collected on claims, less refunds: **${context.money(totals.collected)}**`,
        `From insurance: ${context.money(totals.payerPayments)}. From patients: ${context.money(totals.patientPayments)}. Refunds: ${context.money(totals.refunds)}`,
        ...(desk ? [`Taken at the front desk, counted separately: **${context.money(desk.collected)}** (${plural(desk.payments, "payment")})`] : []),
        `Claims submitted: ${totals.claimsSubmitted}. Denied: ${totals.claimsDenied} (${rate(rates.denialRate)})`,
        `Net collection rate: ${rate(rates.netCollectionRate)}`,
      ]),
      ...(payers.length ? ["", "## By payer", bullets(payers.map((row: Loose) => `${plain(row.payerName)}: billed ${context.money(row.billed)}, paid ${context.money(row.paid)}`), 8)] : []),
      "",
      "Charges use the visit date. Collected money uses the payment date.",
    ].join("\n");
  }

  /* ---------- Administrators ---------- */

  private async organizationSummary(context: Context): Promise<Answer> {
    const whole = this.period(context, "this month");
    const period = this.upToToday(whole, context);
    const counts = await this.lookup(context, "get_organization_counts");
    const operations = await this.lookup(context, "get_operations_report", { from: whole.from, to: whole.to });
    const claims: Array<{ status: string; claims: number }> = await this.lookup(context, "get_claim_totals");
    const amount = (...statuses: string[]) => claims.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + row.claims, 0);
    return {
      text: [
        "## Now",
        bullets([
          `Active accounts: ${counts.activeAccounts.map((row: Loose) => `${row.count} ${words(row.role)}`).join(", ") || "none"}`,
          `Active patients: ${counts.patients}`,
          `Visits today: ${counts.visitsToday}`,
          `Sign-ups waiting for approval: ${counts.waitingForApproval}`,
          `Claims: ${claims.reduce((sum, row) => sum + row.claims, 0)} in total, ${amount("DRAFT", "VALIDATION_FAILED", "READY_FOR_REVIEW", "APPROVED", "SUBMITTED", "ACKNOWLEDGED", "IN_ADJUDICATION")} pending, ${amount("DENIED")} denied`,
        ]),
        "",
        `## Appointments, ${this.label(whole)}`,
        this.visitLines(operations),
        "",
        await this.revenueText(context, period),
      ].join("\n"),
      suggestions: ["What problems need attention?", "And last month?", "And this year?"],
    };
  }

  private async users(context: Context): Promise<Answer> {
    const { text } = context;
    const roles: Array<[RegExp, UserRole]> = [[/\bdoctors?\b/, "DOCTOR"], [/\breceptionists?\b/, "RECEPTIONIST"], [/\bbillers?\b/, "BILLING_SPECIALIST"], [/\badmins?\b/, "ADMIN"], [/\bpatients?\b/, "PATIENT"]];
    const role = roles.find(([pattern]) => pattern.test(text))?.[1];
    const result = await this.lookup(context, "list_users", role ? { role } : {});
    let rows: Loose[] = result.users;
    const filtered = /\b(locked|never signed)\b/.test(text);
    if (filtered) rows = rows.filter((row) => row.locked || row.lastSignIn === "never");
    const cut = result.total > result.users.length;
    if (!rows.length) return { text: filtered ? `No accounts are locked, and everyone has signed in${cut ? `, in the first ${result.users.length} of ${result.total}` : ""}.` : "No accounts were found." };
    return {
      text: `${filtered ? `${plural(rows.length, "account")} locked or never signed in` : plural(result.total, "account")}${cut ? ` (checked the first ${result.users.length} of ${result.total})` : ""}:\n${bullets(rows.map((row) => `**${plain(row.name ?? row.email)}**: ${words(row.role)}, ${words(row.status)}${row.locked ? ", locked" : ""}, last sign-in ${row.lastSignIn}`), 25)}\n\nManage everyone in the Admin Panel.`,
      suggestions: ["Show user activity this week"],
    };
  }

  private async activity(context: Context): Promise<Answer> {
    const { text } = context;
    const asked = /\b(?:last|past) (\d{1,2}) days\b/.exec(text);
    const days = asked ? Math.min(30, Math.max(1, Number(asked[1]))) : /\btoday\b/.test(text) ? 1 : /\bmonth\b/.test(text) ? 30 : 7;
    const result = await this.lookup(context, "get_audit_activity", { days });
    return {
      text: `## Activity, last ${plural(days, "day")}\n${result.countsByAction.length ? bullets(result.countsByAction.map((row: Loose) => `${sentence(row.action)}: ${row.count}`), 12) : "None."}${result.latest.length ? `\n\n## Latest\n${bullets(result.latest.map((row: Loose) => `${row.when}: ${plain(row.by)}, ${words(row.action)}`), 10)}` : ""}\n\nThe Audit log has the full details.`,
    };
  }

  private async system(context: Context): Promise<Answer> {
    const status = await this.lookup(context, "get_system_status");
    return {
      text: `## System status\n${bullets([
        `Database: ${status.database.status === "ok" ? `working (${status.database.latencyMs} ms)` : "not responding"}`,
        `Memory used by the server: ${status.api.memoryMb} MB`,
        `Failed sign-ins in the last 24 hours: ${status.security.failedLogins24h}`,
        `Locked accounts in the last 24 hours: ${status.security.lockouts24h}`,
      ])}`,
    };
  }

  private async work(context: Context): Promise<Answer> {
    const work = await this.lookup(context, "get_my_work");
    const status = context.user.role === UserRole.ADMIN && /\b(operational|problems?|issues?)\b/.test(context.text) && this.tools.can("get_system_status", context.user) ? await this.system(context) : null;
    const list = work.items.length
      ? bullets(work.items.map((item: Loose) => `**${plain(item.title)}**: ${plain(item.detail)}${item.amount ? ` (${context.money(item.amount)})` : ""}${item.dueAt ? `, due ${this.when(item.dueAt, context)}` : ""}`), 15)
      : "Nothing needs attention right now.";
    return { text: `## Most urgent first\n${list}${status ? `\n\n${status.text}` : ""}` };
  }

  /* ---------- Tasks that take more than one message ---------- */

  private async continueFlow(context: Context, flow: Flow): Promise<Answer> {
    const { text, state } = context;
    if (flow.options?.length) {
      const picked = this.pick(flow.options, text);
      if (picked) {
        if (flow.ask === "patient") {
          flow.patientId = picked.id;
          flow.patientName = picked.label;
        } else if (flow.ask === "doctor") flow.providerId = picked.id;
        else flow.visitId = picked.id;
        // A number that chose from the list isn't also a time or an age.
        context = { ...context, text: "", raw: "" };
      }
      flow.options = undefined;
    }
    switch (flow.kind) {
      case "BOOK":
        return this.book(context, flow);
      case "RESCHEDULE":
      case "CANCEL_VISIT":
      case "CONFIRM_VISIT":
        return this.changeVisit(context, flow, flow.kind);
      case "REGISTER_PATIENT":
        return this.register(context, flow);
      case "FOLLOW_UP":
        return this.requestFollowUp(context, flow);
      case "SET_ACCESS":
        return this.changeAccess(context, flow);
      case "CHART": {
        if (!flow.patientId && state.patient && /\b(his|her|their|this patient|the patient|it)\b|^(summary|chart|history|records?)$/.test(text)) {
          flow.patientId = state.patient.id;
          flow.patientName = state.patient.label;
        }
        const question = await this.needPatient(context, flow);
        if (question) return question;
        state.flow = undefined;
        return this.chart(context, { id: flow.patientId!, label: flow.patientName! });
      }
    }
  }

  private pick(options: Option[], text: string): Option | null {
    const number = /^(?:number |option |the )?(\d{1,2})(?:st|nd|rd|th)?(?: one)?$/.exec(text);
    if (number) return options[Number(number[1]) - 1] ?? null;
    if (/^(the )?first( one)?$/.test(text)) return options[0];
    const named = text.length > 2 ? options.filter((option) => normalize(option.label).includes(text)) : [];
    return named.length === 1 ? named[0] : null;
  }

  private choose(flow: Flow, ask: string, question: string, options: Option[]): Answer {
    flow.ask = ask;
    flow.options = options.slice(0, 10);
    return {
      text: `${question}\n${flow.options.map((option, index) => `${index + 1}. ${plain(option.label)}`).join("\n")}\n\nType the number.${options.length > 10 ? " If it's not listed, give me more details." : ""}`,
      suggestions: flow.options.slice(0, 4).map((_, index) => String(index + 1)),
    };
  }

  /** The patient's name, phone or date of birth in a message, from what the person actually typed. */
  private patientQuery({ raw }: Context): string | null {
    const phone = /\+?\d[\d\s()-]{6,}\d/.exec(raw)?.[0];
    const born = /\b\d{4}-\d{2}-\d{2}\b/.exec(raw)?.[0];
    if (born && /\b(born|dob|birth|patient)\b/i.test(raw)) return born;
    if (phone && !born) return phone.trim();
    const possessive = /\b([\p{Lu}][\p{L}'-]+(?: [\p{Lu}][\p{L}'-]+){0,2})['’]s\b/u.exec(raw)?.[1];
    if (possessive && !/^(Today|Tomorrow|What|Who|Doctor|Patient|This|That|Let|It|Dr)$/.test(possessive)) return possessive.replace(/^(Show|Summarize|Find|Open|Check|Get|Cancel|Book|Confirm|Reschedule) /, "");
    // Skips "for tomorrow" and "for a patient", and uses the next "for".
    for (const match of raw.matchAll(/\b(?:patient|for|of)\s+(?:patient\s+)?(?=([\p{L}][\p{L}'-]*(?:\s+[\p{L}][\p{L}'-]*){0,2}))/giu)) {
      const name = match[1].split(NAME_END)[0].trim();
      if (name.length > 1 && !/^(an?|the|my|me|this|that|all|new|today|tomorrow|patients?|type|last|next|each|every|named?|details?|information)\b/i.test(name)) return name;
    }
    return null;
  }

  /** Sets the patient, or returns the question that's still needed. Staff only. */
  private async needPatient(context: Context, flow: Flow): Promise<Answer | null> {
    if (flow.patientId) return null;
    const query = flow.ask === "patient" && context.raw ? this.patientQuery(context) ?? context.raw.slice(0, 80) : this.patientQuery(context);
    flow.ask = "patient";
    if (!query) return { text: "Which patient? Type their name, phone number or date of birth (YYYY-MM-DD)." };
    const { matches } = await this.lookup(context, "find_patient", { query });
    const options: Option[] = matches.map((row: Loose) => ({ id: row.patientId, label: row.name }));
    if (!options.length) return { text: `No patient matches "${plain(query)}". Check the spelling, or try their phone number. Type "stop" to leave this.` };
    if (options.length > 1) {
      return this.choose(flow, "patient", "Which patient?", matches.map((row: Loose) => ({ id: row.patientId, label: `${row.name}${row.dateOfBirth ? `, born ${row.dateOfBirth}` : ""}${row.phone ? `, phone ending ${String(row.phone).slice(-4)}` : ""}` })));
    }
    flow.patientId = options[0].id;
    flow.patientName = options[0].label;
    flow.ask = undefined;
    return null;
  }

  private readWhen(context: Context, flow: Flow, text = context.text) {
    const date = readDate(text, context.today);
    if (date) {
      // A new day clears the old time unless this message has one too.
      if (date !== flow.date && !readTime(text)) flow.minutes = undefined;
      flow.date = date;
    }
    const time = readTime(text) ?? (flow.ask === "time" && /^\d{1,2}$/.test(text) && Number(text) >= 1 && Number(text) < 24 ? { minutes: Number(text) * 60, unsure: Number(text) < 12 } : null);
    if (time) {
      flow.minutes = time.minutes;
      flow.unsure = time.unsure;
    }
  }

  private slotAt<T extends { time: string }>(slots: T[], flow: Flow): T | undefined {
    if (flow.minutes === undefined) return undefined;
    const exact = slots.find((slot) => toMinutes(slot.time) === flow.minutes);
    const afternoon = flow.unsure ? slots.find((slot) => toMinutes(slot.time) === flow.minutes! + 720) : undefined;
    // "At 9" could be 9 AM or 9 PM. If both are open, the person chooses from the list.
    return exact && afternoon ? undefined : exact ?? afternoon;
  }

  private async book(context: Context, flow: Flow): Promise<Answer> {
    const { user, text, state } = context;
    this.readWhen(context, flow);
    const specialty = readSpecialty(text);
    if (specialty) {
      flow.specialty = specialty.name;
      flow.providerId = undefined;
    }
    if (/\b(online|telehealth)\b/.test(text)) flow.telehealth = true;
    if (user.role !== UserRole.PATIENT) {
      const question = await this.needPatient(context, flow);
      if (question) return question;
    }

    const all: Array<{ id: string; fullName: string; specialty: string }> = await this.lookup(context, "list_clinicians");
    let doctors = all;
    if (user.role === UserRole.DOCTOR) {
      // Doctors book only on their own schedule.
      const own = await this.prisma.provider.findFirst({ where: { organizationId: user.organizationId, userId: user.id }, select: { id: true } });
      doctors = all.filter((doctor) => doctor.id === own?.id);
      if (!doctors.length) {
        state.flow = undefined;
        return { text: "Your schedule isn't taking appointments right now." };
      }
    } else {
      const named = this.namedDoctors(all, text);
      if (named.length === 1) flow.providerId = named[0].id;
      else if (named.length > 1) return this.choose(flow, "doctor", "Which doctor?", named.map((doctor) => ({ id: doctor.id, label: `${doctor.fullName}, ${doctor.specialty}` })));
      if (flow.providerId) doctors = all.filter((doctor) => doctor.id === flow.providerId);
      else if (flow.specialty) {
        const wanted = readSpecialty(this.specialtyWord(flow.specialty));
        doctors = all.filter((doctor) => wanted?.matches(doctor.specialty));
      }
      if (!doctors.length) {
        const missing = flow.specialty;
        flow.specialty = undefined;
        flow.providerId = undefined;
        return { text: `${this.noDoctor(all, missing)} ${all.length ? "Which doctor or speciality would you like?" : ""}`.trim() };
      }
      if (!flow.providerId && doctors.length > 8) return { text: `Which doctor or speciality would you like? Available: ${[...new Set(doctors.map((doctor) => plain(doctor.specialty)))].join(", ")}.` };
    }

    if (!flow.date) {
      flow.ask = "date";
      return { text: "Which day? For example: tomorrow, next Monday or 15 December.", suggestions: ["Today", "Tomorrow"] };
    }
    const problem = this.dateProblem(flow.date, context);
    if (problem) {
      flow.date = undefined;
      return { text: problem };
    }

    const seenBefore = await this.prisma.appointment.count({
      where: {
        organizationId: user.organizationId,
        status: AppointmentStatus.COMPLETED,
        patient: flow.patientId ? { id: flow.patientId } : { userId: user.id },
      },
    });
    const visitType = flow.telehealth ? "TELEHEALTH" : seenBefore ? "FOLLOW_UP" : "NEW_PATIENT";
    const rows = await this.slotsFor(context, doctors, flow.date, visitType);
    const open = rows.filter((row) => row.slots.length);
    if (!open.length) {
      const day = flow.date;
      const reason = rows.length === 1 ? rows[0].reason : null;
      flow.date = undefined;
      flow.ask = "date";
      return { text: `There are no open times on ${dayText(day)}${reason ? ` (${plain(reason)})` : ""}. Which other day would you like?`, suggestions: [dayText(addDays(day, 1)).replace(/,? \d{4}$/, ""), dayText(addDays(day, 2)).replace(/,? \d{4}$/, "")] };
    }
    const exact = open.map((row) => ({ ...row, slot: this.slotAt(row.slots, flow) })).filter((row) => row.slot);
    if (exact.length > 1) return this.choose(flow, "doctor", `These doctors are free at ${clockText(exact[0].slot!.time)} on ${dayText(flow.date)}. Which one?`, exact.map(({ doctor }) => ({ id: doctor.id, label: `${doctor.fullName}, ${doctor.specialty}` })));
    if (!exact.length) {
      const asked = flow.minutes !== undefined;
      flow.minutes = undefined;
      flow.ask = "time";
      return {
        text: `${asked ? "That exact time isn't open. " : ""}Open times on **${dayText(flow.date)}**:\n${bullets(open.map(({ doctor, slots }) => `**${plain(doctor.fullName)}** (${plain(doctor.specialty)}): ${slots.slice(0, 12).map((slot) => clockText(slot.time)).join(", ")}${slots.length > 12 ? " and more" : ""}`))}\n\nWhich time${open.length > 1 ? " and doctor" : ""} would you like?`,
        suggestions: open.length === 1 ? open[0].slots.slice(0, 4).map((slot) => clockText(slot.time)) : undefined,
      };
    }

    const [{ doctor, slot }] = exact;
    const provider = await this.prisma.provider.findFirst({ where: { id: doctor.id, organizationId: user.organizationId }, select: { consultationFee: true } });
    const fee = provider?.consultationFee && provider.consultationFee.gt(0) ? provider.consultationFee : null;
    const actionId = await this.actions.propose("BOOK", {
      ...(flow.patientId ? { patientId: flow.patientId } : {}),
      providerId: doctor.id, startsAt: slot!.startsAt, visitType,
    }, {
      title: "Book this appointment?",
      confirm: "Book appointment",
      rows: [
        ...(flow.patientName ? [{ label: "Patient", value: flow.patientName }] : []),
        { label: "Doctor", value: `${doctor.fullName}, ${doctor.specialty}` },
        { label: "When", value: `${dayText(flow.date)} at ${clockText(slot!.time)}` },
        { label: "Kind of visit", value: sentence(visitType) },
        { label: "Time zone", value: context.timeZone.replace(/_/g, " ") },
        ...(fee ? [{ label: "Consultation fee", value: context.money(fee) }] : []),
      ],
      note: "The time isn't held until you confirm. I'll check that it's still open.",
    }, context.conversationId, user);
    state.flow = undefined;
    return { text: "Please check the details, then confirm:", actionId };
  }

  /** A word that readSpecialty understands for each saved specialty name. */
  private specialtyWord(name: string) {
    const typed: Record<string, string> = {
      cardiology: "cardiologist", dermatology: "dermatologist", pediatrics: "pediatrician", gynecology: "gynecologist", neurology: "neurologist", orthopedics: "orthopedic",
      dentistry: "dentist", "eye care": "eye doctor", ENT: "ent", psychiatry: "psychiatrist", psychology: "psychologist", gastroenterology: "gastroenterologist", urology: "urologist",
      nephrology: "nephrologist", "lung care": "pulmonologist", endocrinology: "endocrinologist", oncology: "oncologist", surgery: "surgeon", "general medicine": "general doctor",
    };
    return typed[name] ?? name;
  }

  private dateProblem(date: string, context: Context): string | null {
    if (date < context.today) return "That date has passed. Which day would you like?";
    return date > addDays(context.today, 365) ? "Choose a day within the next year." : null;
  }

  private async changeVisit(context: Context, flow: Flow, kind: "RESCHEDULE" | "CANCEL_VISIT" | "CONFIRM_VISIT"): Promise<Answer> {
    const { user, text, state } = context;
    if (user.role !== UserRole.PATIENT) {
      const question = await this.needPatient(context, flow);
      if (question) return question;
    }
    const because = /\b(?:because|reason is|reason:)\s+(.{3,200})$/i.exec(context.raw)?.[1];
    if (because) flow.reason = because.trim();

    const list = await this.appointments.list({ from: new Date().toISOString(), patientId: flow.patientId, limit: 50 }, user);
    const target = kind === "CANCEL_VISIT" ? AppointmentStatus.CANCELLED : AppointmentStatus.CONFIRMED;
    const usable = list.filter((visit) => (kind === "RESCHEDULE" ? visit.canReschedule : visit.allowedTransitions.includes(target)));
    const label = (visit: (typeof list)[number]) =>
      `${this.when(visit.startsAt, context)} with ${visit.provider.fullName}${user.role === UserRole.PATIENT ? `, for ${visit.patient.firstName} ${visit.patient.lastName}` : ""}`;

    if (!flow.visitId) {
      if (!usable.length) {
        state.flow = undefined;
        const waiting = list.some((visit) => WAITING.includes(visit.status));
        return {
          text: waiting
            ? kind === "CONFIRM_VISIT" ? "The upcoming appointments are already confirmed." : `No upcoming appointment can be changed here.${user.role === UserRole.PATIENT ? ` Online changes stop ${PATIENT_CANCELLATION_NOTICE_HOURS} hours before a visit, and group sessions can't be moved online. Please call the hospital.` : ""}`
            : "There are no upcoming appointments.",
        };
      }
      // "Move my Monday visit to Tuesday": the words before "to" say which visit.
      const which = kind === "RESCHEDULE" && / to /.test(text) ? text.slice(0, text.lastIndexOf(" to ")) : kind === "RESCHEDULE" ? "" : text;
      const day = which ? readDate(which, context.today) : null;
      const onDay = day ? usable.filter((visit) => zonedParts(visit.startsAt, context.timeZone).date === day) : usable;
      if (kind === "RESCHEDULE" && flow.ask !== "visit") {
        const target = / to /.test(text) ? text.slice(text.lastIndexOf(" to ")) : text;
        this.readWhen(context, flow, target);
      }
      if (day && !onDay.length) return this.choose(flow, "visit", `There's no appointment to change on ${dayText(day)}. Which one do you mean?`, usable.map((visit) => ({ id: visit.id, label: label(visit) })));
      if (onDay.length > 1) return this.choose(flow, "visit", "Which appointment?", onDay.map((visit) => ({ id: visit.id, label: label(visit) })));
      flow.visitId = onDay[0].id;
    } else if (kind === "RESCHEDULE") {
      this.readWhen(context, flow);
    }

    const visit = usable.find((row) => row.id === flow.visitId);
    if (!visit) {
      state.flow = undefined;
      return { text: "That appointment can't be changed anymore. Ask me to show the current appointments." };
    }
    const details = [
      { label: "Patient", value: `${visit.patient.firstName} ${visit.patient.lastName}` },
      { label: "Doctor", value: visit.provider.fullName },
      { label: kind === "RESCHEDULE" ? "Current time" : "When", value: this.when(visit.startsAt, context) },
    ];

    if (kind === "RESCHEDULE") {
      if (!flow.date) {
        flow.ask = "date";
        return { text: `You're moving the appointment on **${this.when(visit.startsAt, context)}**. Which new day would you like?`, suggestions: ["Tomorrow"] };
      }
      const problem = this.dateProblem(flow.date, context);
      if (problem) {
        flow.date = undefined;
        return { text: problem };
      }
      const [{ slots, reason }] = await this.slotsFor(context, [{ id: visit.provider.id, fullName: visit.provider.fullName, specialty: visit.provider.specialty }], flow.date, visit.visitType);
      const slot = this.slotAt(slots, flow);
      if (!slot) {
        const day = flow.date;
        const asked = flow.minutes !== undefined;
        flow.minutes = undefined;
        if (!slots.length) {
          flow.date = undefined;
          flow.ask = "date";
          return { text: `There are no open times on ${dayText(day)}${reason ? ` (${plain(reason)})` : ""}. Which other day would you like?` };
        }
        flow.ask = "time";
        return { text: `${asked ? "That exact time isn't open. " : ""}Open times on **${dayText(day)}**: ${slots.slice(0, 16).map((row) => clockText(row.time)).join(", ")}. Which one?`, suggestions: slots.slice(0, 4).map((row) => clockText(row.time)) };
      }
      details.push({ label: "New time", value: `${dayText(flow.date)} at ${clockText(slot.time)}` }, { label: "Time zone", value: context.timeZone.replace(/_/g, " ") });
      // The visit keeps its own length, which can differ from the open time's length.
      const length = visit.endsAt.getTime() - visit.startsAt.getTime();
      const startsAt = new Date(slot.startsAt);
      const changes = user.role === UserRole.PATIENT ? { startsAt: slot.startsAt } : { startsAt: slot.startsAt, endsAt: new Date(startsAt.getTime() + length).toISOString() };
      const actionId = await this.actions.propose("RESCHEDULE", { id: visit.id, ...changes }, { title: "Move this appointment?", confirm: "Move appointment", rows: details, note: "I'll check that the new time is still open." }, context.conversationId, user);
      state.flow = undefined;
      return { text: "Please check the details, then confirm:", actionId };
    }

    const cancelling = kind === "CANCEL_VISIT";
    const reason = flow.reason ?? (user.role === UserRole.PATIENT ? "Cancelled by the patient using MedBot" : "Cancelled by staff using MedBot");
    const actionId = await this.actions.propose(kind, { id: visit.id, ...(cancelling ? { reason } : {}) }, {
      title: cancelling ? "Cancel this appointment?" : "Confirm this appointment?",
      confirm: cancelling ? "Cancel appointment" : "Confirm appointment",
      rows: [...details, ...(cancelling ? [{ label: "Reason", value: reason }] : [])],
      note: cancelling ? "The hospital's late-cancellation fee may apply. This can't be undone." : undefined,
    }, context.conversationId, user);
    state.flow = undefined;
    return { text: "Please check the details, then confirm:", actionId };
  }

  private async register(context: Context, flow: Flow): Promise<Answer> {
    const { raw, text, user, state } = context;
    const form = (flow.form ??= {});
    const phone = /\+\d[\d\s()-]{7,18}\d/.exec(raw)?.[0] ?? (flow.ask === "phone" ? raw : null);
    if (phone) {
      try {
        form.phone = requirePhone(phone.replace(/[\s()-]/g, ""));
      } catch {
        flow.ask = "phone";
        return { text: "That phone number isn't valid. Include the country code, such as +92 for Pakistan or +1 for the US." };
      }
    }
    const born = /\b(\d{4}-\d{2}-\d{2})\b/.exec(raw)?.[1];
    if (born) {
      if (!readDate(born, context.today) || born > context.today || born < "1890-01-01") return { text: "That date of birth isn't valid. Use YYYY-MM-DD, such as 1990-05-21." };
      form.dateOfBirth = born;
      form.age = undefined;
    } else {
      const age = /\b(?:age|aged)\s*:?\s*(\d{1,3})\b|\b(\d{1,3})\s*(?:years?(?: old)?|yrs?)\b/i.exec(raw) ?? (flow.ask === "age" ? /^()(\d{1,3})$/.exec(text) : null);
      const years = age ? Number(age[1] || age[2]) : null;
      if (years !== null) {
        if (years > 130) return { text: "Enter an age from 0 to 130." };
        form.age = years;
      }
    }
    if (/\bfemale\b/i.test(raw)) form.sex = "Female";
    else if (/\bmale\b/i.test(raw)) form.sex = "Male";
    else if (flow.ask === "sex" && raw) form.sex = raw.slice(0, 40);

    if (!form.firstName || !form.lastName) {
      const labelled = /\bname(?: is|:)?\s+([\p{L}][\p{L}'-]*(?:\s+[\p{L}][\p{L}'-]*){0,3})/iu.exec(raw)?.[1];
      const after = /\bpatient\b[,:]?\s+(?:named\s+|called\s+)?([\p{L}][\p{L}'-]*(?:\s+[\p{L}][\p{L}'-]*){0,3})/iu.exec(raw)?.[1];
      const typed = (labelled ?? after ?? (flow.ask === "name" ? raw : ""))?.split(NAME_END)[0].replace(/[^\p{L}\s'-]/gu, " ").trim().split(/\s+/).filter(Boolean) ?? [];
      if (typed.length >= 2) {
        form.firstName = typed[0].slice(0, 80);
        form.lastName = typed.slice(1).join(" ").slice(0, 80);
      } else if (flow.ask === "name" && raw) {
        return { text: "I need a first and last name, such as Ali Khan." };
      }
    }
    const ask = (field: string, question: string, suggestions?: string[]): Answer => {
      flow.ask = field;
      return { text: question, suggestions };
    };
    if (!form.firstName || !form.lastName) return ask("name", "What's the patient's full name?");
    if (!form.phone) return ask("phone", "What's their phone number? Include the country code, such as +923001234567.");
    if (!form.dateOfBirth && form.age === undefined) return ask("age", "What's their date of birth (YYYY-MM-DD), or their age in years?");
    if (!form.sex) return ask("sex", "What's their sex?", ["Female", "Male"]);

    const same = await this.prisma.patient.findMany({
      where: {
        organizationId: user.organizationId,
        mergedIntoId: null,
        OR: [
          { phone: { endsWith: form.phone.slice(-7) } },
          { firstName: { equals: form.firstName, mode: "insensitive" }, lastName: { equals: form.lastName, mode: "insensitive" } },
        ],
      },
      select: { firstName: true, lastName: true, memberCode: true },
      take: 5,
    });
    const actionId = await this.actions.propose("REGISTER_PATIENT", { ...form }, {
      title: "Register this patient?",
      confirm: "Register patient",
      rows: [
        { label: "Name", value: `${form.firstName} ${form.lastName}` },
        { label: "Phone", value: form.phone },
        form.dateOfBirth ? { label: "Date of birth", value: form.dateOfBirth } : { label: "Age", value: String(form.age) },
        { label: "Sex", value: form.sex },
      ],
      note: same.length
        ? `Check this first: a similar name or phone number already exists: ${same.map((row) => `${row.firstName} ${row.lastName}${row.memberCode ? ` (${row.memberCode})` : ""}`).join(", ")}. Register only if this is a different person.`
        : "No patient here has this name or phone number.",
    }, context.conversationId, user);
    state.flow = undefined;
    return { text: same.length ? "**This patient may already be registered.** Please check before you confirm:" : "Please check the details, then confirm:", actionId };
  }

  private async requestFollowUp(context: Context, flow: Flow): Promise<Answer> {
    const { text, raw, state, user } = context;
    const ahead = /\bin (\d{1,2}|an?|one|two|three) (week|month)s?\b/.exec(text);
    if (ahead) {
      const count = ({ a: 1, an: 1, one: 1, two: 2, three: 3 } as Record<string, number>)[ahead[1]] ?? Number(ahead[1]);
      flow.date = addDays(context.today, count * (ahead[2] === "week" ? 7 : 30));
    } else {
      flow.date = readDate(text, context.today) ?? flow.date;
    }
    const because = /\b(?:because|reason is|reason:|to)\s+(.{3,250})$/i.exec(raw)?.[1];
    if (because) flow.reason = because.trim();
    else if (flow.ask === "reason" && raw.length >= 3) flow.reason = raw.slice(0, 300);
    if (!flow.patientId && state.patient && !this.patientQuery(context) && flow.ask !== "patient") {
      flow.patientId = state.patient.id;
      flow.patientName = state.patient.label;
    }
    const question = await this.needPatient(context, flow);
    if (question) return question;
    if (!flow.date || flow.date < context.today) {
      flow.date = undefined;
      flow.ask = "date";
      return { text: "When is the follow-up due? For example: in 2 weeks or 15 January.", suggestions: ["In 2 weeks", "In 1 month"] };
    }
    if (!flow.reason) {
      flow.ask = "reason";
      return { text: "What's the follow-up for? For example: check blood pressure." };
    }
    const actionId = await this.actions.propose("FOLLOW_UP", { patientId: flow.patientId, dueDate: flow.date, reason: flow.reason }, {
      title: "Save this follow-up?",
      confirm: "Save follow-up",
      rows: [
        { label: "Patient", value: flow.patientName! },
        { label: "Due", value: dayText(flow.date) },
        { label: "Reason", value: flow.reason },
      ],
      note: "The front desk will see it and can book the visit.",
    }, context.conversationId, user);
    state.flow = undefined;
    return { text: "Please check the details, then confirm:", actionId };
  }

  private async changeAccess(context: Context, flow: Flow): Promise<Answer> {
    const { raw, text, user, state } = context;
    if (/\b(unblock|turn on|enable|activate)\b/.test(text)) flow.access = "ON";
    else if (/\bblock\b/.test(text)) flow.access = "BLOCKED";
    else if (/\b(turn off|disable|deactivate)\b/.test(text)) flow.access = "OFF";

    if (!flow.visitId) {
      const typed = /\b[\w.+-]+@[\w.-]+\.\w+\b/.exec(raw)?.[0] ?? /\b(?:PAT|DOC|REC|BILL|ADM)-\d+\b/i.exec(raw)?.[0];
      const name = flow.ask === "person" && !typed ? raw : raw.replace(/\b(please|turn|on|off|enable|disable|deactivate|activate|block|unblock|access|account|user|login|for|the|of|to|this|person|staff|doctor|patient)\b|['’]s\b/gi, " ");
      const query = (typed ?? name).replace(/[^\p{L}\p{N}@.+\s'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);
      flow.ask = "person";
      if (query.length < 2) return { text: "Whose access? Type their name, email or ID, such as DOC-2001." };
      const parts = query.split(" ");
      const people = await this.prisma.user.findMany({
        where: {
          organizationId: user.organizationId,
          id: { not: user.id },
          isSuperAdmin: false,
          AND: parts.map((part) => ({
            OR: [
              { firstName: { contains: part, mode: "insensitive" as const } }, { lastName: { contains: part, mode: "insensitive" as const } },
              { email: { equals: part, mode: "insensitive" as const } }, { memberCode: { equals: part, mode: "insensitive" as const } },
            ],
          })),
        },
        select: { id: true, firstName: true, lastName: true, role: true, memberCode: true },
        take: 10,
      });
      if (!people.length) return { text: `Nobody here matches "${plain(query)}". Try their email or ID. Type "stop" to leave this.` };
      if (people.length > 1) return this.choose(flow, "person", "Which person?", people.map((row) => ({ id: row.id, label: `${row.firstName ?? ""} ${row.lastName ?? ""}, ${words(row.role)}${row.memberCode ? `, ${row.memberCode}` : ""}`.trim() })));
      flow.visitId = people[0].id;
    }
    if (!flow.access) {
      state.flow = undefined;
      return { text: 'Say if you want to turn access on, turn it off, or block the person. For example: "Turn off access for Ali Khan".' };
    }
    const person = await this.prisma.user.findFirst({ where: { id: flow.visitId, organizationId: user.organizationId }, select: { id: true, firstName: true, lastName: true, role: true, memberCode: true, status: true } });
    if (!person) {
      state.flow = undefined;
      return { text: "That person wasn't found." };
    }
    const title = { ON: "Turn this access on?", OFF: "Turn this access off?", BLOCKED: "Block this person?" }[flow.access];
    const actionId = await this.actions.propose("SET_ACCESS", { userId: person.id, access: flow.access }, {
      title,
      confirm: { ON: "Turn on", OFF: "Turn off", BLOCKED: "Block" }[flow.access],
      rows: [
        { label: "Person", value: `${person.firstName ?? ""} ${person.lastName ?? ""}`.trim() || "No name" },
        { label: "ID", value: person.memberCode ?? "None" },
        { label: "Role", value: sentence(person.role) },
        { label: "Access now", value: person.status === "ACTIVE" ? "On" : "Off" },
      ],
      note: flow.access === "ON" ? undefined : "They'll be signed out of this hospital right away. Their records are kept.",
    }, context.conversationId, user);
    state.flow = undefined;
    return { text: "Please check the details, then confirm:", actionId };
  }

  /* ---------- Small helpers ---------- */

  private bothCurrencies(value: string | number | Prisma.Decimal, currency: string, rate: Prisma.Decimal | null): string {
    const amount = new Prisma.Decimal(value);
    const own = moneyText(amount, currency);
    if (!rate || amount.isZero() || (currency !== "USD" && currency !== "PKR")) return own;
    return currency === "USD" ? `${own} (≈ ${moneyText(amount.times(rate), "PKR")})` : `${own} (≈ ${moneyText(amount.dividedBy(rate), "USD")})`;
  }

  private period(context: Context, fallback: string): Period {
    return readPeriod(context.text, context.today) ?? readPeriod(fallback, context.today)!;
  }

  /** Reports about money and past visits stop at today. */
  private upToToday(period: Period, { today }: Context): Period {
    return period.to > today && period.from <= today ? { ...period, to: today } : period;
  }

  private within31(period: Period) {
    const last = addDays(period.from, 30);
    return { from: period.from, to: period.to > last ? last : period.to };
  }

  private label(period: Period) {
    return period.from === period.to ? period.label : `${period.label} (${period.from} to ${period.to})`;
  }

  private statusCounts(counts: Record<string, number>) {
    return Object.entries(counts).map(([status, count]) => `${count} ${words(status)}`).join(", ");
  }

  /** Dates with no time are saved as midnight UTC. */
  private date(value: string | Date | null | undefined): string {
    if (!value) return "no date";
    return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
  }

  private when(value: string | Date, { timeZone }: Context): string {
    return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
  }

  private clock(value: string | Date, { timeZone }: Context): string {
    return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(value));
  }

  private reasonOf(error: HttpException): string {
    const response = error.getResponse();
    const message = typeof response === "string" ? response : (response as { message?: string | string[] }).message;
    return (Array.isArray(message) ? message[0] : message) ?? error.message;
  }
}
