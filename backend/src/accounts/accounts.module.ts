import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseEnumPipe, Patch, Post, Put, Query, Req, Res, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import { AccountType } from "@prisma/client";
import { IsOptional, IsString, MaxLength } from "class-validator";
import { Request, Response } from "express";
import { AppointmentModule } from "../appointments/appointment.module";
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
import { MailService } from "../mail/mail.service";
import { ChatModule } from "../chat/chat.module";
import { DirectoryService } from "./directory.service";
import {
  ChangePackageDto, ChatPermissionDto, CodeLoginDto, CodeResetDto, CreateAccountDto, CreateEnrollmentCodeDto, CreateIdDto, DepartmentDto,
  EditPersonDto, EnabledDto, ExtendPlanDto, JoinHospitalDto, MyDetailsDto, OrganizationDto, PanelQueryDto, PeopleQueryDto, QrPreviewDto, RequestCodeDto,
  SetAccessDto, SignUpDto, UpdateAccountDto, UpdatePlanDto,
} from "./dto/accounts.dto";
import { EnrollmentService } from "./enrollment.service";
import { PanelService } from "./panel.service";
import { SignInCodeService } from "./sign-in-code.service";
import { StarterKeysService } from "./starter-keys.service";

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
  constructor(private readonly panel: PanelService) {}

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
  reject(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.panel.reject(id, user, request.ip);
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
  controllers: [AccountSignInController, MyHospitalsController, PanelController, StarterKeysController],
  providers: [EnrollmentService, SignInCodeService, PanelService, DirectoryService, StarterKeysService],
  // Used by MedBot for access changes an administrator confirms.
  exports: [PanelService],
})
export class AccountsModule {}
