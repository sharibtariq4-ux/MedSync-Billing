// API › Platform › contact · module wiring · used by: public website (contact form)
// What it does: Connects the contact module's parts.
import { Module } from "@nestjs/common";
import { ContactController } from "./contact.controller";
import { ContactService } from "./contact.service";

@Module({
  controllers: [ContactController],
  providers: [ContactService],
})
export class ContactModule {}
