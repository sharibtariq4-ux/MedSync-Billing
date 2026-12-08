// API › Clinical care › patient-records · HTTP routes (controller) · used by: Receptionist, Doctor and Patient
// What it does: Staff: patient documents, forms and the waitlist.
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
import { memoryStorage } from "multer";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { DOCUMENT_MAX_BYTES, DocumentsService } from "./documents.service";
import { CompleteFormDto, DocumentMetaDto, FormTemplateDto, SendFormDto, UpdateDocumentDto, UpdateFormTemplateDto, UpdateWaitlistDto, WaitlistDto } from "./dto";
import { FormsService } from "./forms.service";
import { WaitlistService } from "./waitlist.service";

function requireAny(user: AuthenticatedUser, permissions: Permission[], message: string) {
  if (!permissions.some((permission) => user.permissions.includes(permission))) throw new ForbiddenException(message);
}

const documentUpload = FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: DOCUMENT_MAX_BYTES, files: 1, fields: 4 } });

function sendFile(response: Response, file: { buffer: Buffer; fileName: string; mimeType: string }) {
  response.set({
    "Content-Type": file.mimeType,
    "Content-Disposition": `inline; filename="${file.fileName.replace(/"/g, "")}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  return new StreamableFile(file.buffer);
}

/** Staff: patient documents, forms and the waitlist. */
@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class PatientRecordsController {
  constructor(
    private readonly documents: DocumentsService,
    private readonly forms: FormsService,
    private readonly waitlist: WaitlistService,
  ) {}

  /* ---------- Documents ---------- */

  @Get("patients/:id/documents")
  @RequirePermissions(Permission.PatientsRead)
  listDocuments(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.documents.list(id, user);
  }

  @Post("patients/:id/documents")
  @RequirePermissions(Permission.PatientsRead)
  @UseInterceptors(documentUpload)
  uploadDocument(
    @Param("id") id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() meta: DocumentMetaDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    requireAny(user, [Permission.PatientsWrite, Permission.ClinicalWrite], "You do not have permission to add documents.");
    return this.documents.upload(id, file, meta, user, request.ip);
  }

  @Get("documents/:id")
  @RequirePermissions(Permission.PatientsRead)
  async readDocument(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return sendFile(response, await this.documents.read(id, user, request.ip));
  }

  @Patch("documents/:id")
  @RequirePermissions(Permission.PatientsRead)
  updateDocument(@Param("id") id: string, @Body() dto: UpdateDocumentDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    requireAny(user, [Permission.PatientsWrite, Permission.ClinicalWrite], "You do not have permission to change documents.");
    return this.documents.update(id, dto, user, request.ip);
  }

  @Delete("documents/:id")
  @RequirePermissions(Permission.PatientsRead)
  removeDocument(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    requireAny(user, [Permission.PatientsWrite, Permission.ClinicalWrite], "You do not have permission to delete documents.");
    return this.documents.remove(id, user, request.ip);
  }

  /* ---------- Forms ---------- */

  private writeForms(user: AuthenticatedUser) {
    requireAny(user, [Permission.PatientsWrite, Permission.ClinicalWrite, Permission.OrganizationManage], "You do not have permission to manage forms.");
  }

  @Get("forms/meta")
  @RequirePermissions(Permission.PatientsRead)
  formsMeta() {
    return this.forms.meta();
  }

  @Get("forms/templates")
  @RequirePermissions(Permission.PatientsRead)
  templates(@CurrentUser() user: AuthenticatedUser) {
    return this.forms.listTemplates(user);
  }

  @Post("forms/templates")
  @RequirePermissions(Permission.PatientsRead)
  createTemplate(@Body() dto: FormTemplateDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.writeForms(user);
    return this.forms.createTemplate(dto, user, request.ip);
  }

  @Patch("forms/templates/:id")
  @RequirePermissions(Permission.PatientsRead)
  updateTemplate(@Param("id") id: string, @Body() dto: UpdateFormTemplateDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.writeForms(user);
    return this.forms.updateTemplate(id, dto, user, request.ip);
  }

  @Post("forms/send")
  @RequirePermissions(Permission.PatientsRead)
  send(@Body() dto: SendFormDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.writeForms(user);
    return this.forms.send(dto, user, request.ip);
  }

  @Get("forms/outstanding")
  @RequirePermissions(Permission.PatientsRead)
  outstanding(@CurrentUser() user: AuthenticatedUser) {
    return this.forms.outstanding(user);
  }

  @Get("patients/:id/forms")
  @RequirePermissions(Permission.PatientsRead)
  patientForms(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.forms.forPatient(id, user);
  }

  @Get("patients/:id/form-scores")
  @RequirePermissions(Permission.PatientsRead)
  formScores(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.forms.scores(id, user);
  }

  @Get("forms/submissions/:id")
  @RequirePermissions(Permission.PatientsRead)
  submission(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.forms.getSubmission(id, user);
  }

  @Post("forms/submissions/:id/complete")
  @HttpCode(200)
  @RequirePermissions(Permission.PatientsRead)
  completeByStaff(@Param("id") id: string, @Body() dto: CompleteFormDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.writeForms(user);
    return this.forms.completeByStaff(id, dto, user, request.ip);
  }

  @Post("forms/submissions/:id/cancel")
  @HttpCode(200)
  @RequirePermissions(Permission.PatientsRead)
  cancelForm(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.writeForms(user);
    return this.forms.cancel(id, user, request.ip);
  }

  /* ---------- Waitlist ---------- */

  @Get("waitlist")
  @RequirePermissions(Permission.AppointmentsRead)
  listWaitlist(@Query("status") status: string | undefined, @CurrentUser() user: AuthenticatedUser) {
    return this.waitlist.list(user, status);
  }

  @Post("waitlist")
  @RequirePermissions(Permission.AppointmentsWrite)
  addWaitlist(@Body() dto: WaitlistDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.waitlist.create(dto, user, request.ip);
  }

  @Patch("waitlist/:id")
  @RequirePermissions(Permission.AppointmentsWrite)
  updateWaitlist(@Param("id") id: string, @Body() dto: UpdateWaitlistDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.waitlist.update(id, dto, user, request.ip);
  }
}

/** Patient portal: own documents, forms and waitlist. */
@Controller("portal")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.SelfPortal)
export class PortalRecordsController {
  constructor(
    private readonly documents: DocumentsService,
    private readonly forms: FormsService,
    private readonly waitlist: WaitlistService,
  ) {}

  @Get("documents")
  myDocuments(@CurrentUser() user: AuthenticatedUser) {
    return this.documents.myDocuments(user);
  }

  @Post("documents")
  @UseInterceptors(documentUpload)
  myUpload(@UploadedFile() file: Express.Multer.File | undefined, @Body() meta: DocumentMetaDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.documents.myUpload(file, meta, user, request.ip);
  }

  @Get("documents/:id")
  async myDocument(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) response: Response) {
    return sendFile(response, await this.documents.myRead(id, user));
  }

  @Get("forms")
  myForms(@CurrentUser() user: AuthenticatedUser) {
    return this.forms.myForms(user);
  }

  @Get("forms/:id")
  myForm(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.forms.myForm(id, user);
  }

  @Post("forms/:id")
  @HttpCode(200)
  submitForm(@Param("id") id: string, @Body() dto: CompleteFormDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.forms.mySubmit(id, dto, user, request.ip);
  }

  @Get("waitlist")
  myWaitlist(@CurrentUser() user: AuthenticatedUser) {
    return this.waitlist.mine(user);
  }

  @Delete("waitlist/:id")
  leaveWaitlist(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.waitlist.leave(id, user, request.ip);
  }
}
