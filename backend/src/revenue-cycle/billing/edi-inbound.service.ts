// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Clearinghouse round trip beyond claims and remittances: reads 999, 277/277CA and 271 files, and writes 270 eligibility and 276 claim status request files.
import { BadRequestException, Injectable } from "@nestjs/common";
import { ClaimStatus, EligibilityStatus, Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { pageAfter } from "../../platform/common/paging";
import { calendarDay } from "../../platform/common/zoned-time";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { amount, money, sum } from "./billing-rules";
import { sexCode } from "./claim-form";
import { ClaimService } from "./claim.service";
import { parse271, parse277, parse999, tokenize, X12Error } from "./edi-inbound";
import { build270, build276, EligibilityRequest, StatusRequest } from "./edi-requests";
import { EdiService } from "./edi.service";

const S = ClaimStatus;
const MAX_FILE_CHARS = 5_000_000;
const today = () => new Date().toISOString().slice(0, 10);

type Applied = { reference: string; result: string; applied: boolean; link?: string };

/**
 * Clearinghouse round trip beyond claims and remittances: reads 999, 277/277CA and
 * 271 files, and writes 270 eligibility and 276 claim status request files.
 */
@Injectable()
export class EdiInboundService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly claims: ClaimService,
    private readonly edi: EdiService,
  ) {}

  /* ---------- Import any clearinghouse file ---------- */

  async importFile(fileName: string, content: string, user: AuthenticatedUser, ipAddress?: string) {
    if (!content.trim()) throw new BadRequestException("The file is empty.");
    if (content.length > MAX_FILE_CHARS) throw new BadRequestException("The file is too large.");
    let x12;
    try {
      x12 = tokenize(content);
    } catch (error) {
      throw new BadRequestException(error instanceof X12Error ? error.message : "The file couldn't be read as X12.");
    }
    if (x12.type === "835") return { kind: "835" as const, remittances: await this.edi.importRemittance(fileName, content, user, ipAddress) };

    let results: Applied[];
    let kind: string;
    try {
      if (x12.type === "999") {
        kind = "999";
        results = await this.apply999(parse999(x12), user, ipAddress);
      } else if (x12.type === "277") {
        kind = "277";
        results = await this.apply277(parse277(x12), user, ipAddress);
      } else if (x12.type === "271") {
        kind = "271";
        results = await this.apply271(parse271(x12), user, ipAddress);
      } else {
        throw new BadRequestException(`X12 ${x12.type} files aren't supported. Import 835, 999, 277 or 271 files.`);
      }
    } catch (error) {
      if (error instanceof X12Error) throw new BadRequestException(error.message);
      throw error;
    }

    const file = await this.prisma.ediInboundFile.create({
      data: {
        organizationId: user.organizationId,
        kind,
        fileName: fileName.slice(0, 200),
        summary: { results } as unknown as Prisma.InputJsonValue,
        content,
        createdById: user.id,
      },
    });
    await recordAudit(this.prisma, user, "EDI_FILE_IMPORTED", "EdiInboundFile", file.id, { details: { kind, items: results.length }, ipAddress });
    return { kind, id: file.id, fileName: file.fileName, results };
  }

  async listInbound(user: AuthenticatedUser, after?: string) {
    const files = await this.prisma.ediInboundFile.findMany({
      where: { NOT: { id: after }, organizationId: user.organizationId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(await pageAfter(this.prisma.ediInboundFile, user.organizationId, after)),
      select: { id: true, kind: true, fileName: true, summary: true, createdAt: true },
    });
    return files.map((file) => ({ ...file, results: (file.summary as { results: Applied[] }).results, summary: undefined }));
  }

  /** 999: did the clearinghouse accept the file we sent? A rejected 837 rejects its claims. */
  private async apply999(ack: ReturnType<typeof parse999>, user: AuthenticatedUser, ipAddress?: string): Promise<Applied[]> {
    const control = Number(ack.groupControlNumber);
    const batch = Number.isInteger(control)
      ? await this.prisma.claimSubmissionBatch.findFirst({ where: { organizationId: user.organizationId, controlNumber: control } })
      : null;
    const statusText = { A: "Accepted", E: "Accepted with errors", P: "Partially accepted", R: "Rejected" }[ack.status];
    if (!batch) return [{ reference: `File ${ack.groupControlNumber}`, result: `${statusText}, but no file with that control number was sent from MedSync.`, applied: false }];

    const ackStatus = ack.status === "R" ? "REJECTED" : ack.status === "P" ? "PARTIAL" : "ACCEPTED";
    await this.prisma.claimSubmissionBatch.update({
      where: { id: batch.id },
      data: { ackStatus, ackAt: new Date(), ackDetails: ack as unknown as Prisma.InputJsonValue },
    });
    const results: Applied[] = [{ reference: batch.fileName, result: `${statusText}${ack.transactions[0]?.errors.length ? `: ${ack.transactions[0].errors.join("; ")}` : ""}`, applied: true }];

    if ((batch.kind === "837P" || batch.kind === "837I") && ack.status === "R") {
      const reason = `The clearinghouse rejected file ${batch.fileName} (999)${ack.transactions[0]?.errors.length ? `: ${ack.transactions[0].errors.join("; ")}` : ""}`.slice(0, 500);
      for (const claimId of batch.claimIds) {
        const claim = await this.prisma.claim.findFirst({ where: { id: claimId, organizationId: user.organizationId }, select: { claimNumber: true, status: true } });
        if (!claim) continue;
        if (claim.status !== S.SUBMITTED && claim.status !== S.ACKNOWLEDGED) {
          results.push({ reference: claim.claimNumber, result: `Not changed: the claim is ${claim.status.toLowerCase().replace(/_/g, " ")}.`, applied: false, link: claimId });
          continue;
        }
        await this.claims.recordResponse(claimId, { type: "REJECTED", receivedOn: today(), source: "Clearinghouse 999", reason }, user, ipAddress);
        results.push({ reference: claim.claimNumber, result: "Rejected with the file. Fix and resubmit.", applied: true, link: claimId });
      }
    }
    return results;
  }

  /** 277 / 277CA: claim-level acknowledgments and status from the clearinghouse or payer. */
  private async apply277(statuses: ReturnType<typeof parse277>, user: AuthenticatedUser, ipAddress?: string): Promise<Applied[]> {
    if (!statuses.length) return [{ reference: "File", result: "No claim statuses were found.", applied: false }];
    const results: Applied[] = [];
    for (const status of statuses) {
      const claim = await this.prisma.claim.findFirst({
        where: { organizationId: user.organizationId, claimNumber: status.claimNumber },
        select: { id: true, status: true },
      });
      if (!claim) {
        results.push({ reference: status.claimNumber, result: `${status.statusText}. No claim with this number.`, applied: false });
        continue;
      }
      const respond = async (type: "ACKNOWLEDGED" | "IN_ADJUDICATION" | "REJECTED" | "DENIED", allowed: ClaimStatus[]) => {
        if (!allowed.includes(claim.status)) {
          await this.prisma.$transaction((tx) => this.claims.recordEdiEvent(tx, user, claim.id, "EDI_277", { note: status.statusText }, status.payerClaimNumber ?? undefined));
          return { applied: false, result: `${status.statusText}. Noted on the claim (it's already ${claim.status.toLowerCase().replace(/_/g, " ")}).` };
        }
        await this.claims.recordResponse(
          claim.id,
          {
            type,
            receivedOn: status.effectiveDate && status.effectiveDate <= today() ? status.effectiveDate : today(),
            source: "Clearinghouse 277",
            payerClaimNumber: status.payerClaimNumber ?? undefined,
            ...(type === "REJECTED" || type === "DENIED" ? { reason: status.statusText.slice(0, 500) } : {}),
          },
          user,
          ipAddress,
        );
        return { applied: true, result: status.statusText };
      };

      let outcome: { applied: boolean; result: string };
      switch (status.outcome) {
        case "ACKNOWLEDGED":
          outcome = await respond("ACKNOWLEDGED", [S.SUBMITTED]);
          break;
        case "IN_ADJUDICATION":
          outcome = await respond("IN_ADJUDICATION", [S.SUBMITTED, S.ACKNOWLEDGED]);
          break;
        case "REJECTED":
          outcome = await respond("REJECTED", [S.SUBMITTED, S.ACKNOWLEDGED]);
          break;
        case "FINALIZED_DENIED":
          outcome = await respond("DENIED", [S.SUBMITTED, S.ACKNOWLEDGED, S.IN_ADJUDICATION]);
          break;
        default:
          await this.prisma.$transaction((tx) =>
            this.claims.recordEdiEvent(tx, user, claim.id, "EDI_277", { note: `${status.statusText}${status.paidAmount ? `, paid ${status.paidAmount.toFixed(2)}` : ""}` }, status.payerClaimNumber ?? undefined),
          );
          outcome = { applied: true, result: `${status.statusText}. Noted; post the payment from the 835.` };
      }
      results.push({ reference: status.claimNumber, ...outcome, link: claim.id });
    }
    return results;
  }

  /** 271: records each answer as an eligibility check on the matching policy. */
  private async apply271(responses: ReturnType<typeof parse271>, user: AuthenticatedUser, ipAddress?: string): Promise<Applied[]> {
    if (!responses.length) return [{ reference: "File", result: "No eligibility responses were found.", applied: false }];
    const results: Applied[] = [];
    for (const response of responses) {
      const policy =
        (response.trace && (await this.prisma.insurancePolicy.findFirst({ where: { id: response.trace, organizationId: user.organizationId }, select: { id: true, patientId: true } }))) ||
        (response.memberId && (await this.prisma.insurancePolicy.findFirst({ where: { memberId: response.memberId, organizationId: user.organizationId }, select: { id: true, patientId: true } }))) ||
        null;
      const who = [response.firstName, response.lastName].filter(Boolean).join(" ") || response.memberId || "Unknown member";
      if (!policy) {
        results.push({ reference: who, result: "No matching policy (member ID or trace number).", applied: false });
        continue;
      }
      const status: EligibilityStatus =
        response.status === "ACTIVE" ? EligibilityStatus.VERIFIED_ACTIVE
          : response.status === "INACTIVE" ? EligibilityStatus.INACTIVE
            : response.status === "NOT_FOUND" ? EligibilityStatus.INFORMATION_REQUIRED
              : EligibilityStatus.MANUAL_REVIEW;
      const summary: Record<string, string | number> = {};
      if (response.planName) summary.plan = response.planName;
      if (response.copay !== null) summary.copay = response.copay.toFixed(2);
      if (response.coinsurancePercent !== null) summary.coinsurancePercent = response.coinsurancePercent;
      if (response.deductible !== null) summary.deductible = response.deductible.toFixed(2);
      if (response.deductibleRemaining !== null) summary.deductibleRemaining = response.deductibleRemaining.toFixed(2);
      if (response.outOfPocketRemaining !== null) summary.outOfPocketRemaining = response.outOfPocketRemaining.toFixed(2);
      if (response.coverageStart) summary.coverageStart = response.coverageStart;
      if (response.coverageEnd) summary.coverageEnd = response.coverageEnd;
      if (response.rejections.length) summary.notes = response.rejections.join("; ");

      await this.prisma.$transaction(async (tx) => {
        const check = await tx.eligibilityCheck.create({
          data: {
            organizationId: user.organizationId,
            policyId: policy.id,
            status,
            source: "EDI_271",
            responseReference: response.trace,
            responseSummary: summary as Prisma.InputJsonValue,
          },
        });
        await tx.insurancePolicy.update({ where: { id: policy.id }, data: { eligibilityStatus: status } });
        await recordAudit(tx, user, "ELIGIBILITY_RECORDED", "EligibilityCheck", check.id, { details: { status, method: "EDI_271" }, ipAddress });
      });
      const detail = [
        response.status === "ACTIVE" ? "Active coverage" : response.status === "INACTIVE" ? "Coverage inactive" : response.status === "NOT_FOUND" ? "Member not found" : "Needs review",
        response.copay !== null ? `copay ${response.copay.toFixed(2)}` : "",
        response.deductibleRemaining !== null ? `deductible left ${response.deductibleRemaining.toFixed(2)}` : "",
        response.rejections.join("; "),
      ].filter(Boolean).join(" · ");
      results.push({ reference: who, result: detail, applied: true, link: policy.patientId });
    }
    return results;
  }

  /* ---------- 270 eligibility requests ---------- */

  /** Policies of patients with visits coming up, ready for a batch eligibility check. */
  async eligibilityCandidates(user: AuthenticatedUser, days = 7) {
    const from = new Date();
    const to = new Date(from.getTime() + days * 86_400_000);
    const appointments = await this.prisma.appointment.findMany({
      where: { organizationId: user.organizationId, startsAt: { gte: from, lt: to }, status: { in: ["SCHEDULED", "CONFIRMED"] } },
      select: {
        startsAt: true,
        patient: {
          select: {
            id: true, firstName: true, lastName: true, dateOfBirth: true,
            policies: { select: { id: true, payerName: true, memberId: true, isPrimary: true, eligibilityStatus: true, payer: { select: { payerCode: true } } } },
          },
        },
      },
      orderBy: { startsAt: "asc" },
    });
    const seen = new Set<string>();
    const out = [];
    for (const appointment of appointments) {
      for (const policy of appointment.patient.policies) {
        if (seen.has(policy.id)) continue;
        seen.add(policy.id);
        const problems = [
          ...(!policy.payer?.payerCode ? [`${policy.payerName} has no electronic payer ID.`] : []),
          ...(!policy.memberId ? ["The member ID is missing."] : []),
        ];
        out.push({
          policyId: policy.id,
          patientId: appointment.patient.id,
          patient: `${appointment.patient.firstName} ${appointment.patient.lastName}`,
          payerName: policy.payerName,
          memberId: policy.memberId,
          isPrimary: policy.isPrimary,
          eligibilityStatus: policy.eligibilityStatus,
          visitAt: appointment.startsAt,
          problems,
        });
      }
    }
    return out;
  }

  async create270(policyIds: string[], user: AuthenticatedUser, ipAddress?: string) {
    const ids = [...new Set(policyIds)];
    if (!ids.length) throw new BadRequestException("Choose at least one policy.");
    if (ids.length > 500) throw new BadRequestException("A file can hold at most 500 requests.");
    const policies = await this.prisma.insurancePolicy.findMany({
      where: { id: { in: ids }, organizationId: user.organizationId },
      include: {
        payer: { select: { name: true, payerCode: true } },
        patient: { select: { firstName: true, lastName: true, dateOfBirth: true, sex: true, appointments: { where: { startsAt: { gte: new Date() } }, orderBy: { startsAt: "asc" }, take: 1, select: { startsAt: true } } } },
      },
    });
    if (policies.length !== ids.length) throw new BadRequestException("A policy wasn't found.");
    const { timezone } = await this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { timezone: true } });
    const requests: EligibilityRequest[] = policies.map((policy) => {
      if (!policy.payer?.payerCode) throw new BadRequestException(`${policy.payerName} has no electronic payer ID (Billing configuration).`);
      if (!policy.memberId) throw new BadRequestException(`${policy.patient.firstName} ${policy.patient.lastName}'s ${policy.payerName} policy has no member ID.`);
      return {
        policyId: policy.id,
        payerName: policy.payer.name,
        payerCode: policy.payer.payerCode,
        memberId: policy.memberId,
        firstName: policy.patient.firstName,
        lastName: policy.patient.lastName,
        dateOfBirth: policy.patient.dateOfBirth,
        sex: sexCode(policy.patient.sex),
        serviceDate: calendarDay(policy.patient.appointments[0]?.startsAt ?? new Date(), timezone),
      };
    });
    return this.storeRequestFile("270", ids, user, ipAddress, (envelope, practice) => build270(requests, practice, envelope), async (tx) => {
      await tx.insurancePolicy.updateMany({ where: { id: { in: ids }, organizationId: user.organizationId }, data: { eligibilityStatus: EligibilityStatus.PENDING } });
    });
  }

  /* ---------- 276 claim status requests ---------- */

  /** Claims with the payer and no answer for a while. */
  async statusCandidates(user: AuthenticatedUser, minDays = 21) {
    const cutoff = new Date(Date.now() - minDays * 86_400_000);
    const claims = await this.prisma.claim.findMany({
      where: { organizationId: user.organizationId, status: { in: [S.SUBMITTED, S.ACKNOWLEDGED, S.IN_ADJUDICATION] }, submittedAt: { lte: cutoff } },
      select: {
        id: true, claimNumber: true, status: true, submittedAt: true, payerName: true, billedAmount: true,
        patient: { select: { firstName: true, lastName: true } },
        payer: { select: { payerCode: true } },
        insurancePolicy: { select: { memberId: true } },
      },
      orderBy: { submittedAt: "asc" },
    });
    return claims.map((claim) => ({
      id: claim.id,
      claimNumber: claim.claimNumber,
      status: claim.status,
      submittedAt: claim.submittedAt,
      daysWaiting: claim.submittedAt ? Math.floor((Date.now() - claim.submittedAt.getTime()) / 86_400_000) : null,
      payerName: claim.payerName,
      patient: `${claim.patient.firstName} ${claim.patient.lastName}`,
      billedAmount: amount(money(claim.billedAmount)),
      problems: [
        ...(!claim.payer?.payerCode ? [`${claim.payerName} has no electronic payer ID.`] : []),
        ...(!claim.insurancePolicy?.memberId ? ["The member ID is missing."] : []),
      ],
    }));
  }

  async create276(claimIds: string[], user: AuthenticatedUser, ipAddress?: string) {
    const ids = [...new Set(claimIds)];
    if (!ids.length) throw new BadRequestException("Choose at least one claim.");
    if (ids.length > 500) throw new BadRequestException("A file can hold at most 500 requests.");
    const claims = await this.prisma.claim.findMany({
      where: { id: { in: ids }, organizationId: user.organizationId },
      include: {
        patient: { select: { firstName: true, lastName: true, dateOfBirth: true, sex: true } },
        payer: { select: { name: true, payerCode: true } },
        insurancePolicy: { select: { memberId: true } },
        lines: { select: { chargeAmount: true } },
      },
    });
    if (claims.length !== ids.length) throw new BadRequestException("A claim wasn't found.");
    const requests: StatusRequest[] = claims.map((claim) => {
      if (!claim.payer?.payerCode) throw new BadRequestException(`Claim ${claim.claimNumber}: ${claim.payerName} has no electronic payer ID.`);
      if (!claim.insurancePolicy?.memberId) throw new BadRequestException(`Claim ${claim.claimNumber}: the member ID is missing.`);
      return {
        claimNumber: claim.claimNumber,
        payerName: claim.payer.name,
        payerCode: claim.payer.payerCode,
        payerClaimNumber: claim.externalReference,
        memberId: claim.insurancePolicy.memberId,
        firstName: claim.patient.firstName,
        lastName: claim.patient.lastName,
        dateOfBirth: claim.patient.dateOfBirth,
        sex: sexCode(claim.patient.sex),
        totalCharges: amount(sum(claim.lines.map((line) => line.chargeAmount))),
        serviceDate: claim.serviceDate,
      };
    });
    return this.storeRequestFile("276", ids, user, ipAddress, (envelope, practice) => build276(requests, practice, envelope));
  }

  /* ---------- Shared ---------- */

  private async storeRequestFile(
    kind: "270" | "276",
    ids: string[],
    user: AuthenticatedUser,
    ipAddress: string | undefined,
    build: (envelope: Parameters<typeof build270>[2], practice: { name: string; npi: string; taxId: string; submitterId: string }) => string,
    after?: (tx: Prisma.TransactionClient) => Promise<void>,
  ) {
    const settings = await this.edi.settings(user);
    if (!settings.configured) throw new BadRequestException("Set up your clearinghouse in Electronic claims settings first.");
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { name: true, phone: true, billingNpi: true, taxId: true } });
    if (!org.billingNpi || !org.taxId) throw new BadRequestException("Add the practice's billing NPI and tax ID in Organization Settings first.");

    const batch = await this.prisma.$transaction(async (tx) => {
      const { ediControlNumber: controlNumber } = await tx.organization.update({
        where: { id: user.organizationId },
        data: { ediControlNumber: { increment: 1 } },
        select: { ediControlNumber: true },
      });
      const content = build(
        {
          submitterId: settings.ediSubmitterId!,
          submitterName: org.name,
          contactName: settings.ediSubmitterContact || org.name,
          contactPhone: settings.ediSubmitterPhone || org.phone || "",
          receiverId: settings.ediReceiverId!,
          receiverName: settings.ediReceiverName!,
          controlNumber,
          production: settings.ediProductionMode,
        },
        { name: org.name, npi: org.billingNpi!, taxId: org.taxId!, submitterId: settings.ediSubmitterId! },
      );
      const fileName = `${kind}_${String(controlNumber).padStart(9, "0")}_${today()}.txt`;
      const created = await tx.claimSubmissionBatch.create({
        data: {
          organizationId: user.organizationId, kind, controlNumber, fileName, claimCount: ids.length, totalCharges: 0,
          content, productionMode: settings.ediProductionMode, claimIds: ids, createdById: user.id,
        },
      });
      if (after) await after(tx);
      await recordAudit(tx, user, `EDI_${kind}_FILE_CREATED`, "ClaimSubmissionBatch", created.id, { details: { items: ids.length, controlNumber }, ipAddress });
      return created;
    });
    return { id: batch.id, kind, controlNumber: batch.controlNumber, fileName: batch.fileName, count: batch.claimCount, createdAt: batch.createdAt };
  }
}
