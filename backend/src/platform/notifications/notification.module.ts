// API › Platform › notifications · module wiring · used by: all portals
// What it does: Connects the notifications module's parts.
import { Module } from "@nestjs/common";
import { AuthModule } from "../../access/auth/auth.module";
import { NotificationController } from "./notification.controller";

@Module({
  imports: [AuthModule],
  controllers: [NotificationController],
})
export class NotificationModule {}
