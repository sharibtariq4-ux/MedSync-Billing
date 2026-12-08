// API › Platform › common · helper · used by: all portals
// What it does: Demo hospital safety: its shared accounts cannot change how they sign in, and nothing done in it sends an email or text.
import { AsyncLocalStorage } from "node:async_hooks";
import { CallHandler, ExecutionContext, Injectable, NestInterceptor, SetMetadata } from "@nestjs/common";
import { Observable } from "rxjs";

/**
 * The public demo hospital (Organization.isPublicDemo). Its accounts and their password are shown
 * on the sign-in pages, so anyone can use them. Two rules keep that safe:
 *
 * 1. Its people can't change how they sign in: password, email, phone, two-step sign-in, sign-in
 *    QR codes, sessions, card details or purchases (routes marked @NotInDemo()).
 * 2. Nothing done in it sends an email or a text: visitors could otherwise type in a stranger's
 *    address. MailService and SmsService refuse while demo work is running (see runAsDemo).
 */
const demoWork = new AsyncLocalStorage<boolean>();

export const DEMO_NO_MESSAGES = "Emails and texts are turned off in the demo hospital.";
export const DEMO_LOCKED = "This can't be changed in the demo hospital. Everyone shares these demo accounts.";

/** True while handling a request from a demo account, or a background job for the demo hospital. */
export function isDemoWork(): boolean {
  return demoWork.getStore() === true;
}

/** Runs fn as demo work when isDemo is true (MailService and SmsService then refuse). */
export function runAsDemo<T>(isDemo: boolean, fn: () => T): T {
  return isDemo ? demoWork.run(true, fn) : fn();
}

export const NOT_IN_DEMO_KEY = "medsync:not-in-demo";

/** AccessTokenGuard refuses changes (anything but GET) on these routes for demo accounts. */
export const NotInDemo = () => SetMetadata(NOT_IN_DEMO_KEY, true);

/** Runs each request from a demo account as demo work. AccessTokenGuard sets user.isDemo. */
@Injectable()
export class DemoWorkInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<{ user?: { isDemo?: boolean } }>();
    if (!request?.user?.isDemo) return next.handle();
    // The handler runs when the stream is subscribed to, so subscribe inside the demo context.
    return new Observable((subscriber) => demoWork.run(true, () => next.handle().subscribe(subscriber)));
  }
}
