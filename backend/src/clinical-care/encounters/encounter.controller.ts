// API › Clinical care › encounters · HTTP routes (controller) · used by: Doctor and Biller
// What it does: Doctors document their own encounters; billing reads signed ones and works the coding queue.
import { Body, Controller, ForbiddenException, Get, HttpCode, Param, Patch, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import { Request } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { CodeSetService } from "./code-set.service";
import { DiagnosisSuggestionService } from "./diagnosis-suggestions.service";
import {
  AmendEncounterDto,
  CodingAnswerDto,
  CodingQueryDto,
  CreateEncounterDto,
  CreateFollowUpDto,
  ListEncountersDto,
  ListFollowUpsDto,
  SearchCodesDto,
  SetDiagnosesDto,
  SetProceduresDto,
  SignEncounterDto,
  UpdateEncounterNoteDto,
  UpdateFollowUpDto,
} from "./dto/encounter.dto";
import { EncounterService } from "./encounter.service";
import { FollowUpService } from "./follow-up.service";

/**
 * Doctors document their own encounters; billing reads signed ones and works the
 * coding queue. Record-level rules (author, status, coder) live in the service.
 */
@Controller("encounters")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.EncountersRead)
export class EncounterController {
  constructor(
    private readonly encounters: EncounterService,
    private readonly suggestions: DiagnosisSuggestionService,
  ) {}

  /** ICD-10 codes to consider, from the problem list and earlier visits. Never saved automatically. */
  @Get(":id/diagnosis-suggestions")
  @RequirePermissions(Permission.EncountersRead, Permission.CodingRead)
  diagnosisSuggestions(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.suggestions.suggest(id, user, request.ip);
  }

  @Get()
  list(@Query() query: ListEncountersDto, @CurrentUser() user: AuthenticatedUser) {
    return this.encounters.list(query, user);
  }

  @Get("attention")
  attention(@CurrentUser() user: AuthenticatedUser) {
    return this.encounters.attention(user);
  }

  @Get("coding-summary")
  @RequirePermissions(Permission.EncountersRead, Permission.CodingRead)
  codingSummary(@CurrentUser() user: AuthenticatedUser) {
    return this.encounters.codingSummary(user);
  }

  @Get("cosigners")
  @RequirePermissions(Permission.EncountersSign)
  cosigners(@CurrentUser() user: AuthenticatedUser) {
    return this.encounters.cosigners(user);
  }

  @Get(":id")
  get(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.encounters.get(id, user, request.ip);
  }

  @Post()
  @RequirePermissions(Permission.EncountersWrite)
  create(@Body() dto: CreateEncounterDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.encounters.create(dto, user, request.ip);
  }

  @Patch(":id")
  @RequirePermissions(Permission.EncountersWrite)
  updateNote(@Param("id") id: string, @Body() dto: UpdateEncounterNoteDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.encounters.updateNote(id, dto, user, request.ip);
  }

  @Put(":id/diagnoses")
  @RequirePermissions(Permission.EncountersRead, Permission.CodingWrite)
  setDiagnoses(@Param("id") id: string, @Body() dto: SetDiagnosesDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.encounters.setDiagnoses(id, dto, user, request.ip);
  }

  @Put(":id/procedures")
  @RequirePermissions(Permission.EncountersRead, Permission.CodingWrite)
  setProcedures(@Param("id") id: string, @Body() dto: SetProceduresDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.encounters.setProcedures(id, dto, user, request.ip);
  }

  @Post(":id/sign")
  @HttpCode(200)
  @RequirePermissions(Permission.EncountersSign)
  sign(@Param("id") id: string, @Body() dto: SignEncounterDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.encounters.sign(id, user, request.ip, dto.cosignerId);
  }

  @Post(":id/cosign")
  @HttpCode(200)
  @RequirePermissions(Permission.EncountersSign)
  cosign(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.encounters.cosign(id, user, request.ip);
  }

  @Get(":id/previous-notes")
  @RequirePermissions(Permission.EncountersWrite)
  previousNotes(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.encounters.previousNotes(id, user);
  }

  @Post(":id/amend")
  @HttpCode(200)
  @RequirePermissions(Permission.EncountersSign)
  amend(@Param("id") id: string, @Body() dto: AmendEncounterDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.encounters.amend(id, dto, user, request.ip);
  }

  @Post(":id/coding/start")
  @HttpCode(200)
  @RequirePermissions(Permission.EncountersRead, Permission.CodingApprove)
  startCoding(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.encounters.startReview(id, user, request.ip);
  }

  @Post(":id/coding/queries")
  @HttpCode(200)
  @RequirePermissions(Permission.EncountersRead, Permission.CodingApprove)
  askQuery(@Param("id") id: string, @Body() dto: CodingQueryDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.encounters.askQuery(id, dto, user, request.ip);
  }

  @Post(":id/coding/queries/:queryId/answer")
  @HttpCode(200)
  @RequirePermissions(Permission.EncountersWrite)
  answerQuery(
    @Param("id") id: string,
    @Param("queryId") queryId: string,
    @Body() dto: CodingAnswerDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.encounters.answerQuery(id, queryId, dto, user, request.ip);
  }

  @Post(":id/coding/complete")
  @HttpCode(200)
  @RequirePermissions(Permission.EncountersRead, Permission.CodingApprove)
  completeCoding(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.encounters.completeCoding(id, user, request.ip);
  }

  @Post(":id/coding/reopen")
  @HttpCode(200)
  @RequirePermissions(Permission.EncountersRead, Permission.CodingApprove)
  reopenCoding(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.encounters.reopenCoding(id, user, request.ip);
  }
}

@Controller("code-sets")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.CodingRead)
export class CodeSetController {
  constructor(private readonly codeSets: CodeSetService) {}

  @Get("search")
  search(@Query() query: SearchCodesDto) {
    return this.codeSets.search(query.system, query.q, query.limit);
  }

  @Get("status")
  status() {
    return this.codeSets.status();
  }
}

@Controller("follow-ups")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.AppointmentsRead)
export class FollowUpController {
  constructor(private readonly followUps: FollowUpService) {}

  @Get()
  list(@Query() query: ListFollowUpsDto, @CurrentUser() user: AuthenticatedUser) {
    return this.followUps.list(query, user);
  }

  /** Doctors (encounters.write) and the front desk (appointments.write). */
  @Post()
  create(@Body() dto: CreateFollowUpDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    if (!user.permissions.includes(Permission.EncountersWrite) && !user.permissions.includes(Permission.AppointmentsWrite)) {
      throw new ForbiddenException("You do not have permission to request follow-ups.");
    }
    return this.followUps.create(dto, user, request.ip);
  }

  @Patch(":id")
  @RequirePermissions(Permission.AppointmentsRead, Permission.AppointmentsWrite)
  update(@Param("id") id: string, @Body() dto: UpdateFollowUpDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.followUps.update(id, dto, user, request.ip);
  }
}
