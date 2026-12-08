// API › Revenue cycle › billing · HTTP routes (controller) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Payers and fee schedule: billing maintains them; administrators may too.
import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, Patch, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import { Request } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { IsBoolean, IsIn, IsString, MaxLength } from "class-validator";
import { AfterDto } from "../../platform/common/paging";
import { SavedCardService } from "../payments-online/saved-card.service";
import { AutopayService, type AutopayTarget } from "./autopay.service";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { BillingConfigService } from "./billing-config.service";
import { ClaimService } from "./claim.service";
import { DenialService } from "./denial.service";
import {
  AssignClaimDto,
  DenialReasonCodeDto,
  CloseClaimDto,
  CreateClaimDto,
  CreatePaymentDto,
  FeeDto,
  ListClaimsDto,
  ListDenialsDto,
  ListPaymentsDto,
  CreateRefundDto,
  IssueStatementDto,
  StatementBatchDto,
  StatementBatchQuery,
  PayerDto,
  ReconcilePaymentDto,
  ReportPeriodDto,
  VoidDto,
  RecordResponseDto,
  RecordSubmissionDto,
  ReversePaymentDto,
  SetAllocationsDto,
  UpdateClaimLinesDto,
  UpdateDenialDto,
  UpdateFeeDto,
  UpdatePayerDto,
} from "./dto/billing.dto";
import { PaymentService } from "./payment.service";
import { DenialInsightsService } from "./denial-insights.service";
import { ReceivablesService } from "./receivables.service";
import { PerformanceReportService } from "./performance-report.service";
import { ReportService } from "./report.service";
import { StatementService } from "./statement.service";
import { NotInDemo } from "../../platform/common/demo-mode";

function requireAny(user: AuthenticatedUser, permissions: Permission[], message: string) {
  if (!permissions.some((permission) => user.permissions.includes(permission))) throw new ForbiddenException(message);
}

/** Payers and fee schedule: billing maintains them; administrators may too. */
@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class BillingConfigController {
  constructor(private readonly config: BillingConfigService) {}

  private read(user: AuthenticatedUser) {
    requireAny(user, [Permission.ClaimsRead, Permission.OrganizationManage], "You do not have access to billing configuration.");
  }

  private write(user: AuthenticatedUser) {
    requireAny(user, [Permission.ChargesWrite, Permission.OrganizationManage], "You do not have permission to change billing configuration.");
  }

  @Get("payers")
  listPayers(@CurrentUser() user: AuthenticatedUser) {
    this.read(user);
    return this.config.listPayers(user);
  }

  @Post("payers")
  createPayer(@Body() dto: PayerDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.write(user);
    return this.config.createPayer(dto, user, request.ip);
  }

  @Patch("payers/:id")
  updatePayer(@Param("id") id: string, @Body() dto: UpdatePayerDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.write(user);
    return this.config.updatePayer(id, dto, user, request.ip);
  }

  @Get("fee-schedule")
  listFees(@CurrentUser() user: AuthenticatedUser) {
    this.read(user);
    return this.config.listFees(user);
  }

  @Post("fee-schedule")
  createFee(@Body() dto: FeeDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.write(user);
    return this.config.createFee(dto, user, request.ip);
  }

  @Patch("fee-schedule/:id")
  updateFee(@Param("id") id: string, @Body() dto: UpdateFeeDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.write(user);
    return this.config.updateFee(id, dto, user, request.ip);
  }
}

@Controller("claims")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.ClaimsRead)
export class ClaimController {
  constructor(private readonly claims: ClaimService) {}

  @Get()
  list(@Query() query: ListClaimsDto, @CurrentUser() user: AuthenticatedUser) {
    return this.claims.list(query, user);
  }

  @Get("charge-queue")
  @RequirePermissions(Permission.ClaimsRead, Permission.ChargesWrite)
  chargeQueue(@CurrentUser() user: AuthenticatedUser) {
    return this.claims.chargeQueue(user);
  }

  @Get("assignees")
  @RequirePermissions(Permission.ClaimsRead, Permission.ClaimsWrite)
  assignees(@CurrentUser() user: AuthenticatedUser) {
    return this.claims.assignees(user);
  }

  @Get(":id")
  get(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.claims.get(id, user);
  }

  @Patch(":id/assignee")
  @RequirePermissions(Permission.ClaimsWrite)
  assign(@Param("id") id: string, @Body() dto: AssignClaimDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.claims.assign(id, dto.assignedToId || null, user, request.ip);
  }

  @Post()
  @RequirePermissions(Permission.ChargesWrite, Permission.ClaimsWrite)
  create(@Body() dto: CreateClaimDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.claims.create(dto, user, request.ip);
  }

  @Put(":id/lines")
  @RequirePermissions(Permission.ClaimsWrite)
  updateLines(@Param("id") id: string, @Body() dto: UpdateClaimLinesDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.claims.updateLines(id, dto, user, request.ip);
  }

  @Post(":id/validate")
  @HttpCode(200)
  @RequirePermissions(Permission.ClaimsWrite)
  validate(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.claims.validate(id, user);
  }

  @Post(":id/approve")
  @HttpCode(200)
  @RequirePermissions(Permission.ClaimsSubmit)
  approve(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.claims.approve(id, user, request.ip);
  }

  @Post(":id/submission")
  @HttpCode(200)
  @RequirePermissions(Permission.ClaimsSubmit)
  recordSubmission(@Param("id") id: string, @Body() dto: RecordSubmissionDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.claims.recordSubmission(id, dto, user, request.ip);
  }

  @Post(":id/responses")
  @HttpCode(200)
  @RequirePermissions(Permission.ClaimsSubmit)
  recordResponse(@Param("id") id: string, @Body() dto: RecordResponseDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.claims.recordResponse(id, dto, user, request.ip);
  }

  @Post(":id/correct")
  @HttpCode(200)
  @RequirePermissions(Permission.ClaimsWrite)
  correct(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.claims.correct(id, user, request.ip);
  }

  @Post(":id/close")
  @HttpCode(200)
  @RequirePermissions(Permission.ClaimsWrite)
  close(@Param("id") id: string, @Body() dto: CloseClaimDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.claims.close(id, dto, user, request.ip);
  }
}

@Controller("payments")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.PaymentsRead)
export class PaymentController {
  constructor(private readonly payments: PaymentService) {}

  @Get()
  list(@Query() query: ListPaymentsDto, @CurrentUser() user: AuthenticatedUser) {
    return this.payments.list(query, user);
  }

  @Get("reconciliation")
  @RequirePermissions(Permission.PaymentsRead, Permission.PaymentsPost)
  reconciliation(@CurrentUser() user: AuthenticatedUser) {
    return this.payments.reconciliationQueue(user);
  }

  @Get(":id")
  get(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.payments.get(id, user);
  }

  @Post(":id/reconcile")
  @HttpCode(200)
  @RequirePermissions(Permission.PaymentsRead, Permission.PaymentsPost)
  reconcile(@Param("id") id: string, @Body() dto: ReconcilePaymentDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.payments.reconcile(id, dto.depositReference, user, request.ip);
  }

  @Get(":id/claim-options")
  @RequirePermissions(Permission.PaymentsRead, Permission.PaymentsPost)
  claimOptions(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.payments.claimOptions(id, user);
  }

  @Post()
  @RequirePermissions(Permission.PaymentsRead, Permission.PaymentsPost)
  create(@Body() dto: CreatePaymentDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.payments.create(dto, user, request.ip);
  }

  @Put(":id/allocations")
  @RequirePermissions(Permission.PaymentsRead, Permission.PaymentsPost)
  setAllocations(@Param("id") id: string, @Body() dto: SetAllocationsDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.payments.setAllocations(id, dto.allocations, user, request.ip);
  }

  @Post(":id/post")
  @HttpCode(200)
  @RequirePermissions(Permission.PaymentsRead, Permission.PaymentsPost)
  post(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.payments.post(id, user, request.ip);
  }

  @Post(":id/reverse")
  @HttpCode(200)
  @RequirePermissions(Permission.PaymentsRead, Permission.PaymentsPost)
  reverse(@Param("id") id: string, @Body() dto: ReversePaymentDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.payments.reverse(id, dto.reason, user, request.ip);
  }
}

@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class DenialController {
  constructor(
    private readonly denials: DenialService,
    private readonly receivables: ReceivablesService,
    private readonly insights: DenialInsightsService,
  ) {}

  @Get("denials/insights")
  @RequirePermissions(Permission.ClaimsRead)
  denialInsights(@Query() query: ReportPeriodDto, @CurrentUser() user: AuthenticatedUser) {
    requireAny(user, [Permission.DenialsManage, Permission.ReportsFinancial], "You do not have access to denial analysis.");
    return this.insights.insights(query.from, query.to, user);
  }

  @Get("denials/reason-codes")
  @RequirePermissions(Permission.ClaimsRead)
  reasonCodes(@CurrentUser() user: AuthenticatedUser) {
    requireAny(user, [Permission.DenialsManage, Permission.OrganizationManage], "You do not have access to denial reason codes.");
    return this.insights.reasonCodes(user);
  }

  @Put("denials/reason-codes/:code")
  saveReasonCode(@Param("code") code: string, @Body() dto: DenialReasonCodeDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    requireAny(user, [Permission.DenialsManage, Permission.OrganizationManage], "Only billing staff and administrators can change reason codes.");
    return this.insights.setReasonCode(code, dto, user, request.ip);
  }

  @Delete("denials/reason-codes/:code")
  resetReasonCode(@Param("code") code: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    requireAny(user, [Permission.DenialsManage, Permission.OrganizationManage], "Only billing staff and administrators can change reason codes.");
    return this.insights.resetReasonCode(code, user, request.ip);
  }

  @Get("denials")
  @RequirePermissions(Permission.ClaimsRead)
  list(@Query() query: ListDenialsDto, @CurrentUser() user: AuthenticatedUser) {
    return this.denials.list(query, user);
  }

  @Get("denials/assignees")
  @RequirePermissions(Permission.DenialsManage)
  assignees(@CurrentUser() user: AuthenticatedUser) {
    return this.denials.assignees(user);
  }

  @Patch("denials/:id")
  @RequirePermissions(Permission.ClaimsRead, Permission.DenialsManage)
  update(@Param("id") id: string, @Body() dto: UpdateDenialDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.denials.update(id, dto, user, request.ip);
  }

  @Get("receivables")
  @RequirePermissions(Permission.ClaimsRead, Permission.PaymentsRead)
  aging(@CurrentUser() user: AuthenticatedUser) {
    return this.receivables.aging(user);
  }
}

/** Patient balances, statements and refunds (staff). */
@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class StatementController {
  constructor(private readonly statements: StatementService) {}

  @Get("patient-balances")
  @RequirePermissions(Permission.InvoicesRead)
  balances(@CurrentUser() user: AuthenticatedUser) {
    return this.statements.balances(user);
  }

  @Get("statements")
  @RequirePermissions(Permission.InvoicesRead)
  list(@Query("patientId") patientId: string | undefined, @Query("after") after: string | undefined, @CurrentUser() user: AuthenticatedUser) {
    return this.statements.listStatements(user, patientId || undefined, after || undefined);
  }

  @Get("statements/batch-preview")
  @RequirePermissions(Permission.InvoicesRead, Permission.ChargesWrite)
  batchPreview(@Query() dto: StatementBatchQuery, @CurrentUser() user: AuthenticatedUser) {
    return this.statements.batchPreview(user, dto.minBalance ?? 5, dto.skipIfSentWithinDays ?? 25);
  }

  @Get("statements/:id")
  @RequirePermissions(Permission.InvoicesRead)
  get(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.statements.getStatement(id, user);
  }

  @Post("statements/batch")
  @RequirePermissions(Permission.InvoicesRead, Permission.ChargesWrite)
  issueBatch(@Body() dto: StatementBatchDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.statements.issueBatch(user, dto.minBalance ?? 5, dto.skipIfSentWithinDays ?? 25, request.ip);
  }

  @Post("statements")
  @RequirePermissions(Permission.InvoicesRead, Permission.ChargesWrite)
  issue(@Body() dto: IssueStatementDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.statements.issue(dto.patientId, user, request.ip);
  }

  @Post("statements/:id/void")
  @HttpCode(200)
  @RequirePermissions(Permission.InvoicesRead, Permission.ChargesWrite)
  void(@Param("id") id: string, @Body() dto: VoidDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.statements.voidStatement(id, dto.reason, user, request.ip);
  }

  @Get("patient-credits")
  @RequirePermissions(Permission.PaymentsRead)
  credits(@CurrentUser() user: AuthenticatedUser) {
    return this.statements.credits(user);
  }

  @Get("refunds")
  @RequirePermissions(Permission.PaymentsRead)
  refunds(@Query() query: AfterDto, @CurrentUser() user: AuthenticatedUser) {
    return this.statements.listRefunds(user, query.after);
  }

  @Post("refunds")
  @RequirePermissions(Permission.PaymentsRead, Permission.RefundsIssue)
  createRefund(@Body() dto: CreateRefundDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.statements.createRefund(dto, user, request.ip);
  }

  @Post("refunds/:id/void")
  @HttpCode(200)
  @RequirePermissions(Permission.PaymentsRead, Permission.RefundsIssue)
  voidRefund(@Param("id") id: string, @Body() dto: VoidDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.statements.voidRefund(id, dto.reason, user, request.ip);
  }
}

/** The patient's own bills and visit notes. */
class AutopayDto {
  @IsIn(["PLAN", "MEMBERSHIP"]) target!: AutopayTarget;
  @IsString() @MaxLength(40) id!: string;
  @IsBoolean() enabled!: boolean;
}

/** A patient's saved card and what it pays automatically. */
@NotInDemo()
@Controller("portal/autopay")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.SelfPortal)
export class PortalAutopayController {
  constructor(
    private readonly autopay: AutopayService,
    private readonly cards: SavedCardService,
  ) {}

  @Get()
  mine(@CurrentUser() user: AuthenticatedUser) {
    return this.autopay.mine(user);
  }

  @Post()
  @HttpCode(200)
  set(@Body() dto: AutopayDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.autopay.setAutopay(user, dto, request.ip);
  }

  @Post("card")
  @HttpCode(200)
  saveCard(@CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.cards.startSaving(user, request.ip);
  }

  @Delete("card")
  async removeCard(@CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    await this.cards.remove(user, request.ip);
    return this.autopay.mine(user);
  }
}

@Controller("portal")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.SelfPortal)
export class PortalController {
  constructor(private readonly statements: StatementService) {}

  @Get("billing")
  billing(@CurrentUser() user: AuthenticatedUser) {
    return this.statements.myBilling(user);
  }

  @Get("statements/:id")
  statement(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.statements.myStatement(id, user);
  }

  @Get("visits")
  visits(@CurrentUser() user: AuthenticatedUser) {
    return this.statements.myVisits(user);
  }
}

@Controller("reports")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.ReportsFinancial)
export class ReportController {
  constructor(
    private readonly reports: ReportService,
    private readonly performance: PerformanceReportService,
  ) {}

  @Get("payers")
  payers(@Query() query: ReportPeriodDto, @CurrentUser() user: AuthenticatedUser) {
    return this.performance.payerScorecard(query.from, query.to, user);
  }

  /** Scheduling figures: administrators see the organization, clinicians their own schedule. */
  @Get("operations")
  @RequirePermissions(Permission.ReportsOperational)
  operations(@Query() query: ReportPeriodDto, @CurrentUser() user: AuthenticatedUser) {
    return this.performance.operations(query.from, query.to, user);
  }

  @Get("revenue")
  revenue(@Query() query: ReportPeriodDto, @CurrentUser() user: AuthenticatedUser) {
    return this.reports.revenue(query.from, query.to, user);
  }
}
