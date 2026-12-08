// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Insurance claims: create from a visit, validate, approve, submit, and track status to payment.
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { ClaimStatus, CodingStatus, EncounterStatus, Prisma, UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { recordAudit } from "../../platform/common/audit";
import { displayCode, isModifierFormat } from "../../clinical-care/encounters/code-format";
import { NotificationService } from "../../platform/notifications/notification.service";
import { pageAfter } from "../../platform/common/paging";
import { calendarDay } from "../../platform/common/zoned-time";
import { PrismaService } from "../../platform/prisma/prisma.service";
import {
  amount,
  CLOSABLE_CLAIM_STATUSES,
  EDITABLE_CLAIM_STATUSES,
  formatNdc,
  isValidNpi,
  money,
  NDC_UNITS,
  normalizeNdc,
  REFERRING_QUALIFIERS,
  PAYMENT_STATUSES,
  RESPONSE_TRANSITIONS,
  sum,
  ZERO,
} from "./billing-rules";
import { ClaimReadinessService, readinessSelect } from "./claim-readiness";
import { DenialInsightsService } from "./denial-insights.service";
import { claimFinancials, ClaimIssue, scrubClaim, scrubInclude } from "./claim-scrubber";
import { applyClaimRules } from "./claim-rules";
import { claimFrequencyCode, type CobDetails } from "./claim-form";
import { cobLines, type RemittanceDetail } from "./cob-lines";
import {
  ADMISSION_SOURCES,
  ADMISSION_TYPES,
  defaultInstitutional,
  FACILITY_TYPES,
  isInpatient,
  normalizeInstitutional,
  PATIENT_STATUSES,
  suggestRevenueCode,
  typeOfBill,
  type InstitutionalDetails,
} from "./institutional";
import {
  CloseClaimDto,
  CreateClaimDto,
  InstitutionalClaimDto,
  ListClaimsDto,
  RecordResponseDto,
  RecordSubmissionDto,
  ReferringProviderDto,
  UpdateClaimLinesDto,
} from "./dto/billing.dto";

const S = ClaimStatus;
type Tx = Prisma.TransactionClient;
/** Who a change is recorded against: a signed-in user, or an automation (id null). */
type Actor = { organizationId: string; id: string | null };

const allocationInclude = {
  include: { payment: { select: { id: true, reference: true, source: true, status: true, paymentDate: true, payerName: true } } },
} as const;

const detailInclude = {
  ...scrubInclude,
  patient: { select: { ...scrubInclude.patient.select, id: true } },
  provider: { select: { ...scrubInclude.provider.select, id: true } },
  encounter: { select: { ...scrubInclude.encounter.select, id: true, serviceAt: true } },
  insurancePolicy: { select: { ...scrubInclude.insurancePolicy.select, id: true } },
  payer: { select: { ...scrubInclude.payer.select, id: true } },
  approvedBy: { select: { firstName: true, lastName: true } },
  assignedTo: { select: { id: true, firstName: true, lastName: true } },
  statusEvents: { orderBy: { createdAt: "asc" } },
  allocations: { ...allocationInclude, orderBy: { createdAt: "asc" } },
  denials: { orderBy: { createdAt: "desc" }, include: { assignedTo: { select: { id: true, firstName: true, lastName: true } } } },
  refunds: { orderBy: { issuedAt: "desc" } },
  primaryClaim: { select: { id: true, claimNumber: true, payerName: true, payerSequence: true, insurancePolicyId: true } },
  followingClaims: { select: { id: true, claimNumber: true, payerName: true, payerSequence: true, status: true } },
  attachments: { orderBy: { createdAt: "asc" } },
} satisfies Prisma.ClaimInclude;

const NEXT_SEQUENCE: Record<string, string | undefined> = { PRIMARY: "SECONDARY", SECONDARY: "TERTIARY" };

type ClaimDetail = Prisma.ClaimGetPayload<{ include: typeof detailInclude }>;

const name = (person: { firstName: string | null; lastName: string | null } | null | undefined) =>
  person ? [person.firstName, person.lastName].filter(Boolean).join(" ") : null;

@Injectable()
export class ClaimService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly readiness: ClaimReadinessService,
    private readonly denialInsights: DenialInsightsService,
  ) {}

  /* ---------- Charge entry ---------- */

  /** Coded encounters with no open claim yet, priced from the fee schedule. */
  async chargeQueue(user: AuthenticatedUser) {
    const [encounters, fees] = await Promise.all([
      this.prisma.encounter.findMany({
        where: {
          organizationId: user.organizationId,
          status: { in: [EncounterStatus.SIGNED, EncounterStatus.AMENDED] },
          codingStatus: CodingStatus.CODED,
          claims: { none: { status: { not: S.CLOSED } } },
        },
        select: {
          id: true,
          serviceAt: true,
          codedAt: true,
          patient: {
            select: {
              id: true, firstName: true, lastName: true,
              policies: {
                orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
                select: { id: true, payerName: true, memberId: true, isPrimary: true, payerId: true, payer: { select: { name: true } } },
              },
            },
          },
          provider: { select: { id: true, fullName: true } },
          procedures: { select: { codeSystem: true, code: true, units: true } },
        },
        orderBy: { serviceAt: "asc" },
      }),
      this.feeMap(user.organizationId),
    ]);

    return encounters.map((encounter) => {
      const missingFees = encounter.procedures.filter((procedure) => !fees.get(`${procedure.codeSystem}:${procedure.code}`));
      const estimate = sum(
        encounter.procedures.map((procedure) => (fees.get(`${procedure.codeSystem}:${procedure.code}`) ?? ZERO).times(procedure.units)),
      );
      return {
        encounterId: encounter.id,
        serviceAt: encounter.serviceAt,
        codedAt: encounter.codedAt,
        patient: { id: encounter.patient.id, firstName: encounter.patient.firstName, lastName: encounter.patient.lastName },
        provider: encounter.provider,
        policies: encounter.patient.policies.map((policy) => ({
          id: policy.id,
          payerName: policy.payerName,
          memberId: policy.memberId,
          isPrimary: policy.isPrimary,
          payerId: policy.payerId,
          linkedPayerName: policy.payer?.name ?? null,
        })),
        procedureCount: encounter.procedures.length,
        estimatedCharges: amount(estimate),
        missingFees: missingFees.map((procedure) => `${procedure.codeSystem} ${procedure.code}`),
      };
    });
  }

  async create(dto: CreateClaimDto, user: AuthenticatedUser, ipAddress?: string) {
    const encounter = await this.prisma.encounter.findFirst({
      where: { id: dto.encounterId, organizationId: user.organizationId },
      include: {
        diagnoses: { orderBy: { sequence: "asc" } },
        procedures: { orderBy: { createdAt: "asc" } },
        appointment: { select: { visitType: true } },
        patient: { select: { policies: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] } } },
      },
    });
    if (!encounter) throw new NotFoundException("Encounter not found.");
    if (encounter.codingStatus !== CodingStatus.CODED) throw new BadRequestException("Only encounters with approved coding can be billed.");
    if (!encounter.procedures.length) throw new BadRequestException("The encounter has no billable services.");
    const { timezone } = await this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { timezone: true } });

    const policy = dto.insurancePolicyId
      ? encounter.patient.policies.find((candidate) => candidate.id === dto.insurancePolicyId)
      : encounter.patient.policies[0];
    if (!policy) {
      throw new BadRequestException(
        dto.insurancePolicyId ? "That policy isn't on this patient's record." : "The patient has no insurance policy. Add one on the patient's record first.",
      );
    }

    // Resolve the payer: the policy's link, the one chosen now, or a name match.
    let payerId = policy.payerId ?? dto.payerId ?? null;
    if (!payerId) {
      const match = await this.prisma.payer.findFirst({
        where: { organizationId: user.organizationId, name: { equals: policy.payerName, mode: "insensitive" } },
        select: { id: true },
      });
      payerId = match?.id ?? null;
    }
    if (!payerId) {
      throw new BadRequestException(`"${policy.payerName}" isn't set up as a payer. Choose the payer, or add it in Billing configuration.`);
    }
    const payer = await this.prisma.payer.findFirst({ where: { id: payerId, organizationId: user.organizationId } });
    if (!payer) throw new NotFoundException("Payer not found.");

    const open = await this.prisma.claim.findFirst({
      where: { organizationId: user.organizationId, encounterId: encounter.id, insurancePolicyId: policy.id, status: { not: S.CLOSED } },
      select: { claimNumber: true },
    });
    if (open) throw new ConflictException(`Claim ${open.claimNumber} is already open for this encounter and policy.`);

    const fees = await this.feeMap(user.organizationId);
    const priorAuthNumber = await this.matchingPriorAuth(user.organizationId, encounter.patientId, encounter.serviceAt, encounter.procedures.map((procedure) => procedure.code));
    const codeBySequence = new Map(encounter.diagnoses.map((diagnosis) => [diagnosis.sequence, diagnosis.code]));
    const placeOfService = encounter.appointment?.visitType === "TELEHEALTH" ? "10" : "11";
    const lines = encounter.procedures.map((procedure, index) => {
      const fee = fees.get(`${procedure.codeSystem}:${procedure.code}`) ?? ZERO;
      return {
        organizationId: user.organizationId,
        lineNumber: index + 1,
        serviceCodeSystem: procedure.codeSystem,
        serviceCode: procedure.code,
        description: procedure.description,
        units: procedure.units,
        modifiers: procedure.modifiers,
        placeOfService,
        chargeAmount: fee.times(procedure.units).toDecimalPlaces(2),
        diagnosisCodes: procedure.diagnosisPointers.map((pointer) => codeBySequence.get(pointer)).filter((code): code is string => Boolean(code)),
      };
    });

    const claimId = await this.prisma.$transaction(async (tx) => {
      if (!policy.payerId) await tx.insurancePolicy.update({ where: { id: policy.id }, data: { payerId: payer.id } });
      const organization = await tx.organization.update({
        where: { id: user.organizationId },
        data: { claimSequence: { increment: 1 } },
        select: { claimSequence: true, claimPrefix: true },
      });
      const claim = await tx.claim.create({
        data: {
          organizationId: user.organizationId,
          patientId: encounter.patientId,
          providerId: encounter.providerId,
          encounterId: encounter.id,
          insurancePolicyId: policy.id,
          payerId: payer.id,
          payerName: payer.name,
          claimNumber: `${organization.claimPrefix}-${String(organization.claimSequence).padStart(6, "0")}`,
          // The date of service sent to the payer.
          serviceDate: calendarDay(encounter.serviceAt, timezone),
          priorAuthNumber,
          billedAmount: sum(lines.map((line) => line.chargeAmount)),
          lines: { createMany: { data: lines.map(({ organizationId: _org, ...line }) => line) } },
        },
        select: { id: true },
      });
      await this.event(tx, user, claim.id, null, S.DRAFT, "SYSTEM", { note: "Created from coded encounter" });
      await recordAudit(tx, user, "CLAIM_CREATED", "Claim", claim.id, { details: { lines: lines.length }, ipAddress });
      return claim.id;
    });
    await this.validateNow(claimId, user);
    return this.get(claimId, user);
  }

  /* ---------- Reads ---------- */

  async list(query: ListClaimsDto, user: AuthenticatedUser) {
    const term = query.q?.trim();
    const claims = await this.prisma.claim.findMany({
      where: {
        NOT: { id: query.after },
        organizationId: user.organizationId,
        ...(query.status?.length ? { status: { in: query.status } } : {}),
        ...(query.patientId ? { patientId: query.patientId } : {}),
        ...(query.payerId ? { payerId: query.payerId } : {}),
        ...(query.assignee === "me" ? { assignedToId: user.id } : query.assignee === "none" ? { assignedToId: null } : query.assignee ? { assignedToId: query.assignee } : {}),
        ...(term
          ? {
              OR: [
                { claimNumber: { contains: term, mode: "insensitive" } },
                { patient: { firstName: { contains: term, mode: "insensitive" } } },
                { patient: { lastName: { contains: term, mode: "insensitive" } } },
              ],
            }
          : {}),
      },
      select: {
        ...readinessSelect,
        claimNumber: true,
        payerName: true,
        billedAmount: true,
        submittedAt: true,
        updatedAt: true,
        patient: { select: { id: true, firstName: true, lastName: true } },
        provider: { select: { fullName: true } },
        assignedTo: { select: { id: true, firstName: true, lastName: true } },
        allocations: { select: { amount: true, adjustment: true, patientResponsibility: true, payment: { select: { source: true, status: true } } } },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      ...(await pageAfter(this.prisma.claim, user.organizationId, query.after, query.limit)),
    });
    const readiness = await this.readiness.forClaims(user.organizationId, claims);
    // Readiness-only fields (payer, policy, lines, validation timestamps) stay out of the list rows.
    return claims.map(({ allocations, validationIssues, billedAmount, assignedTo, ...claim }) => {
      const financials = claimFinancials(billedAmount, allocations);
      const issues = (validationIssues as ClaimIssue[] | null) ?? [];
      return {
        id: claim.id,
        claimNumber: claim.claimNumber,
        status: claim.status,
        serviceDate: claim.serviceDate,
        payerName: claim.payerName,
        submittedAt: claim.submittedAt,
        updatedAt: claim.updatedAt,
        patient: claim.patient,
        provider: claim.provider,
        billedAmount: amount(billedAmount),
        paid: amount(financials.payerPaid),
        insuranceBalance: amount(financials.insuranceBalance),
        errorCount: issues.filter((issue) => issue.level === "error").length,
        warningCount: issues.filter((issue) => issue.level === "warning").length,
        assignedTo: assignedTo ? { id: assignedTo.id, name: name(assignedTo) } : null,
        readiness: readiness.get(claim.id) ?? null,
      };
    });
  }

  async get(id: string, user: AuthenticatedUser) {
    const claim = await this.load(id, user);
    const actorIds = [...new Set(claim.statusEvents.map((event) => (event.details as { by?: string } | null)?.by).filter((value): value is string => Boolean(value)))];
    const [actors, source] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: actorIds }, organizationId: user.organizationId }, select: { id: true, firstName: true, lastName: true } }),
      this.prisma.claim.findFirstOrThrow({ where: { id: claim.id, organizationId: user.organizationId }, select: readinessSelect }),
    ]);
    const actorName = new Map(actors.map((actor) => [actor.id, name(actor)]));
    const readiness = (await this.readiness.forClaims(user.organizationId, [source])).get(claim.id) ?? null;
    return { ...this.present(claim, user, actorName), readiness };
  }

  /** Billing staff and administrators a claim can be assigned to. */
  assignees(user: AuthenticatedUser) {
    return this.prisma.user.findMany({
      where: { organizationId: user.organizationId, role: { in: [UserRole.BILLING_SPECIALIST, UserRole.ADMIN] }, status: UserStatus.ACTIVE },
      select: { id: true, firstName: true, lastName: true, role: true },
      orderBy: [{ role: "desc" }, { lastName: "asc" }],
    });
  }

  /** Assigns the claim to a billing staff member (or clears it) and lets them know. */
  async assign(id: string, assigneeId: string | null, user: AuthenticatedUser, ipAddress?: string) {
    const claim = await this.prisma.claim.findFirst({ where: { id, organizationId: user.organizationId }, select: { id: true, claimNumber: true, assignedToId: true } });
    if (!claim) throw new NotFoundException("Claim not found.");
    if (assigneeId) {
      const assignee = await this.prisma.user.findFirst({
        where: { id: assigneeId, organizationId: user.organizationId, status: UserStatus.ACTIVE, role: { in: [UserRole.BILLING_SPECIALIST, UserRole.ADMIN] } },
        select: { id: true },
      });
      if (!assignee) throw new BadRequestException("Claims can be assigned to active billing staff or administrators.");
    }
    if (claim.assignedToId !== assigneeId) {
      await this.prisma.$transaction(async (tx) => {
        await tx.claim.update({ where: { id: claim.id }, data: { assignedToId: assigneeId } });
        await recordAudit(tx, user, "CLAIM_ASSIGNED", "Claim", claim.id, { details: { assignedToId: assigneeId }, ipAddress });
      });
      if (assigneeId && assigneeId !== user.id) {
        await this.notifications.notifyUser(user.organizationId, assigneeId, {
          type: "CLAIM_ASSIGNED",
          title: `Claim ${claim.claimNumber} was assigned to you`,
          link: `/dashboard/billing/claims/${claim.id}`,
        });
      }
    }
    return this.get(claim.id, user);
  }

  private async load(id: string, user: AuthenticatedUser, client: Tx | PrismaService = this.prisma): Promise<ClaimDetail> {
    const claim = await client.claim.findFirst({ where: { id, organizationId: user.organizationId }, include: detailInclude });
    if (!claim) throw new NotFoundException("Claim not found.");
    return claim;
  }

  /* ---------- Editing & validation ---------- */

  async updateLines(id: string, dto: UpdateClaimLinesDto, user: AuthenticatedUser, ipAddress?: string) {
    const claim = await this.load(id, user);
    if (!EDITABLE_CLAIM_STATUSES.includes(claim.status)) throw new BadRequestException("This claim can't be edited in its current status.");
    const byId = new Map(claim.lines.map((line) => [line.id, line]));
    if (dto.lines.length !== claim.lines.length || dto.lines.some((line) => !byId.has(line.id))) {
      throw new BadRequestException("Send every line of the claim. Services come from the coded encounter.");
    }
    for (const line of dto.lines) {
      const modifiers = line.modifiers.map((modifier) => modifier.trim().toUpperCase()).filter(Boolean);
      if (modifiers.some((modifier) => !isModifierFormat(modifier))) throw new BadRequestException("Modifiers are 2 letters or digits.");
      line.modifiers = [...new Set(modifiers)];
    }
    // Drug lines: NDC in 11-digit form with a unit and quantity, or nothing.
    const ndc = new Map<string, { ndcCode: string | null; ndcUnit: string | null; ndcQuantity: Prisma.Decimal | null } | undefined>();
    for (const line of dto.lines) {
      if (line.ndcCode === undefined) continue;
      if (!line.ndcCode.trim()) {
        ndc.set(line.id, { ndcCode: null, ndcUnit: null, ndcQuantity: null });
        continue;
      }
      const code = normalizeNdc(line.ndcCode);
      const label = `Line ${byId.get(line.id)!.lineNumber}`;
      if (!code) throw new BadRequestException(`${label}: enter the NDC as printed on the package (for example 0409-4888-02) or as 11 digits.`);
      const unit = (line.ndcUnit ?? "").toUpperCase();
      if (!(unit in NDC_UNITS)) throw new BadRequestException(`${label}: choose the NDC unit (UN, ML, GR, F2 or ME).`);
      if (!line.ndcQuantity || line.ndcQuantity <= 0) throw new BadRequestException(`${label}: enter the NDC quantity given.`);
      ndc.set(line.id, { ndcCode: code, ndcUnit: unit, ndcQuantity: new Prisma.Decimal(line.ndcQuantity) });
    }
    // Revenue codes (institutional claims) are 4 digits; "510" is taken as 0510.
    const revenue = new Map<string, string | null>();
    for (const line of dto.lines) {
      if (line.revenueCode === undefined) continue;
      const value = line.revenueCode.trim();
      revenue.set(line.id, value ? value.padStart(4, "0") : null);
    }

    await this.prisma.$transaction(async (tx) => {
      for (const line of dto.lines) {
        await tx.claimLine.update({
          where: { id: line.id },
          data: {
            chargeAmount: new Prisma.Decimal(line.chargeAmount),
            units: new Prisma.Decimal(line.units),
            modifiers: line.modifiers,
            placeOfService: line.placeOfService ?? byId.get(line.id)!.placeOfService,
            ...(ndc.get(line.id) ?? {}),
            ...(revenue.has(line.id) ? { revenueCode: revenue.get(line.id) } : {}),
          },
        });
      }
      await tx.claim.update({
        where: { id: claim.id },
        data: { billedAmount: sum(dto.lines.map((line) => new Prisma.Decimal(line.chargeAmount))) },
      });
      await recordAudit(tx, user, "CLAIM_LINES_UPDATED", "Claim", claim.id, { details: { lines: dto.lines.length }, ipAddress });
    });
    await this.validateNow(claim.id, user);
    return this.get(claim.id, user);
  }

  async validate(id: string, user: AuthenticatedUser) {
    const claim = await this.load(id, user);
    if (!EDITABLE_CLAIM_STATUSES.includes(claim.status)) throw new BadRequestException("Only claims that haven't been submitted are validated here.");
    await this.validateNow(claim.id, user);
    return this.get(claim.id, user);
  }

  /**
   * Nightly re-check: re-runs the claim checks on every claim that hasn't been
   * submitted, so time-based problems (filing deadlines, coverage dates, new
   * denial patterns) surface without anyone opening the claim.
   */
  async recheckOpenClaims(organizationId: string) {
    const claims = await this.prisma.claim.findMany({
      where: { organizationId, status: { in: EDITABLE_CLAIM_STATUSES } },
      select: { id: true, status: true },
    });
    let changed = 0;
    for (const claim of claims) {
      await this.validateNow(claim.id, { organizationId, id: null });
      const after = await this.prisma.claim.findUnique({ where: { id: claim.id }, select: { status: true } });
      if (after && after.status !== claim.status) changed += 1;
    }
    return { checked: claims.length, changed };
  }

  /** Runs the scrubber, stores the result, and moves an editable claim to review or back to fixing. */
  private async validateNow(id: string, user: Actor) {
    const claim = await this.prisma.claim.findFirst({ where: { id, organizationId: user.organizationId }, include: scrubInclude });
    if (!claim) throw new NotFoundException("Claim not found.");
    const rules = await this.prisma.claimRule.findMany({ where: { organizationId: user.organizationId, active: true } });
    const issues = [
      ...scrubClaim(claim, await this.duplicateCount(claim.id, user)),
      ...applyClaimRules(claim, rules),
      ...(await this.denialInsights.patternWarnings(user.organizationId, {
        id: claim.id,
        payerId: claim.payerId,
        payerName: claim.payerName,
        codes: [...new Set(claim.lines.map((line) => line.serviceCode))],
      })),
    ];
    const next = issues.some((issue) => issue.level === "error") ? S.VALIDATION_FAILED : S.READY_FOR_REVIEW;

    await this.prisma.$transaction(async (tx) => {
      await tx.claim.update({
        where: { id },
        data: {
          validationIssues: issues as unknown as Prisma.InputJsonValue,
          validatedAt: new Date(),
          ...(EDITABLE_CLAIM_STATUSES.includes(claim.status) ? { status: next, approvedAt: null, approvedById: null } : {}),
        },
      });
      if (EDITABLE_CLAIM_STATUSES.includes(claim.status) && claim.status !== next) {
        await this.event(tx, user, id, claim.status, next, "VALIDATION", {
          errors: issues.filter((issue) => issue.level === "error").length,
          warnings: issues.filter((issue) => issue.level === "warning").length,
        });
      }
    });
    return issues;
  }

  private async duplicateCount(claimId: string, user: Actor) {
    const claim = await this.prisma.claim.findFirst({
      where: { id: claimId, organizationId: user.organizationId },
      select: { patientId: true, serviceDate: true, primaryClaimId: true, lines: { select: { serviceCode: true } } },
    });
    if (!claim) return 0;
    // Claims in the same coordination-of-benefits chain re-bill the same visit on purpose.
    const day = new Date(claim.serviceDate);
    day.setUTCHours(0, 0, 0, 0);
    return this.prisma.claim.count({
      where: {
        organizationId: user.organizationId,
        id: { notIn: [claimId, ...(claim.primaryClaimId ? [claim.primaryClaimId] : [])] },
        OR: [{ primaryClaimId: null }, { primaryClaimId: { not: claimId } }],
        patientId: claim.patientId,
        status: { not: S.CLOSED },
        serviceDate: { gte: day, lt: new Date(day.getTime() + 86_400_000) },
        lines: { some: { serviceCode: { in: claim.lines.map((line) => line.serviceCode) } } },
      },
    });
  }

  /* ---------- Workflow ---------- */

  async approve(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const claim = await this.load(id, user);
    if (claim.status !== S.READY_FOR_REVIEW) throw new BadRequestException("Only claims ready for review can be approved.");
    const issues = await this.validateNow(claim.id, user);
    if (issues.some((issue) => issue.level === "error")) throw new BadRequestException("The claim no longer passes validation. Review the issues.");
    await this.prisma.$transaction(async (tx) => {
      await this.transition(tx, user, claim.id, S.READY_FOR_REVIEW, S.APPROVED, "USER", {}, { approvedAt: new Date(), approvedById: user.id });
      await recordAudit(tx, user, "CLAIM_APPROVED", "Claim", claim.id, { ipAddress });
    });
    return this.get(claim.id, user);
  }

  /** Staff submitted the claim outside MedSync (payer portal or paper) and record that fact. */
  async recordSubmission(id: string, dto: RecordSubmissionDto, user: AuthenticatedUser, ipAddress?: string) {
    const claim = await this.load(id, user);
    if (claim.status !== S.APPROVED) throw new BadRequestException("Approve the claim before recording its submission.");
    const submittedAt = this.pastOrToday(dto.submittedOn, "The submission date");
    await this.prisma.$transaction(async (tx) => {
      await this.transition(
        tx, user, claim.id, S.APPROVED, S.SUBMITTED, "MANUAL",
        { channel: dto.channel, note: dto.note?.trim() || undefined },
        { submittedAt, submissionMethod: "MANUAL", externalReference: dto.reference?.trim() || claim.externalReference },
        dto.reference?.trim(),
      );
      await recordAudit(tx, user, "CLAIM_SUBMISSION_RECORDED", "Claim", claim.id, { details: { channel: dto.channel }, ipAddress });
    });
    return this.get(claim.id, user);
  }

  /** A response the payer gave (portal status, letter, EOB), entered by staff with its source. */
  async recordResponse(id: string, dto: RecordResponseDto, user: AuthenticatedUser, ipAddress?: string) {
    const claim = await this.load(id, user);
    const allowedFrom = RESPONSE_TRANSITIONS[dto.type];
    if (!allowedFrom.includes(claim.status)) throw new BadRequestException(`A ${dto.type.toLowerCase().replace("_", " ")} response can't be recorded for a claim that is ${claim.status.toLowerCase().replace(/_/g, " ")}.`);
    if ((dto.type === "REJECTED" || dto.type === "DENIED") && !dto.reason?.trim()) {
      throw new BadRequestException("Enter the payer's reason.");
    }
    const receivedAt = this.pastOrToday(dto.receivedOn, "The response date");
    const target = S[dto.type];

    await this.prisma.$transaction(async (tx) => {
      await this.transition(
        tx, user, claim.id, claim.status, target, "MANUAL",
        { source: dto.source.trim(), receivedOn: dto.receivedOn, reason: dto.reason?.trim(), reasonCode: dto.reasonCode?.trim() },
        dto.payerClaimNumber?.trim() ? { externalReference: dto.payerClaimNumber.trim() } : {},
        dto.payerClaimNumber?.trim(),
      );
      if (dto.type === "DENIED") {
        const financials = claimFinancials(claim.billedAmount, claim.allocations);
        await tx.denial.create({
          data: {
            organizationId: user.organizationId,
            claimId: claim.id,
            reasonCode: dto.reasonCode?.trim().toUpperCase() || null,
            groupCode: dto.groupCode ?? null,
            payerReason: dto.reason!.trim(),
            deniedAmount: dto.deniedAmount !== undefined ? new Prisma.Decimal(dto.deniedAmount) : financials.insuranceBalance,
            appealDueAt: dto.appealDueOn ? new Date(`${dto.appealDueOn}T00:00:00Z`) : null,
            recordedById: user.id,
            createdAt: receivedAt,
          },
        });
      }
      await recordAudit(tx, user, "CLAIM_RESPONSE_RECORDED", "Claim", claim.id, { details: { type: dto.type }, ipAddress });
    });

    if (dto.type === "DENIED" || dto.type === "REJECTED") {
      await this.notifications.notifyRoles(user.organizationId, [UserRole.BILLING_SPECIALIST], {
        type: dto.type === "DENIED" ? "CLAIM_DENIED" : "CLAIM_REJECTED",
        title: `Claim ${claim.claimNumber} ${dto.type === "DENIED" ? "denied" : "rejected"}`,
        body: `${claim.payerName}: ${dto.reason!.trim().slice(0, 140)}`,
        link: `/dashboard/billing/claims/${claim.id}`,
      });
    }
    return this.get(claim.id, user);
  }

  /** Reopen a rejected or denied claim for correction and resubmission. */
  async correct(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const claim = await this.load(id, user);
    if (claim.status !== S.REJECTED && claim.status !== S.DENIED) throw new BadRequestException("Only rejected or denied claims are corrected.");
    await this.prisma.$transaction(async (tx) => {
      await this.transition(tx, user, claim.id, claim.status, S.CORRECTED, "USER", {}, {
        approvedAt: null, approvedById: null, submittedAt: null, submissionMethod: null,
      });
      await recordAudit(tx, user, "CLAIM_CORRECTION_STARTED", "Claim", claim.id, { ipAddress });
    });
    return this.get(claim.id, user);
  }

  async close(id: string, dto: CloseClaimDto, user: AuthenticatedUser, ipAddress?: string) {
    const claim = await this.load(id, user);
    if (!CLOSABLE_CLAIM_STATUSES.includes(claim.status)) throw new BadRequestException("This claim can't be closed in its current status.");
    if (claim.allocations.some((allocation) => allocation.payment.status === "RECEIVED")) {
      throw new BadRequestException("A payment that hasn't been posted is allocated to this claim. Post or change it first.");
    }
    if (claim.followingClaims.some((following) => following.status !== S.CLOSED)) {
      throw new BadRequestException("Close the claim to the next payer first.");
    }
    await this.prisma.$transaction(async (tx) => {
      await this.transition(tx, user, claim.id, claim.status, S.CLOSED, "USER", { reason: dto.reason.trim() }, { closedReason: dto.reason.trim() });
      if (claim.primaryClaimId) {
        // What this payer didn't cover goes back to the patient on the earlier claim.
        const uncovered = claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary).insuranceBalance;
        const primary = await tx.claim.findFirst({ where: { id: claim.primaryClaimId, organizationId: user.organizationId }, select: { transferredToSecondary: true } });
        if (primary) {
          const next = money(primary.transferredToSecondary).minus(uncovered);
          await tx.claim.update({ where: { id: claim.primaryClaimId }, data: { transferredToSecondary: next.lt(ZERO) ? ZERO : next } });
        }
      }
      await recordAudit(tx, user, "CLAIM_CLOSED", "Claim", claim.id, { ipAddress });
    });
    return this.get(claim.id, user);
  }

  /**
   * After payments post or reverse: PAID when the payer owes nothing more, PARTIALLY_PAID
   * when they've processed part of it, otherwise back to the last non-payment status.
   */
  async applyPaymentStatus(tx: Tx, user: AuthenticatedUser, claimIds: string[], reference: string) {
    for (const claimId of [...new Set(claimIds)]) {
      const claim = await tx.claim.findFirst({
        where: { id: claimId, organizationId: user.organizationId },
        include: { allocations: allocationInclude, statusEvents: { orderBy: { createdAt: "desc" }, select: { toStatus: true } } },
      });
      if (!claim || claim.status === S.CLOSED) continue;
      const financials = claimFinancials(claim.billedAmount, claim.allocations);
      let next: ClaimStatus;
      if (financials.processed) {
        next = financials.insuranceBalance.lte(ZERO) ? S.PAID : S.PARTIALLY_PAID;
      } else if (PAYMENT_STATUSES.includes(claim.status)) {
        next = claim.statusEvents.find((event) => !PAYMENT_STATUSES.includes(event.toStatus))?.toStatus ?? S.SUBMITTED;
      } else {
        continue;
      }
      if (next !== claim.status) {
        await this.transition(tx, user, claim.id, claim.status, next, "PAYMENT", {
          payerPaid: amount(financials.payerPaid),
          insuranceBalance: amount(financials.insuranceBalance),
        }, {}, reference);
      }
    }
  }

  /* ---------- Coordination of benefits ---------- */

  /**
   * Bills what the earlier payer left (the patient responsibility still unpaid) to the
   * patient's next insurance. The amount moves from the patient's balance on the earlier
   * claim to the new claim, and comes back if the new claim closes unpaid.
   */
  async createSecondary(id: string, policyId: string | undefined, user: AuthenticatedUser, ipAddress?: string) {
    const primary = await this.load(id, user);
    const nextSequence = NEXT_SEQUENCE[primary.payerSequence];
    if (!nextSequence) throw new BadRequestException("A tertiary claim is the last payer in the chain.");
    if (primary.status === S.CLOSED) throw new BadRequestException("This claim is closed.");
    if (primary.followingClaims.some((claim) => claim.status !== S.CLOSED)) throw new ConflictException("A claim to the next payer is already open.");
    const financials = claimFinancials(primary.billedAmount, primary.allocations, primary.refunds, primary.transferredToSecondary);
    if (!financials.processed) throw new BadRequestException("Post this payer's payment or adjustment first, so the next payer can see what it paid.");
    const crossover = financials.patientBalance;
    if (crossover.lte(ZERO)) throw new BadRequestException("Nothing is left for another payer: the patient owes nothing on this claim.");

    const policies = await this.prisma.insurancePolicy.findMany({
      where: { organizationId: user.organizationId, patientId: primary.patientId },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    });
    const used = new Set([primary.insurancePolicyId, primary.primaryClaim?.insurancePolicyId].filter(Boolean));
    const policy = policyId ? policies.find((candidate) => candidate.id === policyId) : policies.find((candidate) => !used.has(candidate.id));
    if (!policy) throw new BadRequestException("Add the patient's other insurance policy on their record first.");
    if (used.has(policy.id)) throw new BadRequestException("Choose a different policy from the one already billed.");

    let payerId = policy.payerId;
    if (!payerId) {
      const match = await this.prisma.payer.findFirst({ where: { organizationId: user.organizationId, name: { equals: policy.payerName, mode: "insensitive" } }, select: { id: true } });
      payerId = match?.id ?? null;
    }
    if (!payerId) throw new BadRequestException(`"${policy.payerName}" isn't set up as a payer. Add it in Billing configuration.`);
    const payer = await this.prisma.payer.findFirst({ where: { id: payerId, organizationId: user.organizationId } });
    if (!payer) throw new NotFoundException("Payer not found.");

    const cob = await this.cobFor(primary, financials);

    const claimId = await this.prisma.$transaction(async (tx) => {
      if (!policy.payerId) await tx.insurancePolicy.update({ where: { id: policy.id }, data: { payerId: payer.id } });
      const organization = await tx.organization.update({
        where: { id: user.organizationId },
        data: { claimSequence: { increment: 1 } },
        select: { claimSequence: true, claimPrefix: true },
      });
      const claim = await tx.claim.create({
        data: {
          organizationId: user.organizationId,
          patientId: primary.patientId,
          providerId: primary.providerId,
          encounterId: primary.encounterId,
          insurancePolicyId: policy.id,
          payerId: payer.id,
          payerName: payer.name,
          claimNumber: `${organization.claimPrefix}-${String(organization.claimSequence).padStart(6, "0")}`,
          serviceDate: primary.serviceDate,
          billedAmount: crossover,
          payerSequence: nextSequence,
          primaryClaimId: primary.id,
          priorPayerPaid: money(primary.priorPayerPaid).plus(financials.payerPaid),
          priorAdjustments: money(primary.priorAdjustments).plus(financials.adjustments),
          cobDetails: cob as unknown as Prisma.InputJsonValue,
          priorAuthNumber: primary.priorAuthNumber,
          referringProviderName: primary.referringProviderName,
          referringProviderNpi: primary.referringProviderNpi,
          referringProviderQualifier: primary.referringProviderQualifier,
          claimType: primary.claimType,
          institutional: (primary.institutional ?? undefined) as Prisma.InputJsonValue | undefined,
          lines: {
            createMany: {
              data: primary.lines.map((line) => ({
                revenueCode: line.revenueCode,
                lineNumber: line.lineNumber,
                serviceCodeSystem: line.serviceCodeSystem,
                serviceCode: line.serviceCode,
                description: line.description,
                units: line.units,
                modifiers: line.modifiers,
                placeOfService: line.placeOfService,
                chargeAmount: line.chargeAmount,
                diagnosisCodes: line.diagnosisCodes,
                ndcCode: line.ndcCode,
                ndcUnit: line.ndcUnit,
                ndcQuantity: line.ndcQuantity,
              })),
            },
          },
        },
        select: { id: true },
      });
      await tx.claim.update({ where: { id: primary.id }, data: { transferredToSecondary: money(primary.transferredToSecondary).plus(crossover) } });
      await this.event(tx, user, claim.id, null, S.DRAFT, "SYSTEM", { note: `${nextSequence.toLowerCase()} claim after ${primary.claimNumber}`, crossover: amount(crossover) });
      await recordAudit(tx, user, "CLAIM_SECONDARY_CREATED", "Claim", claim.id, { details: { primaryClaimId: primary.id, amount: amount(crossover) }, ipAddress });
      return claim.id;
    });
    await this.validateNow(claimId, user);
    return this.get(claimId, user);
  }

  /** The earlier payer's adjudication, for the next payer: from an imported ERA when we have one. */
  private async cobFor(primary: ClaimDetail, financials: ReturnType<typeof claimFinancials>): Promise<CobDetails> {
    const policy = primary.insurancePolicyId
      ? await this.prisma.insurancePolicy.findFirst({
          where: { id: primary.insurancePolicyId, organizationId: primary.organizationId },
          select: { memberId: true, groupNumber: true, policyHolder: true, relationship: true },
        })
      : null;
    const posted = primary.allocations.filter((allocation) => allocation.payment.source === "PAYER" && ["POSTED", "RECONCILED"].includes(allocation.payment.status));
    const lastPaid = posted.map((allocation) => allocation.payment.paymentDate).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

    // Detailed adjustments are recorded on the claim when an 835 is posted.
    const eraEvent = [...primary.statusEvents].reverse().find((event) => Array.isArray((event.details as { adjustments?: unknown } | null)?.adjustments));
    let adjustments: CobDetails["adjustments"];
    if (eraEvent) {
      adjustments = (eraEvent.details as { adjustments: Array<{ group: string; reason: string; amount: number }> }).adjustments.map((row) => ({
        group: row.group, reason: row.reason, amount: Number(row.amount).toFixed(2),
      }));
    } else {
      adjustments = [
        ...posted.filter((allocation) => !money(allocation.adjustment).isZero()).map((allocation) => ({
          group: allocation.adjustmentGroup ?? "CO",
          reason: allocation.adjustmentReason ?? "45",
          amount: amount(money(allocation.adjustment)),
        })),
        // Without an ERA the patient-responsibility total is known but not its reason; coinsurance (2) is assumed.
        ...(financials.patientResponsibility.gt(ZERO) ? [{ group: "PR", reason: "2", amount: amount(financials.patientResponsibility) }] : []),
      ];
    }
    const payerType = primary.payerId
      ? (await this.prisma.payer.findFirst({ where: { id: primary.payerId, organizationId: primary.organizationId }, select: { type: true } }))?.type ?? null
      : null;
    const detail = eraEvent ? cobLines(eraEvent.details as RemittanceDetail, primary.lines, financials.payerPaid) : null;
    return {
      payerType,
      ...(detail ?? {}),
      previous: (primary.cobDetails as CobDetails | null) ?? null,
      payerName: primary.payer?.name ?? primary.payerName,
      payerCode: primary.payer?.payerCode ?? null,
      payerSequence: primary.payerSequence,
      memberId: policy?.memberId ?? null,
      groupNumber: policy?.groupNumber ?? null,
      policyHolder: policy?.policyHolder ?? null,
      relationship: !policy?.relationship || /self/i.test(policy.relationship) ? "18" : "G8",
      paidDate: lastPaid ? lastPaid.toISOString().slice(0, 10) : null,
      paid: amount(financials.payerPaid),
      adjustments,
    };
  }

  /** Prior authorization number for a new claim: an approved auth covering the date and one of the services. */
  async matchingPriorAuth(organizationId: string, patientId: string, serviceAt: Date, codes: string[]) {
    const auths = await this.prisma.priorAuthorization.findMany({
      where: {
        organizationId, patientId, status: "APPROVED", authNumber: { not: null },
        AND: [
          { OR: [{ startDate: null }, { startDate: { lte: serviceAt } }] },
          { OR: [{ endDate: null }, { endDate: { gte: new Date(serviceAt.getTime() - 86_400_000) } }] },
        ],
      },
      orderBy: { createdAt: "desc" },
      select: { authNumber: true, serviceCodes: true },
    });
    const match = auths.find((auth) => !auth.serviceCodes.length || auth.serviceCodes.some((code) => codes.includes(code)));
    return match?.authNumber ?? null;
  }

  /** Staff edit the prior authorization number on a claim that hasn't been submitted. */
  async setPriorAuthNumber(id: string, value: string | null, user: AuthenticatedUser, ipAddress?: string) {
    const claim = await this.load(id, user);
    if (!EDITABLE_CLAIM_STATUSES.includes(claim.status)) throw new BadRequestException("This claim can't be edited in its current status.");
    await this.prisma.$transaction(async (tx) => {
      await tx.claim.update({ where: { id: claim.id }, data: { priorAuthNumber: value?.trim() || null } });
      await recordAudit(tx, user, "CLAIM_PRIOR_AUTH_SET", "Claim", claim.id, { ipAddress });
    });
    await this.validateNow(claim.id, user);
    return this.get(claim.id, user);
  }

  /** Referring, ordering or supervising provider (CMS-1500 box 17). Empty name clears it. */
  async setReferringProvider(id: string, dto: ReferringProviderDto, user: AuthenticatedUser, ipAddress?: string) {
    const claim = await this.load(id, user);
    if (!EDITABLE_CLAIM_STATUSES.includes(claim.status)) throw new BadRequestException("This claim can't be edited in its current status.");
    const name = dto.name?.trim().replace(/\s+/g, " ") ?? "";
    let data: { referringProviderName: string | null; referringProviderNpi: string | null; referringProviderQualifier: string | null };
    if (!name) {
      data = { referringProviderName: null, referringProviderNpi: null, referringProviderQualifier: null };
    } else {
      const npi = (dto.npi ?? "").replace(/\D/g, "");
      if (!isValidNpi(npi)) throw new BadRequestException("Enter the referring provider's 10-digit NPI. Look it up on the NPPES registry if you don't have it.");
      const qualifier = (dto.qualifier ?? "DN").toUpperCase();
      if (!(qualifier in REFERRING_QUALIFIERS)) throw new BadRequestException("Choose referring, ordering or supervising provider.");
      data = { referringProviderName: name, referringProviderNpi: npi, referringProviderQualifier: qualifier };
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.claim.update({ where: { id: claim.id }, data });
      await recordAudit(tx, user, "CLAIM_REFERRING_PROVIDER_SET", "Claim", claim.id, { details: { cleared: !name }, ipAddress });
    });
    await this.validateNow(claim.id, user);
    return this.get(claim.id, user);
  }

  /**
   * Bills the claim on a UB-04 / 837I (institutional) or back on a CMS-1500 / 837P
   * (professional). Switching to institutional fills blank line revenue codes with a
   * suggestion the biller can change. Details are kept when switching back.
   */
  async setInstitutional(id: string, dto: InstitutionalClaimDto, user: AuthenticatedUser, ipAddress?: string) {
    const claim = await this.load(id, user);
    if (!EDITABLE_CLAIM_STATUSES.includes(claim.status)) throw new BadRequestException("This claim can't be edited in its current status.");
    const { claimType, ...input } = dto;
    let details = (claim.institutional as InstitutionalDetails | null) ?? null;
    if (claimType === "INSTITUTIONAL") {
      details = normalizeInstitutional(input, details ?? defaultInstitutional(claim.serviceDate, input.facilityCode));
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.claim.update({
        where: { id: claim.id },
        data: { claimType, institutional: (details ?? undefined) as Prisma.InputJsonValue | undefined },
      });
      if (claimType === "INSTITUTIONAL" && details) {
        for (const line of claim.lines) {
          if (line.revenueCode) continue;
          const suggestion = suggestRevenueCode(line.serviceCodeSystem, line.serviceCode, details.facilityCode);
          if (suggestion) await tx.claimLine.update({ where: { id: line.id }, data: { revenueCode: suggestion } });
        }
      }
      await recordAudit(tx, user, "CLAIM_TYPE_SET", "Claim", claim.id, { details: { claimType, facilityCode: details?.facilityCode ?? null }, ipAddress });
    });
    await this.validateNow(claim.id, user);
    return this.get(claim.id, user);
  }

  /** Claims in an 837 batch move from APPROVED to SUBMITTED inside the batch's transaction. */
  async markSubmittedElectronically(tx: Tx, user: AuthenticatedUser, claimId: string, batch: { id: string; controlNumber: number; fileName: string }) {
    await this.transition(
      tx, user, claimId, S.APPROVED, S.SUBMITTED, "EDI_837",
      { batch: batch.controlNumber, file: batch.fileName },
      { submittedAt: new Date(), submissionMethod: "EDI_FILE", submissionBatchId: batch.id },
      String(batch.controlNumber),
    );
  }

  /** Notes an imported remittance on the claim's history (status unchanged), with its adjustment detail. */
  async recordRemittanceEvent(tx: Tx, user: AuthenticatedUser, claimId: string, details: Record<string, unknown>, externalReference?: string) {
    await this.recordEdiEvent(tx, user, claimId, "EDI_835", details, externalReference);
  }

  /** Notes an electronic response (835, 277, 999) on the claim's history without changing its status. */
  async recordEdiEvent(tx: Tx, user: AuthenticatedUser, claimId: string, source: string, details: Record<string, unknown>, externalReference?: string) {
    const claim = await tx.claim.findFirst({ where: { id: claimId, organizationId: user.organizationId }, select: { status: true } });
    if (!claim) return;
    await this.event(tx, user, claimId, claim.status, claim.status, source, details, externalReference);
  }

  /* ---------- Helpers ---------- */

  /** Conditional on the status we read, so two people can't move the same claim at once. */
  private async transition(
    tx: Tx,
    user: AuthenticatedUser,
    claimId: string,
    from: ClaimStatus,
    to: ClaimStatus,
    source: string,
    details: Record<string, unknown>,
    data: Prisma.ClaimUncheckedUpdateManyInput = {},
    externalReference?: string,
  ) {
    const updated = await tx.claim.updateMany({ where: { id: claimId, organizationId: user.organizationId, status: from }, data: { ...data, status: to } });
    if (updated.count !== 1) throw new ConflictException("The claim was just changed by someone else. Refresh and try again.");
    await this.event(tx, user, claimId, from, to, source, details, externalReference);
  }

  private event(
    tx: Tx,
    user: Actor,
    claimId: string,
    from: ClaimStatus | null,
    to: ClaimStatus,
    source: string,
    details: Record<string, unknown>,
    externalReference?: string,
  ) {
    return tx.claimStatusEvent.create({
      data: {
        organizationId: user.organizationId,
        claimId,
        fromStatus: from,
        toStatus: to,
        source,
        externalReference: externalReference || null,
        details: JSON.parse(JSON.stringify(user.id ? { ...details, by: user.id } : { ...details, automated: true })) as Prisma.InputJsonValue,
      },
    });
  }

  private async feeMap(organizationId: string) {
    const fees = await this.prisma.feeScheduleItem.findMany({ where: { organizationId, active: true }, select: { codeSystem: true, code: true, amount: true } });
    return new Map(fees.map((fee) => [`${fee.codeSystem}:${fee.code}`, money(fee.amount)]));
  }

  private pastOrToday(date: string, label: string): Date {
    const value = new Date(`${date}T12:00:00Z`);
    if (Number.isNaN(value.getTime())) throw new BadRequestException(`${label} isn't a valid date.`);
    if (value.getTime() > Date.now() + 86_400_000) throw new BadRequestException(`${label} can't be in the future.`);
    return value;
  }

  /** Saved UB-04 details with readable labels, or null if the claim was never made institutional. */
  private presentInstitutional(claim: ClaimDetail) {
    const details = claim.institutional as InstitutionalDetails | null;
    if (!details) return null;
    return {
      ...details,
      typeOfBill: typeOfBill(details, claimFrequencyCode(claim)),
      inpatient: isInpatient(details.facilityCode),
      labels: {
        facility: FACILITY_TYPES[details.facilityCode] ?? null,
        admissionType: details.admissionType ? ADMISSION_TYPES[details.admissionType] ?? null : null,
        admissionSource: details.admissionSource ? ADMISSION_SOURCES[details.admissionSource] ?? null : null,
        patientStatus: PATIENT_STATUSES[details.patientStatus] ?? null,
      },
    };
  }

  private present(claim: ClaimDetail, user: AuthenticatedUser, actorName: Map<string, string | null>) {
    const financials = claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary);
    const issues = (claim.validationIssues as ClaimIssue[] | null) ?? [];
    const canWrite = user.permissions.includes(Permission.ClaimsWrite);
    const canSubmit = user.permissions.includes(Permission.ClaimsSubmit);
    const diagnoses = claim.encounter?.diagnoses ?? [];

    return {
      id: claim.id,
      claimNumber: claim.claimNumber,
      status: claim.status,
      serviceDate: claim.serviceDate,
      payerName: claim.payerName,
      payer: claim.payer ? { id: claim.payer.id, name: claim.payer.name, payerCode: claim.payer.payerCode } : null,
      patient: { id: claim.patient.id, firstName: claim.patient.firstName, lastName: claim.patient.lastName, dateOfBirth: claim.patient.dateOfBirth },
      provider: { id: claim.provider.id, fullName: claim.provider.fullName, npi: claim.provider.npi },
      encounterId: claim.encounter?.id ?? null,
      policy: claim.insurancePolicy ? { id: claim.insurancePolicy.id, memberId: claim.insurancePolicy.memberId, payerName: claim.insurancePolicy.payerName } : null,
      diagnoses: diagnoses
        .slice()
        .sort((a, b) => a.sequence - b.sequence)
        .map((diagnosis) => ({ sequence: diagnosis.sequence, code: diagnosis.code, display: displayCode("ICD10CM", diagnosis.code) })),
      lines: claim.lines.map((line) => ({
        id: line.id,
        lineNumber: line.lineNumber,
        codeSystem: line.serviceCodeSystem,
        code: line.serviceCode,
        description: line.description,
        units: Number(line.units),
        modifiers: line.modifiers,
        placeOfService: line.placeOfService,
        chargeAmount: amount(money(line.chargeAmount)),
        diagnosisCodes: line.diagnosisCodes.map((code) => displayCode("ICD10CM", code)),
        ndc: line.ndcCode ? { code: formatNdc(line.ndcCode), unit: line.ndcUnit, quantity: line.ndcQuantity === null ? null : Number(line.ndcQuantity) } : null,
        revenueCode: line.revenueCode,
      })),
      claimType: claim.claimType as "PROFESSIONAL" | "INSTITUTIONAL",
      institutional: this.presentInstitutional(claim),
      billedAmount: amount(financials.billed),
      financials: {
        payerPaid: amount(financials.payerPaid),
        adjustments: amount(financials.adjustments),
        patientResponsibility: amount(financials.patientResponsibility),
        patientPaid: amount(financials.patientPaid),
        insuranceBalance: amount(financials.insuranceBalance),
        refunded: amount(financials.refunded),
        patientBalance: amount(financials.patientBalance),
      },
      refunds: claim.refunds.map((refund) => ({
        id: refund.id,
        amount: amount(money(refund.amount)),
        reason: refund.reason,
        method: refund.method,
        reference: refund.reference,
        status: refund.status,
        issuedAt: refund.issuedAt,
      })),
      issues,
      validatedAt: claim.validatedAt,
      approvedAt: claim.approvedAt,
      approvedBy: name(claim.approvedBy),
      submissionMethod: claim.submissionMethod,
      submittedAt: claim.submittedAt,
      externalReference: claim.externalReference,
      closedReason: claim.closedReason,
      payerSequence: claim.payerSequence,
      priorAuthNumber: claim.priorAuthNumber,
      referringProvider: claim.referringProviderName
        ? { name: claim.referringProviderName, npi: claim.referringProviderNpi, qualifier: claim.referringProviderQualifier ?? "DN" }
        : null,
      priorPayerPaid: amount(money(claim.priorPayerPaid)),
      transferredToSecondary: amount(money(claim.transferredToSecondary)),
      primaryClaim: claim.primaryClaim ? { id: claim.primaryClaim.id, claimNumber: claim.primaryClaim.claimNumber, payerName: claim.primaryClaim.payerName, payerSequence: claim.primaryClaim.payerSequence } : null,
      followingClaims: claim.followingClaims,
      attachments: claim.attachments.map((attachment) => ({
        id: attachment.id,
        fileName: attachment.fileName,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
        reportType: attachment.reportType,
        description: attachment.description,
        createdAt: attachment.createdAt,
      })),
      assignedTo: claim.assignedTo ? { id: claim.assignedTo.id, name: name(claim.assignedTo) } : null,
      events: claim.statusEvents.map((event) => {
        const details = (event.details ?? {}) as Record<string, unknown> & { by?: string };
        return {
          id: event.id,
          fromStatus: event.fromStatus,
          toStatus: event.toStatus,
          source: event.source,
          externalReference: event.externalReference,
          details: Object.fromEntries(Object.entries(details).filter(([key]) => key !== "by")),
          by: details.by ? actorName.get(details.by) ?? null : null,
          createdAt: event.createdAt,
        };
      }),
      payments: claim.allocations.map((allocation) => ({
        id: allocation.id,
        paymentId: allocation.payment.id,
        reference: allocation.payment.reference,
        source: allocation.payment.source,
        status: allocation.payment.status,
        paymentDate: allocation.payment.paymentDate,
        payerName: allocation.payment.payerName,
        amount: amount(money(allocation.amount)),
        adjustment: amount(money(allocation.adjustment)),
        adjustmentGroup: allocation.adjustmentGroup,
        adjustmentReason: allocation.adjustmentReason,
        patientResponsibility: amount(money(allocation.patientResponsibility)),
      })),
      denials: claim.denials.map((denial) => ({
        id: denial.id,
        reasonCode: denial.reasonCode,
        groupCode: denial.groupCode,
        payerReason: denial.payerReason,
        deniedAmount: denial.deniedAmount ? amount(money(denial.deniedAmount)) : null,
        appealStatus: denial.appealStatus,
        appealDueAt: denial.appealDueAt,
        resolvedAt: denial.resolvedAt,
        assignedTo: denial.assignedTo ? { id: denial.assignedTo.id, name: name(denial.assignedTo) } : null,
        createdAt: denial.createdAt,
      })),
      /** 837P files are generated for upload to a clearinghouse; there is no direct transmission yet. */
      electronicSubmission: {
        available: true,
        reason:
          claim.claimType === "INSTITUTIONAL"
            ? "Approved claims can be sent in an 837I file (Billing → Electronic claims) and uploaded to your clearinghouse, such as Office Ally."
            : "Approved claims can be sent in an 837P file (Billing → Electronic claims) and uploaded to your clearinghouse, such as Office Ally.",
      },
      can: {
        editLines: canWrite && EDITABLE_CLAIM_STATUSES.includes(claim.status),
        validate: canWrite && EDITABLE_CLAIM_STATUSES.includes(claim.status),
        approve: canSubmit && claim.status === S.READY_FOR_REVIEW,
        recordSubmission: canSubmit && claim.status === S.APPROVED,
        recordResponse: canSubmit
          ? (Object.keys(RESPONSE_TRANSITIONS) as Array<keyof typeof RESPONSE_TRANSITIONS>).filter((type) => RESPONSE_TRANSITIONS[type].includes(claim.status))
          : [],
        correct: canWrite && (claim.status === S.REJECTED || claim.status === S.DENIED),
        close: canWrite && CLOSABLE_CLAIM_STATUSES.includes(claim.status),
        editPriorAuth: canWrite && EDITABLE_CLAIM_STATUSES.includes(claim.status),
        attach: canWrite && claim.status !== S.CLOSED,
        createSecondary:
          canWrite &&
          Boolean(NEXT_SEQUENCE[claim.payerSequence]) &&
          claim.status !== S.CLOSED &&
          financials.processed &&
          financials.patientBalance.gt(ZERO) &&
          !claim.followingClaims.some((following) => following.status !== S.CLOSED),
      },
    };
  }
}
