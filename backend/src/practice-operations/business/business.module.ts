// API › Practice operations › business · module wiring · used by: Admin and staff (practice growth, tasks)
// What it does: Connects the business module's parts.
import { Module } from "@nestjs/common";
import { AuthModule } from "../../access/auth/auth.module";
import { BusinessController } from "./business.controller";
import { CompensationService } from "./compensation.service";
import { GrowthService } from "./growth.service";
import { TasksService } from "./tasks.service";

/** Stage 7i: staff tasks, commissions, referral sources and retention. */
@Module({
  imports: [AuthModule],
  controllers: [BusinessController],
  providers: [TasksService, CompensationService, GrowthService],
  // My Work lists open tasks.
  exports: [TasksService],
})
export class BusinessModule {}
