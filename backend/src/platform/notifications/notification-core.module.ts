// API › Platform › notifications · module wiring · used by: all portals
// What it does: Connects the notifications module's parts.
import { Global, Module } from "@nestjs/common";
import { NotificationService } from "./notification.service";

/**
 * Global so any module can raise notifications without importing the HTTP
 * module (which depends on AuthModule and would create an import cycle).
 */
@Global()
@Module({
  providers: [NotificationService],
  exports: [NotificationService],
})
export class NotificationCoreModule {}
