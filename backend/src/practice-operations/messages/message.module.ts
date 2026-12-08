// API › Practice operations › messages · module wiring · used by: Patient and staff (secure messages)
// What it does: Connects the messages module's parts and holds its HTTP routes under /api/v1/messages.
import { Body, Controller, Get, Module, Param, Patch, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import { Request, Response } from "express";
import { DOCUMENT_MAX_BYTES } from "../../clinical-care/patient-records/documents.service";
import { PatientRecordsModule } from "../../clinical-care/patient-records/patient-records.module";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { ChatModule } from "../chat/chat.module";
import { AuthModule } from "../../access/auth/auth.module";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { CreateThreadDto, ListThreadsDto, ReplyDto, UpdateThreadDto } from "./dto/message.dto";
import { MessageService } from "./message.service";

/** Patients and the staff roles that handle each message category; scoping is in the service. */
@Controller("messages")
@UseGuards(AccessTokenGuard)
export class MessageController {
  constructor(private readonly messages: MessageService) {}

  @Get()
  list(@Query() query: ListThreadsDto, @CurrentUser() user: AuthenticatedUser) {
    return this.messages.list(query, user);
  }

  @Get("unread-count")
  unread(@CurrentUser() user: AuthenticatedUser) {
    return this.messages.unreadCount(user);
  }

  @Get(":id")
  get(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.messages.get(id, user, request.ip);
  }

  @Post()
  create(@Body() dto: CreateThreadDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.messages.create(dto, user, request.ip);
  }

  @Post(":id/replies")
  reply(@Param("id") id: string, @Body() dto: ReplyDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.messages.reply(id, dto, user, request.ip);
  }

  @Post(":id/attachments")
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: DOCUMENT_MAX_BYTES, files: 1, fields: 2 } }))
  attach(
    @Param("id") id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body("body") body: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.messages.sendAttachment(id, file, typeof body === "string" ? body : undefined, user, request.ip);
  }

  @Get(":id/attachments/:documentId")
  async download(
    @Param("id") id: string,
    @Param("documentId") documentId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const file = await this.messages.attachment(id, documentId, user, request.ip);
    response.setHeader("Content-Type", file.mimeType);
    response.setHeader("Content-Disposition", `attachment; filename="${file.fileName.replace(/[^\w.\- ]/g, "_")}"`);
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.send(file.buffer);
  }

  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateThreadDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.messages.update(id, dto, user, request.ip);
  }
}

@Module({
  imports: [AuthModule, ChatModule, PatientRecordsModule],
  controllers: [MessageController],
  providers: [MessageService],
})
export class MessageModule {}
