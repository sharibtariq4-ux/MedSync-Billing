import { Module } from "@nestjs/common";
import { AuthModule } from "../../access/auth/auth.module";
import { CareService } from "./care.service";
import { OperationsService } from "./operations.service";
import { PracticeController } from "./practice.controller";
import { ResourcesService } from "./resources.service";
import { StaffingService } from "./staffing.service";

/** Stage 7d: practice set-up and care tools. */
@Module({
  imports: [AuthModule],
  controllers: [PracticeController],
  providers: [ResourcesService, CareService, OperationsService, StaffingService],
  // Review requests run as a scheduled automation.
  exports: [CareService],
})
export class PracticeModule {}
