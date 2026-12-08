// API › Revenue cycle › billing · HTTP routes (controller) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Electronic claims (837P), remittance import (835), claim forms (CMS-1500), secondary claims, prior authorizations, attachments, custom claim rules, patient ledger and superbills.
import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Request, Response } from "express";
import { InstitutionalClaimDto, ReferringProviderDto } from "./dto/billing.dto";
import { IsObject } from "class-validator";

/** The CMS-1500 boxes kept only on the paper form; cms1500.ts checks each one. */
class PaperFormDto {
  @IsObject() boxes!: Record<string, unknown>;
}
import { ADMISSION_SOURCES, ADMISSION_TYPES, FACILITY_TYPES, PATIENT_STATUSES } from "./institutional";
import { memoryStorage } from "multer";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AfterDto } from "../../platform/common/paging";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { BillingToolsService } from "./billing-tools.service";
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_TYPES, ClaimAttachmentService } from "./claim-attachment.service";
import { ClaimService } from "./claim.service";
import {
  AttachmentMetaDto,
  ClaimRuleDto,
  CreateBatchDto,
  EdiSettingsDto,
  ImportRemittanceDto,
  ListPriorAuthDto,
  PriorAuthDto,
  PriorAuthNumberDto,
  SecondaryClaimDto,
  UpdateClaimRuleDto,
  UpdatePriorAuthDto,
} from "./dto/edi.dto";
import { EdiService } from "./edi.service";
import { PriorAuthService } from "./prior-auth.service";

function requireAny(user: AuthenticatedUser, permissions: Permission[], message: string) {
  if (!permissions.some((permission) => user.permissions.includes(permission))) throw new ForbiddenException(message);
}

const attachmentUpload = FileInterceptor("file", {
  storage: memoryStorage(),
  limits: { fileSize: ATTACHMENT_MAX_BYTES, files: 1, fields: 4 },
});

const remittanceUpload = FileInterceptor("file", {
  storage: memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 2 },
});

/**
 * Stage 7a billing: electronic claims (837P), remittance import (835), claim forms
 * (CMS-1500), secondary claims, prior authorizations, attachments, custom claim
 * rules, patient ledger and superbills.
 */
@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class BillingEdiController {
  constructor(
    private readonly edi: EdiService,
    private readonly claims: ClaimService,
    private readonly attachments: ClaimAttachmentService,
    private readonly priorAuths: PriorAuthService,
    private readonly tools: BillingToolsService,
  ) {}

  /* ---------- EDI settings ---------- */

  @Get("edi/settings")
  @RequirePermissions(Permission.ClaimsRead)
  settings(@CurrentUser() user: AuthenticatedUser) {
    return this.edi.settings(user);
  }

  @Put("edi/settings")
  updateSettings(@Body() dto: EdiSettingsDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    requireAny(user, [Permission.ClaimsSubmit, Permission.OrganizationManage], "You do not have permission to change electronic claims settings.");
    return this.edi.updateSettings(dto, user, request.ip);
  }

  /* ---------- 837P ---------- */

  @Get("edi/claims-ready")
  @RequirePermissions(Permission.ClaimsRead, Permission.ClaimsSubmit)
  readyClaims(@CurrentUser() user: AuthenticatedUser) {
    return this.edi.readyClaims(user);
  }

  @Get("edi/batches")
  @RequirePermissions(Permission.ClaimsRead)
  batches(@Query() query: AfterDto, @CurrentUser() user: AuthenticatedUser) {
    return this.edi.listBatches(user, query.after);
  }

  @Post("edi/batches")
  @RequirePermissions(Permission.ClaimsRead, Permission.ClaimsSubmit)
  createBatch(@Body() dto: CreateBatchDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.edi.createBatch(dto.claimIds, user, request.ip);
  }

  @Get("edi/batches/:id/file")
  @RequirePermissions(Permission.ClaimsRead)
  async batchFile(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) response: Response) {
    const file = await this.edi.batchFile(id, user);
    response.set({
      "Content-Type": "text/plain; charset=us-ascii",
      "Content-Disposition": `attachment; filename="${file.fileName}"`,
      "Cache-Control": "no-store",
    });
    return new StreamableFile(Buffer.from(file.content, "latin1"));
  }

  /* ---------- 835 ---------- */

  @Get("edi/remittances")
  @RequirePermissions(Permission.PaymentsRead)
  remittances(@Query() query: AfterDto, @CurrentUser() user: AuthenticatedUser) {
    return this.edi.listRemittances(user, query.after);
  }

  @Get("edi/remittances/:id")
  @RequirePermissions(Permission.PaymentsRead)
  remittance(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.edi.getRemittance(id, user);
  }

  /** Accepts the 835 as a file upload (multipart "file") or as JSON { fileName, content }. */
  @Post("edi/remittances")
  @RequirePermissions(Permission.PaymentsRead, Permission.PaymentsPost)
  @UseInterceptors(remittanceUpload)
  importRemittance(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: Partial<ImportRemittanceDto>,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    const fileName = file?.originalname ?? body.fileName ?? "remittance.835";
    const content = file ? file.buffer.toString("latin1") : body.content ?? "";
    return this.edi.importRemittance(fileName, content, user, request.ip);
  }

  @Post("edi/remittances/:id/post")
  @HttpCode(200)
  @RequirePermissions(Permission.PaymentsRead, Permission.PaymentsPost)
  postRemittance(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.edi.postRemittance(id, user, request.ip);
  }

  @Post("edi/remittances/:id/discard")
  @HttpCode(200)
  @RequirePermissions(Permission.PaymentsRead, Permission.PaymentsPost)
  discardRemittance(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.edi.discardRemittance(id, user, request.ip);
  }

  /* ---------- Claim form, secondary claims, prior auth number ---------- */

  @Get("claims/:id/form")
  @RequirePermissions(Permission.ClaimsRead)
  claimForm(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.edi.claimForm(id, user);
  }

  @Put("claims/:id/form")
  @RequirePermissions(Permission.ClaimsWrite)
  saveClaimForm(@Param("id") id: string, @Body() dto: PaperFormDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.edi.savePaperForm(id, dto.boxes, user, request.ip);
  }

  @Post("claims/:id/secondary")
  @RequirePermissions(Permission.ClaimsWrite)
  secondary(@Param("id") id: string, @Body() dto: SecondaryClaimDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.claims.createSecondary(id, dto.policyId, user, request.ip);
  }

  @Put("claims/:id/referring-provider")
  @RequirePermissions(Permission.ClaimsWrite)
  setReferring(@Param("id") id: string, @Body() dto: ReferringProviderDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.claims.setReferringProvider(id, dto, user, request.ip);
  }

  @Get("institutional-codes")
  @RequirePermissions(Permission.ClaimsRead)
  institutionalCodes() {
    return { facilityTypes: FACILITY_TYPES, admissionTypes: ADMISSION_TYPES, admissionSources: ADMISSION_SOURCES, patientStatuses: PATIENT_STATUSES };
  }

  @Put("claims/:id/claim-type")
  @RequirePermissions(Permission.ClaimsWrite)
  setClaimType(@Param("id") id: string, @Body() dto: InstitutionalClaimDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.claims.setInstitutional(id, dto, user, request.ip);
  }

  @Put("claims/:id/prior-auth")
  @RequirePermissions(Permission.ClaimsWrite)
  setPriorAuth(@Param("id") id: string, @Body() dto: PriorAuthNumberDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.claims.setPriorAuthNumber(id, dto.priorAuthNumber ?? null, user, request.ip);
  }

  /* ---------- Attachments ---------- */

  @Get("claim-attachment-types")
  @RequirePermissions(Permission.ClaimsRead)
  attachmentTypes() {
    return Object.entries(ATTACHMENT_TYPES).map(([code, label]) => ({ code, label }));
  }

  @Post("claims/:id/attachments")
  @RequirePermissions(Permission.ClaimsWrite)
  @UseInterceptors(attachmentUpload)
  upload(
    @Param("id") id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() meta: AttachmentMetaDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.attachments.upload(id, file, meta, user, request.ip);
  }

  @Get("claims/:id/attachments/:attachmentId")
  @RequirePermissions(Permission.ClaimsRead)
  async download(
    @Param("id") id: string,
    @Param("attachmentId") attachmentId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    const file = await this.attachments.read(id, attachmentId, user);
    response.set({
      "Content-Type": file.mimeType,
      "Content-Disposition": `inline; filename="${file.fileName.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    return new StreamableFile(file.buffer);
  }

  @Delete("claims/:id/attachments/:attachmentId")
  @RequirePermissions(Permission.ClaimsWrite)
  removeAttachment(@Param("id") id: string, @Param("attachmentId") attachmentId: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.attachments.remove(id, attachmentId, user, request.ip);
  }

  /* ---------- Prior authorizations ---------- */

  private canReadAuths(user: AuthenticatedUser) {
    requireAny(user, [Permission.ClaimsRead, Permission.PatientsWrite], "You do not have access to prior authorizations.");
  }

  private canWriteAuths(user: AuthenticatedUser) {
    requireAny(user, [Permission.ClaimsWrite, Permission.PatientsWrite], "You do not have permission to change prior authorizations.");
  }

  @Get("prior-authorizations")
  listAuths(@Query() query: ListPriorAuthDto, @CurrentUser() user: AuthenticatedUser) {
    this.canReadAuths(user);
    return this.priorAuths.list(user, query);
  }

  @Post("prior-authorizations")
  createAuth(@Body() dto: PriorAuthDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.canWriteAuths(user);
    return this.priorAuths.create(dto, user, request.ip);
  }

  @Patch("prior-authorizations/:id")
  updateAuth(@Param("id") id: string, @Body() dto: UpdatePriorAuthDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.canWriteAuths(user);
    return this.priorAuths.update(id, dto, user, request.ip);
  }

  /* ---------- Custom claim rules ---------- */

  private canWriteRules(user: AuthenticatedUser) {
    requireAny(user, [Permission.ChargesWrite, Permission.OrganizationManage], "You do not have permission to change claim rules.");
  }

  @Get("claim-rules")
  listRules(@CurrentUser() user: AuthenticatedUser) {
    requireAny(user, [Permission.ClaimsRead, Permission.OrganizationManage], "You do not have access to claim rules.");
    return this.tools.listRules(user).then((rules) => ({ rules, types: this.tools.ruleTypes() }));
  }

  @Post("claim-rules")
  createRule(@Body() dto: ClaimRuleDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.canWriteRules(user);
    return this.tools.createRule(dto, user, request.ip);
  }

  @Patch("claim-rules/:id")
  updateRule(@Param("id") id: string, @Body() dto: UpdateClaimRuleDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.canWriteRules(user);
    return this.tools.updateRule(id, dto, user, request.ip);
  }

  @Delete("claim-rules/:id")
  deleteRule(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.canWriteRules(user);
    return this.tools.deleteRule(id, user, request.ip);
  }

  /* ---------- Ledger and superbill ---------- */

  @Get("patients/:id/ledger")
  ledger(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    requireAny(user, [Permission.ClaimsRead, Permission.InvoicesRead], "You do not have access to patient accounts.");
    return this.tools.ledger(id, user);
  }

  @Get("superbill-template")
  superbillTemplate(@CurrentUser() user: AuthenticatedUser) {
    requireAny(user, [Permission.EncountersRead, Permission.ClaimsRead], "You do not have access to superbills.");
    return this.tools.superbillTemplate(user);
  }

  @Get("encounters/:id/superbill")
  superbill(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    requireAny(user, [Permission.EncountersRead, Permission.ClaimsRead], "You do not have access to this visit.");
    return this.tools.superbill(id, user);
  }

  @Get("encounters/:id/receipt")
  receipt(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    requireAny(user, [Permission.ClaimsRead, Permission.InvoicesRead, Permission.PaymentsRead], "You do not have access to receipts.");
    return this.tools.receipt(id, user);
  }

  @Get("patients/:id/receipts")
  patientReceipts(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    requireAny(user, [Permission.ClaimsRead, Permission.InvoicesRead, Permission.PaymentsRead], "You do not have access to receipts.");
    return this.tools.receiptsFor(id, user);
  }

  @Get("portal/receipts")
  myReceipts(@CurrentUser() user: AuthenticatedUser) {
    requireAny(user, [Permission.SelfPortal], "Receipts are in the patient portal.");
    return this.tools.myReceipts(user);
  }

  @Get("portal/receipts/:encounterId")
  myReceipt(@Param("encounterId") encounterId: string, @CurrentUser() user: AuthenticatedUser) {
    requireAny(user, [Permission.SelfPortal], "Receipts are in the patient portal.");
    return this.tools.myReceipt(encounterId, user);
  }
}
