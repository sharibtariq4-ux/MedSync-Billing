// API › Access › accounts · module wiring · used by: Admin panel, sign-up and all portals
// What it does: Connects the accounts module's parts and holds its HTTP routes under /api/v1/auth, /api/v1, /api/v1/panel, /api/v1/patient-access, /api/v1/starter-keys.
import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseEnumPipe, Patch, Post, Put, Query, Req, Res, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import { AccountType } from "@prisma/client";
import { IsOptional, IsString, MaxLength } from "class-validator";
import { Request, Response } from "express";
import { AppointmentModule } from "../../front-desk/appointments/appointment.module";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { sendSession } from "../auth/auth-cookies";
import { AuthModule } from "../auth/auth.module";
import { AuthService, IssuedSession } from "../auth/auth.service";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { VerifyEmailDto } from "../auth/dto/email-verification.dto";
import { Permission } from "../auth/permissions";
import { RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { MailService } from "../../platform/mail/mail.service";
import { ChatModule } from "../../practice-operations/chat/chat.module";
import { DirectoryService } from "./directory.service";
import {
  ApprovalsQueryDto, ChangePackageDto, ChangesDto, ChatPermissionDto, CodeLoginDto, CodeResetDto, CreateAccountDto, CreateEnrollmentCodeDto, CreateIdDto, DepartmentDto,
  EditPersonDto, EnabledDto, ExtendPlanDto, IdsQueryDto, JoinHospitalDto, MyDetailsDto, NewPatientIdDto, OrganizationDto, PanelQueryDto, PeopleQueryDto, QrPreviewDto,
  RejectDto, RequestCodeDto, ResetLinkDto, ResubmitDto, ResubmitTokenDto, SetAccessDto, SignUpDto, UpdateAccountDto, UpdatePlanDto,
} from "./dto/accounts.dto";
import { AccessHelpService } from "./access-help.service";
import { EnrollmentService } from "./enrollment.service";
import { PanelService } from "./panel.service";
import { HospitalToolsController, HospitalToolsService } from "./hospital-tools";
import { ProvisioningService } from "./provisioning.service";
import { SuperAdminController, SuperAdminService } from "./super-admin";
import { SignInCodeService } from "./sign-in-code.service";
import { StarterKeysService } from "./starter-keys.service";
import { NotInDemo } from "../../platform/common/demo-mode";

class CreateStarterKeyDto {
  @IsOptional() @IsString() @MaxLength(60) label?: string;
  /** Optional: the administrator's own key. Left empty, MedSync makes a strong one. */
  @IsOptional() @IsString() @MaxLength(64) key?: string;
}

/** Sign-up, codes and passwords: 10 tries per minute for each network address. */
const CREDENTIAL_LIMIT = { default: { limit: 10, ttl: 60_000 } };
const SEND_CODE_LIMIT = { default: { limit: 5, ttl: 10 * 60_000 } };

const clientOf = (request: Request) => ({ ipAddress: request.ip, userAgent: request.headers["user-agent"] });

/** Public: signing up with an ID, checking a QR code, and one-time codes. */
@Controller("auth")
export class AccountSignInController {
  constructor(
    private readonly enrollment: EnrollmentService,
    private readonly codes: SignInCodeService,
    private readonly auth: AuthService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
  ) {}

  /** Whether this server can send email codes. */
  @Get("registration-options")
  options() {
    return { emailDeliveryConfigured: this.mail.isConfigured() };
  }

  @Post("sign-up")
  @Throttle(CREDENTIAL_LIMIT)
  signUp(@Body() dto: SignUpDto, @Req() request: Request) {
    return this.enrollment.signUp(dto, clientOf(request));
  }

  @Post("qr-preview")
  @HttpCode(200)
  @Throttle(CREDENTIAL_LIMIT)
  previewQr(@Body() dto: QrPreviewDto) {
    return this.enrollment.previewQr(dto.qrCode);
  }

  /** After "Ask for changes": the pass from the login answer opens the person's own details. */
  @Post("sign-up/resubmit/details")
  @HttpCode(200)
  @Throttle(CREDENTIAL_LIMIT)
  async resubmitDetails(@Body() dto: ResubmitTokenDto) {
    return this.enrollment.resubmitDetails(await this.auth.resubmitUserId(dto.token));
  }

  @Post("sign-up/resubmit")
  @HttpCode(200)
  @Throttle(CREDENTIAL_LIMIT)
  async resubmit(@Body() dto: ResubmitDto, @Req() request: Request) {
    return this.enrollment.resubmit(await this.auth.resubmitUserId(dto.token), dto, request.ip);
  }

  @Post("verify-email")
  @HttpCode(200)
  @Throttle(CREDENTIAL_LIMIT)
  async verifyEmail(@Body() dto: VerifyEmailDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const client = clientOf(request);
    return this.respond(response, await this.enrollment.afterEmailVerified(await this.auth.verifyEmail(dto, client), client));
  }

  @Post("code/request")
  @HttpCode(200)
  @Throttle(SEND_CODE_LIMIT)
  requestCode(@Body() dto: RequestCodeDto) {
    return this.codes.request(dto);
  }

  @Post("code/login")
  @HttpCode(200)
  @Throttle(CREDENTIAL_LIMIT)
  async codeLogin(@Body() dto: CodeLoginDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.respond(response, await this.codes.login(dto, clientOf(request)));
  }

  @Post("code/reset")
  @HttpCode(200)
  @Throttle(CREDENTIAL_LIMIT)
  codeReset(@Body() dto: CodeResetDto, @Req() request: Request) {
    return this.codes.reset(dto, clientOf(request));
  }

  /** Signs the browser in, or passes on the next step (two-step sign-in or approval). */
  private respond<T extends object>(response: Response, result: IssuedSession | T) {
    if (!("accessToken" in result)) return result;
    return sendSession(response, result as IssuedSession, this.config.get<string>("NODE_ENV") === "production");
  }
}

/** Anyone signed in: their hospitals, the current hospital's doctors, and their own details. */
@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class MyHospitalsController {
  constructor(
    private readonly enrollment: EnrollmentService,
    private readonly directory: DirectoryService,
  ) {}

  @Get("hospitals")
  hospitals(@CurrentUser() user: AuthenticatedUser) {
    return this.enrollment.myHospitals(user);
  }

  @NotInDemo()
  @Post("hospitals/join")
  @HttpCode(200)
  @Throttle(CREDENTIAL_LIMIT)
  join(@Body() dto: JoinHospitalDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.enrollment.join(dto, user, request.ip);
  }

  @Get("doctors")
  doctors(@CurrentUser() user: AuthenticatedUser) {
    return this.directory.doctors(user);
  }

  @Get("me/details")
  details(@CurrentUser() user: AuthenticatedUser) {
    return this.directory.myDetails(user);
  }

  @NotInDemo()
  @Patch("me/details")
  updateDetails(@Body() dto: MyDetailsDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.directory.updateMyDetails(dto, user, request.ip);
  }

  /** Receptionists and administrators: a patient's private QR code, with a visit if they choose one. */
  @Post("enrollment-codes")
  @RequirePermissions(Permission.PatientsInvite)
  createQr(@Body() dto: CreateEnrollmentCodeDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.enrollment.createQr(dto, user, request.ip);
  }
}

/** The Admin Panel. PanelService checks which hospitals the administrator may work in. */
@Controller("panel")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.UsersManage)
export class PanelController {
  constructor(
    private readonly panel: PanelService,
    private readonly help: AccessHelpService,
  ) {}

  /** The Admin home: counts and recent sign-ups. */
  /** The account's package and how much of it is used, e.g. Doctors: 2/5. */
  @Get("usage")
  usage(@Query() query: PanelQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.panel.usageOf(user, query.organizationId);
  }

  @Get("summary")
  summary(@Query() query: PanelQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.help.summary(user, query.organizationId);
  }

  @Get("approvals")
  approvals(@Query() query: ApprovalsQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.help.approvals(query, user, "EVERYONE");
  }

  @Get("people/:id/details")
  details(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.help.details(id, user, "EVERYONE");
  }

  /** Shows the full CNIC once and writes it to the audit log. */
  @Post("people/:id/reveal-cnic")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  revealCnic(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.revealCnic(id, user, request.ip);
  }

  @Post("people/:id/request-changes")
  @HttpCode(200)
  requestChanges(@Param("id") id: string, @Body() dto: ChangesDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.requestChanges(id, dto.note, user, "EVERYONE", request.ip);
  }

  @Post("people/:id/reset-link")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  resetLink(@Param("id") id: string, @Body() dto: ResetLinkDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.resetLink(id, dto.via, user, "EVERYONE", request.ip);
  }

  @Post("people/:id/unlock")
  @HttpCode(200)
  unlock(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.unlock(id, user, "EVERYONE", request.ip);
  }

  /** The verification email didn't arrive: a new code, at most one a minute. */
  @Post("people/:id/verification-code")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verificationCode(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.resendVerificationCode(id, user, "EVERYONE", request.ip);
  }

  /** Staff confirm the email is the person's own, when the code never arrives. */
  @Post("people/:id/confirm-email")
  @HttpCode(200)
  confirmEmail(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.confirmEmail(id, user, "EVERYONE", request.ip);
  }

  @Post("people/:id/logout")
  @HttpCode(200)
  forceLogout(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.forceLogout(id, user, request.ip);
  }

  /** Soft delete: records and history stay. */
  @Delete("people/:id")
  remove(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.remove(id, user, request.ip);
  }

  @Get("ids")
  ids(@Query() query: IdsQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.help.ids(query, user);
  }

  @Get("hospitals")
  hospitals(@CurrentUser() user: AuthenticatedUser) {
    return this.panel.hospitals(user);
  }

  @Get("people")
  people(@Query() query: PeopleQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.panel.people(query, user);
  }

  @Patch("people/:id")
  edit(@Param("id") id: string, @Body() dto: EditPersonDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.editPerson(id, dto, user, request.ip);
  }

  @Post("people/:id/approve")
  @HttpCode(200)
  approve(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.approve(id, user, request.ip);
  }

  @Post("people/:id/reject")
  @HttpCode(200)
  reject(@Param("id") id: string, @Body() dto: RejectDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.reject(id, dto.reason, user, request.ip);
  }

  @Put("people/:id/access")
  access(@Param("id") id: string, @Body() dto: SetAccessDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.setAccess(id, dto, user, request.ip);
  }

  @Put("people/:id/chat")
  personChat(@Param("id") id: string, @Body() dto: EnabledDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.setPersonChat(id, dto.enabled, user, request.ip);
  }

  @Post("people/:id/plan")
  @HttpCode(200)
  extendPlan(@Param("id") id: string, @Body() dto: ExtendPlanDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.extendPatientPlan(id, dto.months, user, request.ip);
  }

  @Post("people/:id/hospitals")
  @HttpCode(200)
  addHospital(@Param("id") id: string, @Body() dto: OrganizationDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.addDoctorHospital(id, dto.organizationId, user, request.ip);
  }

  @Delete("people/:id/hospitals/:organizationId")
  removeHospital(@Param("id") id: string, @Param("organizationId") organizationId: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.removeDoctorHospital(id, organizationId, user, request.ip);
  }

  @Post("ids")
  createId(@Body() dto: CreateIdDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.createId(dto, user, request.ip);
  }

  @Delete("ids/:code")
  deleteId(@Param("code") code: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.deleteId(code, user, request.ip);
  }

  @Get("appointments")
  appointments(@Query() query: PanelQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.panel.appointments(query, user);
  }

  @Get("chat-permissions/:organizationId")
  permissions(@Param("organizationId") organizationId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.panel.chatPermissions(organizationId, user);
  }

  @Get("chat-permissions/:organizationId/people")
  findPeople(@Param("organizationId") organizationId: string, @Query() query: PanelQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.panel.findPeople(organizationId, query.q, user);
  }

  @Put("chat-permissions")
  setPermission(@Body() dto: ChatPermissionDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.setChatPermission(dto, user, request.ip);
  }

  @Get("chats")
  chats(@Query() query: PanelQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.panel.chatRooms(query, user);
  }

  @Put("chats/:id")
  setRoom(@Param("id") id: string, @Body() dto: EnabledDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.setRoom(id, dto.enabled, user, request.ip);
  }

  @Get("plans")
  plans() {
    return this.panel.plans();
  }

  @Put("plans/:type")
  updatePlan(@Param("type", new ParseEnumPipe(AccountType)) type: AccountType, @Body() dto: UpdatePlanDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.updatePlan(type, dto, user, request.ip);
  }

  @Get("accounts")
  accounts(@Query() query: PanelQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.panel.accounts(query, user);
  }

  /** Super Admin only (checked in the service). Records are kept. */
  @Delete("accounts/:id")
  deleteAccount(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.deleteAccount(id, user, request.ip);
  }

  @Post("accounts")
  createAccount(@Body() dto: CreateAccountDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.createAccount(dto, user, request.ip);
  }

  @Patch("accounts/:id")
  updateAccount(@Param("id") id: string, @Body() dto: UpdateAccountDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.updateAccount(id, dto, user, request.ip);
  }

  @Put("accounts/:id/package")
  changePackage(@Param("id") id: string, @Body() dto: ChangePackageDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.changePackage(id, dto, user, request.ip);
  }

  @Post("accounts/:id/renew")
  @HttpCode(200)
  renew(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.renew(id, user, request.ip);
  }

  @Post("accounts/:id/connections")
  @HttpCode(200)
  connect(@Param("id") id: string, @Body() dto: OrganizationDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.connect(id, dto.organizationId, user, request.ip);
  }

  @Delete("accounts/:id/connections/:organizationId")
  disconnect(@Param("id") id: string, @Param("organizationId") organizationId: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.disconnect(id, organizationId, user, request.ip);
  }

  @Post("departments")
  addDepartment(@Body() dto: DepartmentDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.addDepartment(dto, user, request.ip);
  }

  @Delete("departments/:id")
  deleteDepartment(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.deleteDepartment(id, user, request.ip);
  }
}

/**
 * Patients only, in the signed-in person's own hospital: the patient approval queue and sign-in
 * help. For receptionists and administrators. The CNIC is masked and can't be revealed here.
 */
@Controller("patient-access")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.PatientsInvite)
export class PatientAccessController {
  constructor(private readonly help: AccessHelpService) {}

  @Get("requests")
  requests(@CurrentUser() user: AuthenticatedUser) {
    return this.help.approvals({}, user, "PATIENTS");
  }

  @Get("charts/:id/account")
  chartAccount(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.help.accountOfChart(id, user);
  }

  @Get("people/:id")
  details(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.help.details(id, user, "PATIENTS");
  }

  @Post("people/:id/approve")
  @HttpCode(200)
  approve(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.approve(id, user, "PATIENTS", request.ip);
  }

  @Post("people/:id/reject")
  @HttpCode(200)
  reject(@Param("id") id: string, @Body() dto: RejectDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.reject(id, dto.reason, user, "PATIENTS", request.ip);
  }

  @Post("people/:id/request-changes")
  @HttpCode(200)
  requestChanges(@Param("id") id: string, @Body() dto: ChangesDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.requestChanges(id, dto.note, user, "PATIENTS", request.ip);
  }

  @Post("people/:id/reset-link")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  resetLink(@Param("id") id: string, @Body() dto: ResetLinkDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.resetLink(id, dto.via, user, "PATIENTS", request.ip);
  }

  @Post("people/:id/unlock")
  @HttpCode(200)
  unlock(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.unlock(id, user, "PATIENTS", request.ip);
  }

  /** The verification email didn't arrive: a new code, at most one a minute. */
  @Post("people/:id/verification-code")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verificationCode(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.resendVerificationCode(id, user, "PATIENTS", request.ip);
  }

  /** Staff confirm the email is the person's own, when the code never arrives. */
  @Post("people/:id/confirm-email")
  @HttpCode(200)
  confirmEmail(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.confirmEmail(id, user, "PATIENTS", request.ip);
  }

  /** A Patient ID (names and phone optional), ready for a QR code. */
  @Post("ids")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  newPatientId(@Body() dto: NewPatientIdDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.help.newPatientId(dto, user, request.ip);
  }
}

/** The hospital's shared first sign-in keys. Administrators only. */
@Controller("starter-keys")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.UsersManage)
export class StarterKeysController {
  constructor(private readonly keys: StarterKeysService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.keys.list(user);
  }

  @Post()
  @Throttle(CREDENTIAL_LIMIT)
  create(@Body() dto: CreateStarterKeyDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.keys.create(dto, user, request.ip);
  }

  @Delete(":id")
  revoke(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.keys.revoke(id, user, request.ip);
  }
}

@Module({
  imports: [AuthModule, AppointmentModule, ChatModule],
  controllers: [AccountSignInController, MyHospitalsController, PanelController, PatientAccessController, StarterKeysController, HospitalToolsController, SuperAdminController],
  providers: [EnrollmentService, SignInCodeService, PanelService, DirectoryService, StarterKeysService, AccessHelpService, HospitalToolsService, ProvisioningService, SuperAdminService],
  // PanelService: used by MedBot for access changes an administrator confirms. ProvisioningService: the checkout.
  exports: [PanelService, ProvisioningService],
})
export class AccountsModule {}
