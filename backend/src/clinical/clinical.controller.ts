import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { Type } from "class-transformer";
import { IsBoolean, IsOptional, IsString, MaxLength, ValidateNested } from "class-validator";
import { Request } from "express";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { Permission } from "../auth/permissions";
import { RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { FamilyService } from "./family.service";
import { PhrasesService } from "./phrases.service";

class PhraseDto {
  @IsOptional() @IsString() @MaxLength(31) shortcut?: string;
  @IsOptional() @IsString() @MaxLength(120) title?: string;
  @IsOptional() @IsString() @MaxLength(10_000) body?: string;
  @IsOptional() @IsBoolean() shared?: boolean;
}

class NewMemberDto {
  @IsOptional() @IsString() @MaxLength(80) firstName?: string;
  @IsOptional() @IsString() @MaxLength(80) lastName?: string;
  @IsOptional() @IsString() @MaxLength(10) dateOfBirth?: string;
  @IsOptional() @IsString() @MaxLength(20) sex?: string;
}

class FamilyLinkDto {
  @IsOptional() @IsString() @MaxLength(40) memberId?: string;
  @IsOptional() @ValidateNested() @Type(() => NewMemberDto) newMember?: NewMemberDto;
  @IsOptional() @IsString() @MaxLength(20) relationship?: string;
  @IsOptional() @IsBoolean() portalAccess?: boolean;
}

class FamilyLinkUpdateDto {
  @IsOptional() @IsString() @MaxLength(20) relationship?: string;
  @IsOptional() @IsBoolean() portalAccess?: boolean;
}

/** Stage 7h: saved note phrases and family profiles. */
@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class ClinicalController {
  constructor(
    private readonly phrases: PhrasesService,
    private readonly family: FamilyService,
  ) {}

  /* ---------- Saved phrases (clinicians) ---------- */

  @Get("note-phrases")
  @RequirePermissions(Permission.EncountersWrite)
  listPhrases(@CurrentUser() user: AuthenticatedUser) {
    return this.phrases.list(user);
  }

  @Post("note-phrases")
  @RequirePermissions(Permission.EncountersWrite)
  createPhrase(@Body() dto: PhraseDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.phrases.create(dto, user, request.ip);
  }

  @Patch("note-phrases/:id")
  @RequirePermissions(Permission.EncountersWrite)
  updatePhrase(@Param("id") id: string, @Body() dto: PhraseDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.phrases.update(id, dto, user, request.ip);
  }

  @Delete("note-phrases/:id")
  @RequirePermissions(Permission.EncountersWrite)
  removePhrase(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.phrases.remove(id, user, request.ip);
  }

  /* ---------- Family profiles (staff) ---------- */

  @Get("patients/:id/family")
  @RequirePermissions(Permission.PatientsRead)
  listFamily(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.family.list(id, user);
  }

  @Post("patients/:id/family")
  @RequirePermissions(Permission.PatientsWrite)
  addFamily(@Param("id") id: string, @Body() dto: FamilyLinkDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.family.add(id, dto, user, request.ip);
  }

  @Patch("family-links/:id")
  @RequirePermissions(Permission.PatientsWrite)
  updateFamily(@Param("id") id: string, @Body() dto: FamilyLinkUpdateDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.family.update(id, dto, user, request.ip);
  }

  @Delete("family-links/:id")
  @RequirePermissions(Permission.PatientsWrite)
  removeFamily(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.family.remove(id, user, request.ip);
  }

  /* ---------- Portal ---------- */

  @Get("portal/family")
  @RequirePermissions(Permission.SelfPortal)
  myFamily(@CurrentUser() user: AuthenticatedUser) {
    return this.family.mine(user);
  }
}
