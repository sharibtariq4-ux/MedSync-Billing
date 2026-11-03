import { Body, Controller, Get, Module, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { Request } from "express";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AuthModule } from "../auth/auth.module";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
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

  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateThreadDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.messages.update(id, dto, user, request.ip);
  }
}

@Module({
  imports: [AuthModule],
  controllers: [MessageController],
  providers: [MessageService],
})
export class MessageModule {}
