// API › AI assistant › ai · business logic (service) · used by: all portals (MedBot)
// What it does: Changes MedBot prepares (such as booking), which run only after the user confirms them.
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { AiAction, AiMessageRole, AppointmentStatus, Prisma, UserRole } from "@prisma/client";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { PanelService } from "../../../access/accounts/panel.service";
import { SetAccessDto } from "../../../access/accounts/dto/accounts.dto";
import { AppointmentService } from "../../../front-desk/appointments/appointment.service";
import { ChangeStatusDto, CreateAppointmentDto, UpdateAppointmentDto } from "../../../front-desk/appointments/dto/appointment.dto";
import { AuthenticatedUser } from "../../../access/auth/auth.types";
import { Permission } from "../../../access/auth/permissions";
import { ClaimService } from "../../../revenue-cycle/billing/claim.service";
import { recordAudit } from "../../../platform/common/audit";
import { packageLimitMessage } from "../../../platform/common/package-limit.filter";
import { CreateFollowUpDto } from "../../../clinical-care/encounters/dto/encounter.dto";
import { FollowUpService } from "../../../clinical-care/encounters/follow-up.service";
import { CreatePatientDto } from "../../../clinical-care/patients/dto/create-patient.dto";
import { PatientService } from "../../../clinical-care/patients/patient.service";
import { PrismaService } from "../../../platform/prisma/prisma.service";

export const ACTION_KINDS = ["BOOK", "RESCHEDULE", "CANCEL_VISIT", "CONFIRM_VISIT", "REGISTER_PATIENT", "FOLLOW_UP", "CHECK_CLAIM", "SET_ACCESS"] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];
export type ActionSummary = { title: string; confirm: string; rows: Array<{ label: string; value: string }>; note?: string };

const EXPIRES_MS = 10 * 60_000;
const P = Permission;

/**
 * Changes the assistant prepared. Nothing happens until the person who asked confirms, once,
 * within 10 minutes. Access is checked again then, and the usual service makes the change, so
 * its own rules (open times, conflicts, notice periods, package limits) still apply.
 */
@Injectable()
export class ActionsService {
  private readonly logger = new Logger(ActionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly appointments: AppointmentService,
    private readonly patients: PatientService,
    private readonly followUps: FollowUpService,
    private readonly claims: ClaimService,
    private readonly panel: PanelService,
  ) {}

  /** The same access the matching page needs. */
  allowed(kind: ActionKind, user: AuthenticatedUser): boolean {
    const has = (permission: Permission) => user.permissions.includes(permission);
    switch (kind) {
      case "BOOK":
      case "RESCHEDULE":
      case "CANCEL_VISIT":
        return user.role === UserRole.PATIENT ? has(P.SelfPortal) : has(P.AppointmentsWrite);
      case "CONFIRM_VISIT":
        return user.role !== UserRole.PATIENT && has(P.AppointmentsWrite);
      case "REGISTER_PATIENT":
        return (user.role === UserRole.ADMIN || user.role === UserRole.RECEPTIONIST) && has(P.PatientsWrite);
      case "FOLLOW_UP":
        return user.role === UserRole.DOCTOR && has(P.EncountersWrite);
      case "CHECK_CLAIM":
        return has(P.ClaimsWrite);
      case "SET_ACCESS":
        return user.role === UserRole.ADMIN && has(P.UsersManage);
      default:
        return false;
    }
  }

  /** Saves a change to confirm. An older one waiting in the same chat is dropped, so "yes" always means the newest. */
  async propose(kind: ActionKind, input: Record<string, unknown>, summary: ActionSummary, conversationId: string, user: AuthenticatedUser): Promise<string> {
    if (!this.allowed(kind, user)) throw new ForbiddenException("Your role can't do that.");
    return this.prisma.$transaction(async (tx) => {
      await tx.aiAction.updateMany({
        where: { organizationId: user.organizationId, userId: user.id, conversationId, status: "PENDING" },
        data: { status: "CANCELLED", completedAt: new Date() },
      });
      const action = await tx.aiAction.create({
        data: {
          organizationId: user.organizationId, userId: user.id, conversationId, kind,
          input: input as Prisma.InputJsonValue, summary: summary as unknown as Prisma.InputJsonValue,
          expiresAt: new Date(Date.now() + EXPIRES_MS),
        },
        select: { id: true },
      });
      // The kind of change only. Names and details never go in the audit log.
      await recordAudit(tx, user, "AI_ACTION_PROPOSED", "AiAction", action.id, { details: { kind } });
      return action.id;
    });
  }

  async pending(conversationId: string, user: AuthenticatedUser) {
    return this.prisma.aiAction.findFirst({
      where: { organizationId: user.organizationId, userId: user.id, conversationId, status: "PENDING", expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
  }

  async forConversation(conversationId: string, user: AuthenticatedUser) {
    const rows = await this.prisma.aiAction.findMany({ where: { organizationId: user.organizationId, userId: user.id, conversationId } });
    return new Map(rows.map((row) => [row.id, this.present(row)]));
  }

  async get(id: string, user: AuthenticatedUser) {
    return this.present(await this.own(id, user));
  }

  /** The Cancel button. The typed "no" uses cancel() and saves its own reply. */
  async cancelFromCard(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const action = await this.cancel(id, user, ipAddress);
    await this.saveReply(action.conversationId, "Cancelled. Nothing was changed.", user);
    return { ...this.present(action), message: "Cancelled. Nothing was changed." };
  }

  async confirmFromCard(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const action = await this.confirm(id, user, ipAddress);
    await this.saveReply(action.conversationId, action.result ?? "Done.", user);
    return { ...this.present(action), message: action.result ?? "Done." };
  }

  async cancel(id: string, user: AuthenticatedUser, ipAddress?: string): Promise<AiAction> {
    await this.own(id, user);
    const changed = await this.prisma.aiAction.updateMany({
      where: { id, organizationId: user.organizationId, userId: user.id, status: "PENDING" },
      data: { status: "CANCELLED", completedAt: new Date() },
    });
    if (!changed.count) throw new ConflictException("This was already confirmed, cancelled or expired.");
    await recordAudit(this.prisma, user, "AI_ACTION_CANCELLED", "AiAction", id, { ipAddress });
    return this.own(id, user);
  }

  async confirm(id: string, user: AuthenticatedUser, ipAddress?: string): Promise<AiAction> {
    const action = await this.own(id, user);
    const kind = action.kind as ActionKind;
    if (!this.allowed(kind, user)) throw new ForbiddenException("Your role can't do that.");
    // Only one request can move it on from PENDING, so clicking twice can't do it twice.
    const claimed = await this.prisma.aiAction.updateMany({
      where: { id, organizationId: user.organizationId, userId: user.id, status: "PENDING", expiresAt: { gt: new Date() } },
      data: { status: "RUNNING" },
    });
    if (!claimed.count) throw new ConflictException("This was already confirmed, cancelled or expired. Ask me again if you still need it.");

    let status = "DONE";
    let result: string;
    try {
      result = await this.run(kind, action.input as Record<string, unknown>, user, ipAddress);
    } catch (error) {
      status = "FAILED";
      const reason = packageLimitMessage(error) ?? (error instanceof HttpException ? this.reasonOf(error) : null);
      if (!reason) this.logger.error(`Assistant action ${kind} failed: ${error instanceof Error ? error.name : "unknown"}`);
      result = reason ? `That wasn't done. ${reason}` : "Something went wrong, and I can't be sure it was saved. Check the page before you try again.";
    }
    const updated = await this.prisma.aiAction.update({ where: { id }, data: { status, result, completedAt: new Date() } });
    await recordAudit(this.prisma, user, status === "DONE" ? "AI_ACTION_DONE" : "AI_ACTION_FAILED", "AiAction", id, { details: { kind }, ipAddress });
    return updated;
  }

  private async run(kind: ActionKind, input: Record<string, unknown>, user: AuthenticatedUser, ipAddress?: string): Promise<string> {
    switch (kind) {
      case "BOOK": {
        const visit = await this.appointments.create(this.check(CreateAppointmentDto, input), user, ipAddress);
        return `Booked. The appointment ID is ${visit.code}.`;
      }
      case "RESCHEDULE": {
        const { id, ...changes } = input;
        await this.appointments.update(String(id), this.check(UpdateAppointmentDto, changes), user, ipAddress);
        return "Done. The appointment was moved to the new time.";
      }
      case "CANCEL_VISIT":
        await this.appointments.changeStatus(String(input.id), this.check(ChangeStatusDto, { status: AppointmentStatus.CANCELLED, reason: input.reason }), user, ipAddress);
        return "Done. The appointment was cancelled.";
      case "CONFIRM_VISIT":
        await this.appointments.changeStatus(String(input.id), this.check(ChangeStatusDto, { status: AppointmentStatus.CONFIRMED }), user, ipAddress);
        return "Done. The appointment is confirmed.";
      case "REGISTER_PATIENT": {
        const patient = await this.patients.create(this.check(CreatePatientDto, input), user);
        return `Registered.${patient.memberCode ? ` The patient's ID is ${patient.memberCode}.` : ""} Add their address and insurance on the Patients page.`;
      }
      case "FOLLOW_UP":
        await this.followUps.create(this.check(CreateFollowUpDto, input), user, ipAddress);
        return "Saved. The front desk can now book this follow-up.";
      case "CHECK_CLAIM": {
        const claim = await this.claims.validate(String(input.claimId), user);
        const issues = claim.issues as unknown as Array<{ level: string; message: string }>;
        const errors = issues.filter((issue) => issue.level === "error").length;
        return [
          `Checked claim ${claim.claimNumber}: ${errors} error${errors === 1 ? "" : "s"} and ${issues.length - errors} warning${issues.length - errors === 1 ? "" : "s"}.`,
          ...issues.slice(0, 20).map((issue) => `- ${issue.level === "error" ? "**Error:**" : "**Warning:**"} ${issue.message}`),
          "A qualified biller must still review and approve this claim. These checks can't promise that the payer will accept it.",
        ].join("\n");
      }
      case "SET_ACCESS":
        await this.panel.setAccess(String(input.userId), this.check(SetAccessDto, { access: input.access }), user, ipAddress);
        return input.access === "ON" ? "Done. Their access is on." : "Done. Their access is off, and they've been signed out.";
      default:
        throw new BadRequestException("That action isn't supported.");
    }
  }

  /** Saved input gets the same checks as a request from a page. */
  private check<T extends object>(type: new () => T, input: Record<string, unknown>): T {
    const value = plainToInstance(type, input);
    const [problem] = validateSync(value, { whitelist: true, forbidNonWhitelisted: true });
    if (problem) throw new BadRequestException(Object.values(problem.constraints ?? {})[0] ?? "Some details aren't valid.");
    return value;
  }

  private reasonOf(error: HttpException): string {
    const response = error.getResponse();
    const message = typeof response === "string" ? response : (response as { message?: string | string[] }).message;
    return (Array.isArray(message) ? message[0] : message) ?? error.message;
  }

  private async own(id: string, user: AuthenticatedUser): Promise<AiAction> {
    const action = await this.prisma.aiAction.findFirst({ where: { id, organizationId: user.organizationId, userId: user.id } });
    if (!action) throw new NotFoundException("That request wasn't found.");
    return action;
  }

  private present(row: AiAction) {
    const expired = row.status === "PENDING" && row.expiresAt <= new Date();
    return { id: row.id, summary: row.summary as unknown as ActionSummary, status: expired ? "EXPIRED" : row.status, expiresAt: row.expiresAt };
  }

  /** The answer to a button press stays in the conversation, unless it was deleted meanwhile. */
  private async saveReply(conversationId: string, text: string, user: AuthenticatedUser) {
    const updated = await this.prisma.aiConversation.updateMany({ where: { id: conversationId, organizationId: user.organizationId, userId: user.id }, data: { lastMessageAt: new Date() } });
    if (!updated.count) return;
    await this.prisma.aiMessage.create({
      data: { organizationId: user.organizationId, conversationId, role: AiMessageRole.ASSISTANT, text, content: [], toolNames: [] },
    });
  }
}
