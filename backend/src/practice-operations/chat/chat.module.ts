// API › Practice operations › chat · module wiring · used by: all portals (team chat)
// What it does: Connects the chat module's parts and holds its HTTP routes under /api/v1/chats.
import { Body, Controller, Get, HttpCode, Module, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsOptional, IsString, Matches, MaxLength } from "class-validator";
import { Request } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthModule } from "../../access/auth/auth.module";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { ChatService } from "./chat.service";

class ContactsDto {
  @IsOptional() @IsString() @MaxLength(80) q?: string;
}

class SendChatDto {
  @IsString() @MaxLength(4000) @Matches(/\S/, { message: "Write a message first." }) body!: string;
}

class BeforeDto {
  @IsString() @MaxLength(40) before!: string;
}

/** Every check (hospital, people, roles, appointment, on or off) is in ChatService. */
@Controller("chats")
@UseGuards(AccessTokenGuard)
export class ChatController {
  constructor(private readonly chats: ChatService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.chats.list(user);
  }

  @Get("unread-count")
  unread(@CurrentUser() user: AuthenticatedUser) {
    return this.chats.unreadCount(user);
  }

  @Get("contacts")
  contacts(@Query() query: ContactsDto, @CurrentUser() user: AuthenticatedUser) {
    return this.chats.contacts(user, query.q);
  }

  @Post("with/:userId")
  @HttpCode(200)
  openConversation(@Param("userId") userId: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.chats.openConversation(userId, user, request.ip);
  }

  @Post("appointment/:appointmentId")
  @HttpCode(200)
  openAppointment(@Param("appointmentId") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.chats.openAppointment(id, user, request.ip);
  }

  @Get(":id")
  get(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.chats.get(id, user);
  }

  @Get(":id/older")
  older(@Param("id") id: string, @Query() query: BeforeDto, @CurrentUser() user: AuthenticatedUser) {
    return this.chats.older(id, query.before, user);
  }

  @Post(":id/messages")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  send(@Param("id") id: string, @Body() dto: SendChatDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.chats.send(id, dto.body, user, request.ip);
  }
}

@Module({
  imports: [AuthModule],
  controllers: [ChatController],
  providers: [ChatService],
  exports: [ChatService],
})
export class ChatModule {}
