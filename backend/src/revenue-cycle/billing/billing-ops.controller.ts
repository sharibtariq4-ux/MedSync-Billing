// API › Revenue cycle › billing · HTTP routes (controller) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Clearinghouse responses (999/277/271), batch eligibility (270) and claim status (276) requests, patient write-offs and collections, payment plans, payer contract rates and underpayments.
import { Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, Put, Query, Req, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Request } from "express";
import { memoryStorage } from "multer";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AfterDto } from "../../platform/common/paging";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { ContractService } from "./contract.service";
import {
  CollectionsDto,
  DaysQueryDto,
  IdListDto,
  ImportRemittanceDto,
  ListPlansDto,
  PaymentPlanDto,
  PlanStatusDto,
  SaveRatesDto,
  SeedRatesDto,
  WriteOffDto,
} from "./dto/edi.dto";
import { EdiInboundService } from "./edi-inbound.service";
import { PatientAccountService } from "./patient-account.service";

function requireAny(user: AuthenticatedUser, permissions: Permission[], message: string) {
  if (!permissions.some((permission) => user.permissions.includes(permission))) throw new ForbiddenException(message);
}

const ediUpload = FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 2 } });

/**
 * Stage 7b billing operations: clearinghouse responses (999/277/271), batch
 * eligibility (270) and claim status (276) requests, patient write-offs and
 * collections, payment plans, payer contract rates and underpayments.
 */
@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class BillingOpsController {
  constructor(
    private readonly inbound: EdiInboundService,
    private readonly accounts: PatientAccountService,
    private readonly contracts: ContractService,
  ) {}

  /* ---------- Clearinghouse files ---------- */

  /** Any clearinghouse response: 835, 999, 277/277CA or 271 (multipart "file" or JSON). */
  @Post("edi/import")
  @RequirePermissions(Permission.ClaimsRead)
  @UseInterceptors(ediUpload)
  importFile(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: Partial<ImportRemittanceDto>,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    requireAny(user, [Permission.ClaimsSubmit, Permission.PaymentsPost], "You do not have permission to import clearinghouse files.");
    const content = file ? file.buffer.toString("latin1") : body.content ?? "";
    if (content.includes("ST*835") || /ST.835/.test(content.slice(0, 400))) {
      requireAny(user, [Permission.PaymentsPost], "You do not have permission to import remittances.");
    }
    return this.inbound.importFile(file?.originalname ?? body.fileName ?? "clearinghouse.txt", content, user, request.ip);
  }

  @Get("edi/inbound")
  @RequirePermissions(Permission.ClaimsRead)
  inboundFiles(@Query() query: AfterDto, @CurrentUser() user: AuthenticatedUser) {
    return this.inbound.listInbound(user, query.after);
  }

  @Get("edi/eligibility-candidates")
  @RequirePermissions(Permission.PatientsRead)
  eligibilityCandidates(@Query() query: DaysQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.inbound.eligibilityCandidates(user, query.days ?? 7);
  }

  @Post("edi/eligibility-requests")
  @RequirePermissions(Permission.PatientsRead)
  eligibilityRequests(@Body() dto: IdListDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    requireAny(user, [Permission.PatientsWrite, Permission.ClaimsSubmit], "You do not have permission to request eligibility.");
    return this.inbound.create270(dto.ids, user, request.ip);
  }

  @Get("edi/status-candidates")
  @RequirePermissions(Permission.ClaimsRead, Permission.ClaimsSubmit)
  statusCandidates(@Query() query: DaysQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.inbound.statusCandidates(user, query.days ?? 21);
  }

  @Post("edi/status-requests")
  @RequirePermissions(Permission.ClaimsRead, Permission.ClaimsSubmit)
  statusRequests(@Body() dto: IdListDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.inbound.create276(dto.ids, user, request.ip);
  }

  /* ---------- Patient account ---------- */

  private readAccount(user: AuthenticatedUser) {
    requireAny(user, [Permission.ClaimsRead, Permission.InvoicesRead], "You do not have access to patient accounts.");
  }

  private writeAccount(user: AuthenticatedUser) {
    requireAny(user, [Permission.PaymentsPost], "You do not have permission to adjust patient accounts.");
  }

  @Get("patients/:id/account")
  account(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    this.readAccount(user);
    return this.accounts.account(id, user);
  }

  @Post("patients/:id/write-offs")
  writeOff(@Param("id") id: string, @Body() dto: WriteOffDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.writeAccount(user);
    return this.accounts.writeOff(id, dto, user, request.ip);
  }

  @Put("patients/:id/collections")
  collections(@Param("id") id: string, @Body() dto: CollectionsDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.writeAccount(user);
    return this.accounts.setCollections(id, dto, user, request.ip);
  }

  @Get("payment-plans")
  plans(@Query() query: ListPlansDto, @CurrentUser() user: AuthenticatedUser) {
    this.readAccount(user);
    return this.accounts.plans(user, query);
  }

  @Post("payment-plans")
  createPlan(@Body() dto: PaymentPlanDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.writeAccount(user);
    return this.accounts.createPlan(dto, user, request.ip);
  }

  @Patch("payment-plans/:id")
  planStatus(@Param("id") id: string, @Body() dto: PlanStatusDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.writeAccount(user);
    return this.accounts.setPlanStatus(id, dto.status, user, request.ip);
  }

  /* ---------- Contracts & underpayments ---------- */

  private writeContracts(user: AuthenticatedUser) {
    requireAny(user, [Permission.ChargesWrite, Permission.OrganizationManage], "You do not have permission to change payer contracts.");
  }

  @Get("contract-rates")
  @RequirePermissions(Permission.ClaimsRead)
  rates(@Query("payerId") payerId: string | undefined, @CurrentUser() user: AuthenticatedUser) {
    return this.contracts.listRates(user, payerId);
  }

  @Put("contract-rates/:payerId")
  saveRates(@Param("payerId") payerId: string, @Body() dto: SaveRatesDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.writeContracts(user);
    return this.contracts.saveRates(payerId, dto.rates, user, request.ip);
  }

  @Post("contract-rates/:payerId/seed")
  seed(@Param("payerId") payerId: string, @Body() dto: SeedRatesDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.writeContracts(user);
    return this.contracts.seedFromFeeSchedule(payerId, dto.percent, user, request.ip);
  }

  @Delete("contract-rates/:id")
  deleteRate(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.writeContracts(user);
    return this.contracts.deleteRate(id, user, request.ip);
  }

  @Get("reports/underpayments")
  @RequirePermissions(Permission.ClaimsRead, Permission.PaymentsRead)
  underpayments(@CurrentUser() user: AuthenticatedUser) {
    return this.contracts.underpayments(user);
  }
}
