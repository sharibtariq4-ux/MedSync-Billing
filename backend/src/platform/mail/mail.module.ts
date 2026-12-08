// API › Platform › mail · module wiring · used by: all portals (outgoing email)
// What it does: Connects the mail module's parts.
import { Global, Module } from "@nestjs/common";
import { MailService } from "./mail.service";

@Global()
@Module({
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
