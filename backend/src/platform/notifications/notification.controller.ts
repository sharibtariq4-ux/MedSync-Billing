// API › Platform › notifications · HTTP routes (controller) · used by: all portals
// What it does: Every signed-in user can read and dismiss only their own notifications.
import { Controller, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { ListNotificationsDto } from "./dto/list-notifications.dto";
import { NotificationService } from "./notification.service";

/** Every signed-in user can read and dismiss only their own notifications. */
@Controller("notifications")
@UseGuards(AccessTokenGuard)
export class NotificationController {
  constructor(private readonly notifications: NotificationService) {}

  @Get()
  list(@Query() query: ListNotificationsDto, @CurrentUser() user: AuthenticatedUser) {
    return this.notifications.list(user, query);
  }

  @Get("unread-count")
  unreadCount(@CurrentUser() user: AuthenticatedUser) {
    return this.notifications.unreadCount(user);
  }

  @Patch(":id/read")
  markRead(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.notifications.markRead(id, user);
  }

  @Post("read-all")
  @HttpCode(200)
  markAllRead(@CurrentUser() user: AuthenticatedUser) {
    return this.notifications.markAllRead(user);
  }
}
