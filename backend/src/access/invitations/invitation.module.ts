// API › Access › invitations · module wiring · used by: Admin and Receptionist
// What it does: Connects the invitations module's parts.
import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { InvitationController } from "./invitation.controller";
import { InvitationService } from "./invitation.service";

@Module({
  imports: [AuthModule],
  controllers: [InvitationController],
  providers: [InvitationService],
})
export class InvitationModule {}
