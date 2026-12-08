// API › Front desk › scheduling · module wiring · used by: Receptionist, Doctor and Admin
// What it does: Connects the scheduling module's parts.
import { Module } from "@nestjs/common";
import { AuthModule } from "../../access/auth/auth.module";
import { PublicSchedulingController, SchedulingController } from "./scheduling.controller";
import { SchedulingService } from "./scheduling.service";

/** Stage 7g: scheduling rules, self check-in kiosks, calendar subscription links. */
@Module({
  imports: [AuthModule],
  controllers: [SchedulingController, PublicSchedulingController],
  providers: [SchedulingService],
})
export class SchedulingModule {}
