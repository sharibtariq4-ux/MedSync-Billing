// API › Access › me · HTTP routes (controller) · used by: all portals (own profile and settings)
// What it does: The signed-in user's own account.
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import { Request, Response } from "express";
import { memoryStorage } from "multer";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AllowWithoutTwoFactor } from "../auth/allow-without-two-factor.decorator";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { AVATAR_MAX_BYTES } from "./avatar.storage";
import { ChangePasswordDto } from "./dto/change-password.dto";
import { UpdatePreferencesDto } from "./dto/update-preferences.dto";
import { UpdateProfileDto } from "./dto/update-profile.dto";
import { MeService } from "./me.service";
import { NotInDemo } from "../../platform/common/demo-mode";

/**
 * In-memory upload with hard limits and no async fileFilter: the image is
 * validated by decoding it in AvatarStorage, after multer has finished.
 */
const avatarUpload = FileInterceptor("file", {
  storage: memoryStorage(),
  limits: { fileSize: AVATAR_MAX_BYTES, files: 1, fields: 0, parts: 1 },
});

/** The signed-in user's own account. Every route acts only on the caller. */
@Controller("me")
@UseGuards(AccessTokenGuard)
@AllowWithoutTwoFactor()
export class MeController {
  constructor(private readonly me: MeService) {}

  @Get("profile")
  profile(@CurrentUser() user: AuthenticatedUser) {
    return this.me.profile(user);
  }

  @NotInDemo()
  @Patch("profile")
  updateProfile(@Body() dto: UpdateProfileDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.me.updateProfile(dto, user, request.ip);
  }

  @NotInDemo()
  @Post("avatar")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(avatarUpload)
  setAvatar(
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.me.setAvatar(file, user, request.ip);
  }

  @NotInDemo()
  @Delete("avatar")
  removeAvatar(@CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.me.removeAvatar(user, request.ip);
  }

  @NotInDemo()
  @Post("password")
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  changePassword(@Body() dto: ChangePasswordDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.me.changePassword(dto, user, request.ip);
  }

  @Get("sessions")
  sessions(@CurrentUser() user: AuthenticatedUser) {
    return this.me.sessions(user);
  }

  @NotInDemo()
  @Post("sessions/revoke-others")
  @HttpCode(200)
  revokeOthers(@CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.me.revokeOtherSessions(user, request.ip);
  }

  @NotInDemo()
  @Delete("sessions/:id")
  revokeSession(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.me.revokeSession(id, user, request.ip);
  }

  @Get("preferences")
  preferences(@CurrentUser() user: AuthenticatedUser) {
    return this.me.preferences(user);
  }

  @Patch("preferences")
  updatePreferences(@Body() dto: UpdatePreferencesDto, @CurrentUser() user: AuthenticatedUser) {
    return this.me.updatePreferences(dto, user);
  }
}

@Controller("users")
@UseGuards(AccessTokenGuard)
export class UserAvatarController {
  constructor(private readonly me: MeService) {}

  @Get(":id/avatar")
  async avatar(
    @Param("id") id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    const image = await this.me.readAvatar(id, user);
    response.set({
      "Content-Type": "image/webp",
      // URLs are versioned (?v=), so a private browser cache is safe; never shared caches.
      "Cache-Control": "private, max-age=86400",
      "Content-Disposition": "inline",
    });
    return new StreamableFile(image);
  }
}
