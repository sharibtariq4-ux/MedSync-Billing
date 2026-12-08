// API › Clinical care › clinical · HTTP routes (controller) · used by: Doctor and Patient (health record)
// What it does: Saved phrases, family profiles, vitals and patient letters.
import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Req, UseGuards } from "@nestjs/common";
import { Type } from "class-transformer";
import { IsBoolean, IsNumber, IsOptional, IsString, MaxLength, ValidateNested } from "class-validator";
import { Request } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { FamilyService } from "./family.service";
import { LettersService } from "./letters.service";
import { VitalsService } from "./vitals.service";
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

class VitalsDto {
  @IsOptional() @IsNumber() systolic?: number | null;
  @IsOptional() @IsNumber() diastolic?: number | null;
  @IsOptional() @IsNumber() pulse?: number | null;
  @IsOptional() @IsNumber() respiratoryRate?: number | null;
  @IsOptional() @IsNumber() temperatureF?: number | null;
  @IsOptional() @IsNumber() spo2?: number | null;
  @IsOptional() @IsNumber() weightLb?: number | null;
  @IsOptional() @IsNumber() heightIn?: number | null;
  @IsOptional() @IsNumber() painScore?: number | null;
  @IsOptional() @IsString() @MaxLength(500) note?: string | null;
}

class LetterTemplateDto {
  @IsOptional() @IsString() @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MaxLength(120) title?: string;
  @IsOptional() @IsString() @MaxLength(20_000) body?: string;
}

class LetterDto {
  @IsOptional() @IsString() @MaxLength(120) title?: string;
  @IsOptional() @IsString() @MaxLength(20_000) body?: string;
  @IsOptional() @IsBoolean() sharedWithPatient?: boolean;
}

class LetterDraftDto {
  @IsString() @MaxLength(60) templateId!: string;
}

class ShareDto {
  @IsBoolean() sharedWithPatient!: boolean;
}

/** Stage 7h/7l: saved phrases, family profiles, vitals and patient letters. */
@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class ClinicalController {
  constructor(
    private readonly phrases: PhrasesService,
    private readonly family: FamilyService,
    private readonly vitals: VitalsService,
    private readonly letters: LettersService,
  ) {}

  /* ---------- Vital signs (clinicians) ---------- */

  @Get("encounters/:id/vitals")
  @RequirePermissions(Permission.ClinicalRead)
  encounterVitals(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.vitals.forEncounter(id, user);
  }

  @Put("encounters/:id/vitals")
  @RequirePermissions(Permission.EncountersWrite, Permission.ClinicalWrite)
  saveVitals(@Param("id") id: string, @Body() dto: VitalsDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.vitals.save(id, dto, user, request.ip);
  }

  @Get("patients/:id/vitals")
  @RequirePermissions(Permission.ClinicalRead)
  patientVitals(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.vitals.forPatient(id, user);
  }

  /* ---------- Letters (clinicians) ---------- */

  @Get("letter-templates")
  @RequirePermissions(Permission.ClinicalWrite)
  letterTemplates(@CurrentUser() user: AuthenticatedUser) {
    return this.letters.templates(user);
  }

  @Post("letter-templates")
  @RequirePermissions(Permission.ClinicalWrite)
  createLetterTemplate(@Body() dto: LetterTemplateDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.letters.createTemplate(dto, user, request.ip);
  }

  @Patch("letter-templates/:id")
  @RequirePermissions(Permission.ClinicalWrite)
  updateLetterTemplate(@Param("id") id: string, @Body() dto: LetterTemplateDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.letters.updateTemplate(id, dto, user, request.ip);
  }

  @Delete("letter-templates/:id")
  @RequirePermissions(Permission.ClinicalWrite)
  removeLetterTemplate(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.letters.removeTemplate(id, user, request.ip);
  }

  @Post("patients/:id/letters/draft")
  @RequirePermissions(Permission.ClinicalWrite)
  draftLetter(@Param("id") id: string, @Body() dto: LetterDraftDto, @CurrentUser() user: AuthenticatedUser) {
    return this.letters.draft(dto.templateId, id, user);
  }

  @Get("patients/:id/letters")
  @RequirePermissions(Permission.ClinicalRead)
  listLetters(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.letters.list(id, user);
  }

  @Post("patients/:id/letters")
  @RequirePermissions(Permission.ClinicalWrite)
  createLetter(@Param("id") id: string, @Body() dto: LetterDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.letters.create(id, dto, user, request.ip);
  }

  @Patch("letters/:id")
  @RequirePermissions(Permission.ClinicalWrite)
  shareLetter(@Param("id") id: string, @Body() dto: ShareDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.letters.setShared(id, dto.sharedWithPatient, user, request.ip);
  }

  @Delete("letters/:id")
  @RequirePermissions(Permission.ClinicalWrite)
  removeLetter(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.letters.remove(id, user, request.ip);
  }

  @Get("letters/:id")
  @RequirePermissions(Permission.ClinicalRead)
  printLetter(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.letters.printable(id, user);
  }

  @Get("portal/letters")
  @RequirePermissions(Permission.SelfPortal)
  myLetters(@CurrentUser() user: AuthenticatedUser) {
    return this.letters.mine(user);
  }

  @Get("portal/letters/:id")
  @RequirePermissions(Permission.SelfPortal)
  myLetter(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.letters.printable(id, user);
  }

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
