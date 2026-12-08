// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Electronic claim batches: build the 837 file, record what was sent, and the clearinghouse settings.
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { ClaimStatus, Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { currencyOf } from "../../platform/common/currency";
import { pageAfter } from "../../platform/common/paging";
import { requirePhone } from "../../platform/common/phone";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { amount, EDITABLE_CLAIM_STATUSES, money, SUBMITTED_CLAIM_STATUSES, sum } from "./billing-rules";
import { ClaimFormView, loadClaimForm, presentClaimForm, presentCms1500 } from "./claim-form";
import { cleanPaperForm } from "./cms1500";
import { claimFinancials } from "./claim-scrubber";
import { expectedAllowed } from "./contract.service";
import { ClaimService } from "./claim.service";
import { build837P, check837 } from "./edi-837";
import { build837I, check837I } from "./edi-837i";
import { Edi835Error, parse835, RemitClaim, round, summarizeAdjustments } from "./edi-835";
import { PaymentService } from "./payment.service";

const S = ClaimStatus;
const MAX_FILE_CHARS = 5_000_000;
/** These forms and files have no currency: US payers read every amount as dollars. */
const US_ONLY = "US claim forms (CMS-1500, UB-04) and files (837) are only for hospitals that use US dollars. This hospital uses rupees.";

export type EdiSettingsInput = {
  ediSubmitterId?: string | null;
  ediSubmitterContact?: string | null;
  ediSubmitterPhone?: string | null;
  ediReceiverId?: string | null;
  ediReceiverName?: string | null;
  ediProductionMode?: boolean;
};

/** What we plan to do with one claim in an ERA, decided at import and shown before posting. */
type EraLine = {
  claimNumber: string;
  patientName: string | null;
  statusCode: string;
  charge: number;
  paid: number;
  adjustment: number;
  adjustmentGroup: string | null;
  adjustmentReason: string | null;
  patientResponsibility: number;
  payerClaimNumber: string | null;
  adjustments: RemitClaim["adjustments"];
  /** Missing on remittances imported before line detail was kept. */
  claimAdjustments?: RemitClaim["claimAdjustments"];
  services?: RemitClaim["services"];
  claimId: string | null;
  payerId: string | null;
  /** POST a payment, record a DENIAL, or SKIP with a reason staff must handle by hand. */
  action: "POST" | "DENY" | "SKIP";
  /** Contracted allowed amount minus what the payer allowed (paid + patient responsibility), when underpaid. */
  underpaidBy?: number | null;
  note: string | null;
};

type EraSummary = {
  payeeName: string | null;
  payeeNpi: string | null;
  providerAdjustments: Array<{ reason: string; reference: string; amount: number }>;
  lines: EraLine[];
};

const STATUS_TEXT: Record<string, string> = {
  "1": "Processed as primary",
  "2": "Processed as secondary",
  "3": "Processed as tertiary",
  "4": "Denied",
  "19": "Processed as primary, forwarded to another payer",
  "20": "Processed as secondary, forwarded",
  "21": "Processed as tertiary, forwarded",
  "22": "Reversal of previous payment",
  "23": "Not our claim, forwarded",
};

@Injectable()
export class EdiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly claims: ClaimService,
    private readonly payments: PaymentService,
  ) {}

  /* ---------- Settings ---------- */

  async settings(user: AuthenticatedUser) {
    const org = await this.prisma.organization.findUniqueOrThrow({
      where: { id: user.organizationId },
      select: {
        ediSubmitterId: true, ediSubmitterContact: true, ediSubmitterPhone: true,
        ediReceiverId: true, ediReceiverName: true, ediProductionMode: true, ediControlNumber: true,
      },
    });
    return { ...org, configured: Boolean(org.ediSubmitterId && org.ediReceiverId && org.ediReceiverName) };
  }

  async updateSettings(input: EdiSettingsInput, user: AuthenticatedUser, ipAddress?: string) {
    const clean = (value: string | null | undefined) => (value === undefined ? undefined : value?.trim() || null);
    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: user.organizationId },
        data: {
          ediSubmitterId: clean(input.ediSubmitterId),
          ediSubmitterContact: clean(input.ediSubmitterContact),
          ediSubmitterPhone: input.ediSubmitterPhone?.trim() ? requirePhone(input.ediSubmitterPhone, "contact phone") : clean(input.ediSubmitterPhone),
          ediReceiverId: clean(input.ediReceiverId),
          ediReceiverName: clean(input.ediReceiverName),
          ediProductionMode: input.ediProductionMode,
        },
      });
      await recordAudit(tx, user, "EDI_SETTINGS_UPDATED", "Organization", user.organizationId, { ipAddress });
    });
    return this.settings(user);
  }

  /* ---------- Claim forms ---------- */

  async claimForm(claimId: string, user: AuthenticatedUser) {
    if ((await currencyOf(this.prisma, user.organizationId)) !== "USD") throw new BadRequestException(US_ONLY);
    return presentCms1500(await loadClaimForm(this.prisma, user.organizationId, claimId));
  }

  /** Saves the CMS-1500 boxes that live only on the paper form, then returns the updated form. */
  async savePaperForm(claimId: string, input: Record<string, unknown>, user: AuthenticatedUser, ipAddress?: string) {
    if ((await currencyOf(this.prisma, user.organizationId)) !== "USD") throw new BadRequestException(US_ONLY);
    const claim = await this.prisma.claim.findFirst({ where: { id: claimId, organizationId: user.organizationId }, select: { id: true, status: true, claimType: true } });
    if (!claim) throw new NotFoundException("Claim not found.");
    if (!EDITABLE_CLAIM_STATUSES.includes(claim.status)) throw new BadRequestException("This claim was already sent, so its form can't be changed. Correct the claim first.");
    if (claim.claimType === "INSTITUTIONAL") throw new BadRequestException("This is a facility claim; it uses the UB-04, not the CMS-1500.");
    const paperForm = cleanPaperForm(input);
    await this.prisma.$transaction(async (tx) => {
      await tx.claim.update({ where: { id: claimId }, data: { paperForm: paperForm as Prisma.InputJsonValue } });
      await recordAudit(tx, user, "CLAIM_FORM_SAVED", "Claim", claimId, { details: { boxes: Object.keys(paperForm) }, ipAddress });
    });
    return this.claimForm(claimId, user);
  }

  /* ---------- 837P batches ---------- */

  /** Approved claims and whether each has what an 837P needs. */
  async readyClaims(user: AuthenticatedUser) {
    const claims = await this.prisma.claim.findMany({
      where: { organizationId: user.organizationId, status: S.APPROVED },
      select: { id: true },
      orderBy: { approvedAt: "asc" },
    });
    const out = [];
    for (const { id } of claims) {
      const form = presentClaimForm(await loadClaimForm(this.prisma, user.organizationId, id));
      out.push({
        id: form.id,
        claimNumber: form.claimNumber,
        patient: `${form.patient.firstName} ${form.patient.lastName}`,
        payerName: form.payer.name,
        payerCode: form.payer.payerCode,
        payerSequence: form.payerSequence,
        serviceDate: form.lines[0]?.serviceDate ?? null,
        totalCharges: form.totalCharges,
        claimType: form.claimType,
        problems: form.claimType === "INSTITUTIONAL" ? check837I(form) : check837(form),
      });
    }
    return out;
  }

  /**
   * Writes the selected approved claims into one 837P file, stores it, and marks the
   * claims SUBMITTED. Nothing is changed if any claim can't be sent.
   */
  async createBatch(claimIds: string[], user: AuthenticatedUser, ipAddress?: string) {
    const ids = [...new Set(claimIds)];
    if (!ids.length) throw new BadRequestException("Choose at least one claim.");
    if (ids.length > 500) throw new BadRequestException("A file can hold at most 500 claims.");
    const settings = await this.settings(user);
    if (!settings.configured) {
      throw new BadRequestException("Set the submitter ID, receiver ID and receiver name in Electronic claims settings first.");
    }
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { name: true, phone: true, currency: true } });
    if (org.currency !== "USD") throw new BadRequestException(US_ONLY);

    const forms: ClaimFormView[] = [];
    for (const id of ids) {
      const claim = await loadClaimForm(this.prisma, user.organizationId, id);
      if (claim.status !== S.APPROVED) throw new BadRequestException(`Claim ${claim.claimNumber} isn't approved.`);
      const form = presentClaimForm(claim);
      const problems = form.claimType === "INSTITUTIONAL" ? check837I(form) : check837(form);
      if (problems.length) throw new BadRequestException(`Claim ${claim.claimNumber}: ${problems.join(" ")}`);
      forms.push(form);
    }
    // Professional (837P) and institutional (837I) claims are different transaction sets.
    const institutional = forms[0].claimType === "INSTITUTIONAL";
    if (forms.some((form) => (form.claimType === "INSTITUTIONAL") !== institutional)) {
      throw new BadRequestException("Professional (CMS-1500) and institutional (UB-04) claims go in separate files. Select one kind at a time.");
    }
    const kind = institutional ? "837I" : "837P";

    const batch = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.organization.update({
        where: { id: user.organizationId },
        data: { ediControlNumber: { increment: 1 } },
        select: { ediControlNumber: true },
      });
      const controlNumber = updated.ediControlNumber;
      const content = (institutional ? build837I : build837P)(forms, {
        submitterId: settings.ediSubmitterId!,
        submitterName: org.name,
        contactName: settings.ediSubmitterContact || org.name,
        contactPhone: settings.ediSubmitterPhone || org.phone || "",
        receiverId: settings.ediReceiverId!,
        receiverName: settings.ediReceiverName!,
        controlNumber,
        production: settings.ediProductionMode,
      });
      const fileName = `${kind}_${String(controlNumber).padStart(9, "0")}_${new Date().toISOString().slice(0, 10)}.txt`;
      const created = await tx.claimSubmissionBatch.create({
        data: {
          organizationId: user.organizationId,
          kind,
          controlNumber,
          fileName,
          claimCount: forms.length,
          totalCharges: sum(forms.map((form) => money(form.totalCharges))),
          content,
          productionMode: settings.ediProductionMode,
          claimIds: ids,
          createdById: user.id,
        },
      });
      for (const id of ids) {
        await this.claims.markSubmittedElectronically(tx, user, id, { id: created.id, controlNumber, fileName });
      }
      await recordAudit(tx, user, "EDI_837_BATCH_CREATED", "ClaimSubmissionBatch", created.id, { details: { claims: ids.length, controlNumber, kind }, ipAddress });
      return created;
    });
    return this.presentBatch(batch);
  }

  async listBatches(user: AuthenticatedUser, after?: string) {
    const batches = await this.prisma.claimSubmissionBatch.findMany({
      where: { NOT: { id: after }, organizationId: user.organizationId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(await pageAfter(this.prisma.claimSubmissionBatch, user.organizationId, after)),
    });
    return batches.map((batch) => this.presentBatch(batch));
  }

  async batchFile(id: string, user: AuthenticatedUser) {
    const batch = await this.prisma.claimSubmissionBatch.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!batch) throw new NotFoundException("File not found.");
    return { fileName: batch.fileName, content: batch.content };
  }

  private presentBatch(batch: {
    id: string; kind: string; controlNumber: number; fileName: string; claimCount: number; totalCharges: Prisma.Decimal;
    productionMode: boolean; createdAt: Date; ackStatus: string | null; ackAt: Date | null;
  }) {
    return {
      id: batch.id,
      kind: batch.kind,
      controlNumber: batch.controlNumber,
      fileName: batch.fileName,
      claimCount: batch.claimCount,
      totalCharges: amount(money(batch.totalCharges)),
      productionMode: batch.productionMode,
      ackStatus: batch.ackStatus,
      ackAt: batch.ackAt,
      createdAt: batch.createdAt,
    };
  }

  /* ---------- 835 remittances ---------- */

  /** Parses an 835 and decides, claim by claim, what posting it would do. Nothing is posted yet. */
  async importRemittance(fileName: string, content: string, user: AuthenticatedUser, ipAddress?: string) {
    if (!content.trim()) throw new BadRequestException("The file is empty.");
    if (content.length > MAX_FILE_CHARS) throw new BadRequestException("The file is too large.");
    let remittances;
    try {
      remittances = parse835(content);
    } catch (error) {
      if (error instanceof Edi835Error) throw new BadRequestException(error.message);
      throw new BadRequestException("The file couldn't be read as an 835 remittance.");
    }

    const created = [];
    for (const remit of remittances) {
      const duplicate = await this.prisma.remittanceFile.findFirst({
        where: { organizationId: user.organizationId, traceNumber: remit.traceNumber, payerName: remit.payerName, status: { not: "DISCARDED" } },
        select: { id: true },
      });
      if (duplicate) throw new ConflictException(`The remittance with trace number ${remit.traceNumber} from ${remit.payerName} was already imported.`);

      const payer = await this.prisma.payer.findFirst({
        where: {
          organizationId: user.organizationId,
          OR: [
            ...(remit.payerIdentifier ? [{ payerCode: remit.payerIdentifier }] : []),
            { name: { equals: remit.payerName, mode: "insensitive" as const } },
          ],
        },
        select: { id: true },
      });

      const lines: EraLine[] = [];
      for (const remitClaim of remit.claims) lines.push(await this.planLine(remitClaim, user));

      const record = await this.prisma.remittanceFile.create({
        data: {
          organizationId: user.organizationId,
          fileName: fileName.slice(0, 200),
          payerName: remit.payerName || "Unknown payer",
          payerId: payer?.id ?? null,
          traceNumber: remit.traceNumber,
          paymentMethod: remit.paymentMethod,
          paymentDate: remit.paymentDate ? new Date(`${remit.paymentDate}T12:00:00Z`) : new Date(),
          totalPaid: new Prisma.Decimal(remit.totalPaid),
          claimCount: remit.claims.length,
          summary: { payeeName: remit.payeeName, payeeNpi: remit.payeeNpi, providerAdjustments: remit.providerAdjustments, lines } satisfies EraSummary as unknown as Prisma.InputJsonValue,
          content: remittances.length === 1 ? content : "",
          createdById: user.id,
        },
      });
      await recordAudit(this.prisma, user, "ERA_IMPORTED", "RemittanceFile", record.id, { details: { claims: remit.claims.length, trace: remit.traceNumber }, ipAddress });
      created.push(record.id);
    }
    return Promise.all(created.map((id) => this.getRemittance(id, user)));
  }

  private async planLine(remitClaim: RemitClaim, user: AuthenticatedUser): Promise<EraLine> {
    const totals = summarizeAdjustments(remitClaim);
    const base: EraLine = {
      claimNumber: remitClaim.claimNumber,
      patientName: remitClaim.patientName,
      statusCode: remitClaim.statusCode,
      charge: remitClaim.charge,
      paid: round(remitClaim.paid),
      adjustment: totals.adjustment,
      adjustmentGroup: totals.adjustmentGroup,
      adjustmentReason: totals.adjustmentReason,
      patientResponsibility: totals.patientResponsibility,
      payerClaimNumber: remitClaim.payerClaimNumber,
      adjustments: remitClaim.adjustments,
      claimAdjustments: remitClaim.claimAdjustments,
      services: remitClaim.services,
      claimId: null,
      payerId: null,
      action: "SKIP",
      note: null,
    };
    const claim = await this.prisma.claim.findFirst({
      where: { organizationId: user.organizationId, claimNumber: remitClaim.claimNumber },
      select: {
        id: true, status: true, payerId: true, billedAmount: true, transferredToSecondary: true, payerSequence: true,
        lines: { select: { serviceCodeSystem: true, serviceCode: true, units: true } },
        allocations: { select: { amount: true, adjustment: true, patientResponsibility: true, payment: { select: { source: true, status: true } } } },
        refunds: { select: { amount: true, status: true } },
      },
    });
    if (!claim) return { ...base, note: "No claim with this number. Post it by hand if it's ours." };
    base.claimId = claim.id;
    base.payerId = claim.payerId;

    if (remitClaim.statusCode === "22") return { ...base, note: "The payer reversed an earlier payment. Reverse that payment by hand, then post any corrected amount." };
    if (remitClaim.statusCode === "23") return { ...base, note: "The payer says this isn't their claim." };
    if (remitClaim.statusCode === "4" && base.paid === 0) {
      if (!([S.SUBMITTED, S.ACKNOWLEDGED, S.IN_ADJUDICATION, S.PARTIALLY_PAID] as ClaimStatus[]).includes(claim.status)) {
        return { ...base, note: `Denied, but the claim is ${claim.status.toLowerCase().replace(/_/g, " ")}; record the denial by hand.` };
      }
      return { ...base, action: "DENY" };
    }
    if (!SUBMITTED_CLAIM_STATUSES.includes(claim.status)) {
      return { ...base, note: `The claim is ${claim.status.toLowerCase().replace(/_/g, " ")}, so a payment can't be applied.` };
    }
    // An adjustment can't be negative in an allocation; negative amounts need manual handling.
    if (base.paid < 0 || base.adjustment < 0 || base.patientResponsibility < 0) {
      return { ...base, note: "Negative amounts (a takeback) need to be handled by hand." };
    }
    const balance = claimFinancials(claim.billedAmount, claim.allocations, claim.refunds, claim.transferredToSecondary).insuranceBalance;
    const total = round(base.paid + base.adjustment + base.patientResponsibility);
    if (money(total).gt(balance)) {
      return { ...base, note: `Paid, adjustments and patient responsibility (${total.toFixed(2)}) exceed the ${amount(balance)} still owed on the claim.` };
    }
    if (total === 0) return { ...base, note: "Nothing to post on this claim." };
    // Underpayment check against the payer's contracted rates (primary claims only).
    if (claim.payerSequence === "PRIMARY") {
      const { expected } = await expectedAllowed(this.prisma, user.organizationId, claim.payerId, claim.lines);
      const allowed = round(base.paid + base.patientResponsibility);
      if (expected && Number(expected) - allowed > 0.5) {
        const underpaidBy = round(Number(expected) - allowed);
        return { ...base, action: "POST", underpaidBy, note: `Allowed ${allowed.toFixed(2)} is ${underpaidBy.toFixed(2)} below the contracted ${amount(expected)}. Posting it; consider an appeal.` };
      }
    }
    return { ...base, action: "POST" };
  }

  async listRemittances(user: AuthenticatedUser, after?: string) {
    const files = await this.prisma.remittanceFile.findMany({
      where: { NOT: { id: after }, organizationId: user.organizationId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(await pageAfter(this.prisma.remittanceFile, user.organizationId, after)),
      select: {
        id: true, fileName: true, payerName: true, traceNumber: true, paymentMethod: true, paymentDate: true,
        totalPaid: true, claimCount: true, status: true, paymentId: true, createdAt: true, postedAt: true,
      },
    });
    return files.map((file) => ({ ...file, totalPaid: amount(money(file.totalPaid)) }));
  }

  async getRemittance(id: string, user: AuthenticatedUser) {
    const file = await this.prisma.remittanceFile.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!file) throw new NotFoundException("Remittance not found.");
    const summary = file.summary as unknown as EraSummary;
    const toPost = summary.lines.filter((line) => line.action === "POST");
    const payerIds = [...new Set(toPost.map((line) => line.payerId).filter(Boolean))];
    return {
      id: file.id,
      fileName: file.fileName,
      payerName: file.payerName,
      payerId: file.payerId,
      traceNumber: file.traceNumber,
      paymentMethod: file.paymentMethod,
      paymentDate: file.paymentDate,
      totalPaid: amount(money(file.totalPaid)),
      claimCount: file.claimCount,
      status: file.status,
      paymentId: file.paymentId,
      postedAt: file.postedAt,
      createdAt: file.createdAt,
      payeeName: summary.payeeName,
      payeeNpi: summary.payeeNpi,
      providerAdjustments: summary.providerAdjustments,
      lines: summary.lines.map((line) => ({ ...line, statusText: STATUS_TEXT[line.statusCode] ?? `Status ${line.statusCode}` })),
      totals: {
        toPost: toPost.length,
        toDeny: summary.lines.filter((line) => line.action === "DENY").length,
        skipped: summary.lines.filter((line) => line.action === "SKIP").length,
        paidToPost: round(toPost.reduce((total, line) => total + line.paid, 0)).toFixed(2),
      },
      problems: payerIds.length > 1 ? ["The claims to post are billed to different payers. Post them by hand."] : [],
    };
  }

  /**
   * Posts the remittance: one payer payment allocated across the matched claims (posted
   * through the normal payment rules), denials recorded for denied claims, and the
   * full adjustment detail kept on each claim's history for secondary billing.
   */
  async postRemittance(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const file = await this.getRemittance(id, user);
    if (file.status !== "IMPORTED") throw new BadRequestException("This remittance was already posted or discarded.");
    if (file.problems.length) throw new BadRequestException(file.problems[0]);
    const toPost = file.lines.filter((line) => line.action === "POST");
    const toDeny = file.lines.filter((line) => line.action === "DENY");
    if (!toPost.length && !toDeny.length) throw new BadRequestException("Nothing in this remittance can be posted automatically.");

    const receivedOn = new Date(file.paymentDate).toISOString().slice(0, 10);
    let paymentId: string | null = null;

    if (toPost.length) {
      const payerId = toPost[0].payerId;
      if (!payerId) throw new BadRequestException("The claims aren't linked to a payer.");
      const allocated = round(toPost.reduce((total, line) => total + line.paid, 0));
      const plb = file.providerAdjustments.reduce((total, row) => total + row.amount, 0);
      let reference = file.traceNumber.slice(0, 60);
      const taken = await this.prisma.payment.findFirst({ where: { organizationId: user.organizationId, reference }, select: { id: true } });
      if (taken) reference = `${reference.slice(0, 54)}-ERA`;
      const payment = await this.payments.create(
        {
          source: "PAYER",
          payerId,
          reference,
          paymentDate: receivedOn,
          method: file.paymentMethod === "EFT" ? "EFT" : file.paymentMethod === "CHECK" ? "CHECK" : "OTHER",
          // The payment must cover what's applied; provider-level adjustments (PLB) are noted, not applied to claims.
          amount: Math.max(Number(file.totalPaid), allocated),
          notes: [`Posted from ERA ${file.fileName}`, plb ? `Provider-level adjustments (PLB): ${plb.toFixed(2)}` : ""].filter(Boolean).join(". ").slice(0, 500),
          allocations: toPost.map((line) => ({
            claimId: line.claimId!,
            amount: line.paid,
            adjustment: line.adjustment,
            adjustmentGroup: (line.adjustmentGroup ?? undefined) as "CO" | undefined,
            adjustmentReason: line.adjustmentReason ?? undefined,
            patientResponsibility: line.patientResponsibility,
          })),
        },
        user,
        ipAddress,
      );
      await this.payments.post(payment.id, user, ipAddress);
      paymentId = payment.id;

      await this.prisma.$transaction(async (tx) => {
        for (const line of toPost) {
          await this.claims.recordRemittanceEvent(tx, user, line.claimId!, {
            trace: file.traceNumber,
            status: line.statusCode,
            paid: line.paid,
            adjustments: line.adjustments,
            claimAdjustments: line.claimAdjustments ?? null,
            services: line.services ?? null,
          }, line.payerClaimNumber ?? undefined);
          if (line.payerClaimNumber) {
            await tx.claim.updateMany({ where: { id: line.claimId!, organizationId: user.organizationId, externalReference: null }, data: { externalReference: line.payerClaimNumber } });
          }
        }
      });
    }

    for (const line of toDeny) {
      const main = line.adjustments.find((adjustment) => adjustment.group !== "PR") ?? line.adjustments[0];
      await this.claims.recordResponse(
        line.claimId!,
        {
          type: "DENIED",
          receivedOn,
          source: `ERA ${file.traceNumber}`.slice(0, 120),
          payerClaimNumber: line.payerClaimNumber ?? undefined,
          reason: main ? `Denied by payer (${main.group}-${main.reason})` : "Denied by payer",
          reasonCode: main?.reason,
          groupCode: (main?.group as "CO" | undefined) ?? undefined,
          deniedAmount: line.charge,
        },
        user,
        ipAddress,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.remittanceFile.update({ where: { id: file.id }, data: { status: "POSTED", paymentId, postedAt: new Date(), postedById: user.id } });
      await recordAudit(tx, user, "ERA_POSTED", "RemittanceFile", file.id, { details: { posted: toPost.length, denied: toDeny.length }, ipAddress });
    });
    return this.getRemittance(file.id, user);
  }

  async discardRemittance(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const file = await this.prisma.remittanceFile.findFirst({ where: { id, organizationId: user.organizationId }, select: { id: true, status: true } });
    if (!file) throw new NotFoundException("Remittance not found.");
    if (file.status !== "IMPORTED") throw new BadRequestException("Only remittances that haven't been posted can be discarded.");
    await this.prisma.$transaction(async (tx) => {
      await tx.remittanceFile.update({ where: { id }, data: { status: "DISCARDED" } });
      await recordAudit(tx, user, "ERA_DISCARDED", "RemittanceFile", id, { ipAddress });
    });
    return this.getRemittance(id, user);
  }
}
