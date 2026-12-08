// API › AI assistant › ai · module wiring · used by: all portals (MedBot)
// What it does: Connects the ai module's parts and holds its HTTP routes under /api/v1/ai, /api/v1/first-aid.
import { Body, Controller, Delete, Get, HttpCode, Module, Param, Post, Put, Req, Res, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { UserRole } from "@prisma/client";
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { Request, Response } from "express";
import { AppointmentModule } from "../../front-desk/appointments/appointment.module";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthModule } from "../../access/auth/auth.module";
import { EncounterModule } from "../../clinical-care/encounters/encounter.module";
import { OperationsModule } from "../../practice-operations/operations/operations.module";
import { PatientModule } from "../../clinical-care/patients/patient.module";
import { UserModule } from "../../access/users/user.module";
import { WorkModule } from "../../practice-operations/work/work.module";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { BillingModule } from "../../revenue-cycle/billing/billing.module";
import { ProviderModule } from "../../front-desk/providers/provider.module";
import { AccountsModule } from "../../access/accounts/accounts.module";
import { ClinicalModule } from "../../clinical-care/clinical/clinical.module";
import { AiToolsService } from "./ai-tools.service";
import { ActionsService } from "./assistant/actions.service";
import { AssistantService } from "./assistant/assistant.service";
import { FIRST_AID, FIRST_AID_RULES } from "./assistant/first-aid";
import { KnowledgeService } from "./assistant/knowledge.service";
import { RecordsService } from "./assistant/records.service";
import { HealthSummaryService } from "./assistant/sources/health-summary.service";
import { MedicalSourcesService } from "./assistant/sources/medical-sources.service";
import { AiService, ChatEvent } from "./ai.service";

export class ChatDto {
  @IsOptional() @IsString() @MaxLength(40) conversationId?: string;
  @IsString() @MinLength(1) @MaxLength(4000) message!: string;
}

export class ScribeDto {
  @IsString() @MaxLength(40) encounterId!: string;
  @IsString() @MinLength(20) @MaxLength(30_000) transcript!: string;
}

export class AiSettingsDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(5) @IsIn(Object.values(UserRole), { each: true }) roles?: UserRole[];
}

@Controller("ai")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.AiUse)
export class AiController {
  constructor(
    private readonly ai: AiService,
    private readonly actions: ActionsService,
  ) {}

  @Get("status")
  status(@CurrentUser() user: AuthenticatedUser) {
    return this.ai.status(user);
  }

  @Get("settings")
  @RequirePermissions(Permission.OrganizationManage)
  settings(@CurrentUser() user: AuthenticatedUser) {
    return this.ai.settings(user);
  }

  @Put("settings")
  @RequirePermissions(Permission.OrganizationManage)
  updateSettings(@Body() dto: AiSettingsDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.ai.updateSettings(dto, user, request.ip);
  }

  @Get("conversations")
  conversations(@CurrentUser() user: AuthenticatedUser) {
    return this.ai.conversations(user);
  }

  @Get("conversations/:id")
  conversation(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.ai.conversation(id, user);
  }

  @Delete("conversations/:id")
  @HttpCode(204)
  async deleteConversation(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    await this.ai.deleteConversation(id, user, request.ip);
  }

  @Delete("conversations")
  deleteAll(@CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.ai.deleteAllConversations(user, request.ip);
  }

  /** Makes the change on a card, if it's still waiting and belongs to this person. */
  @Post("actions/:id/confirm")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async confirmAction(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    await this.ai.assertAvailable(user);
    return this.actions.confirmFromCard(id, user, request.ip);
  }

  @Post("actions/:id/cancel")
  @HttpCode(200)
  cancelAction(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.actions.cancelFromCard(id, user, request.ip);
  }

  /**
   * Streams the reply as server-sent events (one JSON object per "data:" line).
   * Access, validation and rate-limit failures are checked first and return
   * normal JSON errors.
   */
  /** AI scribe: dictation in, draft SOAP note out (clinicians writing their own draft notes). */
  @Post("scribe")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @RequirePermissions(Permission.AiUse, Permission.EncountersWrite)
  scribe(@Body() dto: ScribeDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.ai.scribe(dto, user, request.ip);
  }

  @Post("chat")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async chat(@Body() dto: ChatDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request, @Res() response: Response) {
    const prepared = await this.ai.prepare(dto, user);

    response.status(200);
    response.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    // no-transform keeps proxies (including the Next.js rewrite) from compressing and buffering the stream.
    response.setHeader("Cache-Control", "no-cache, no-transform");
    response.setHeader("Connection", "keep-alive");
    response.setHeader("X-Accel-Buffering", "no");
    response.flushHeaders();

    const abort = new AbortController();
    response.on("close", () => {
      if (!response.writableEnded) abort.abort();
    });
    const emit = (event: ChatEvent) => {
      if (!response.writableEnded && !response.destroyed) response.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    await this.ai.respond(prepared, user, emit, abort.signal, request.ip);
    if (!response.writableEnded) response.end();
  }
}

/** For the public /first-aid page that MedBot's answers link to. General information only. */
@Controller("first-aid")
export class FirstAidController {
  @Get()
  guide() {
    return { rules: FIRST_AID_RULES, topics: FIRST_AID };
  }
}

@Module({
  imports: [AuthModule, AppointmentModule, ProviderModule, BillingModule, PatientModule, EncounterModule, UserModule, OperationsModule, WorkModule, ClinicalModule, AccountsModule],
  controllers: [AiController, FirstAidController],
  providers: [AiService, AiToolsService, AssistantService, ActionsService, KnowledgeService, RecordsService, MedicalSourcesService, HealthSummaryService],
})
export class AiModule {}
