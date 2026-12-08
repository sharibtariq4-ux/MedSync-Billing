// API › Platform › common · error filter · used by: all portals
// What it does: Package limits are database rules, so every way of adding people gives the same clear message.
import { ArgumentsHost, Catch, ForbiddenException } from "@nestjs/common";
import { BaseExceptionFilter } from "@nestjs/core";
import { Prisma } from "@prisma/client";

const MESSAGES: Record<string, string> = {
  DOCTOR: "Upgrade Package to Add More Staff. This account has reached its doctor limit.",
  RECEPTIONIST: "Upgrade Package to Add More Staff. This account has reached its receptionist limit.",
  BILLING_SPECIALIST: "Upgrade Package to Add More Staff. This account has reached its biller limit.",
  ADMIN: "This account already has an administrator. Each account has one; only the Super Admin can change who it is.",
  PATIENT: "Upgrade Package to Add More Patients. This account has reached its limit for new patients this month.",
  CURRENCY: "The currency can't be changed after fees, prices, bills or payments have been saved. Amounts would become wrong: $100 would turn into PKR 100.",
  EXPIRED: "This account's package has expired. Ask the Super Admin to renew it before adding people.",
};

/** The message for a package limit the database enforced, or null for any other error. */
export function packageLimitMessage(error: unknown): string | null {
  const key = error instanceof Error ? /MEDSYNC_LIMIT:([A-Z_]+)/.exec(error.message)?.[1] : undefined;
  return key ? (MESSAGES[key] ?? "Upgrade Package to continue.") : null;
}

/** Package limits are database rules, so every way of adding people gives the same clear message. */
@Catch(Prisma.PrismaClientUnknownRequestError, Prisma.PrismaClientKnownRequestError)
export class PackageLimitFilter extends BaseExceptionFilter {
  catch(error: Error, host: ArgumentsHost) {
    const message = packageLimitMessage(error);
    super.catch(message ? new ForbiddenException({ code: "PACKAGE_LIMIT", message }) : error, host);
  }
}
