import { Module } from "@nestjs/common";
import { AuthModule } from "../../access/auth/auth.module";
import { PatientController } from "./patient.controller";
import { PatientChartService } from "./patient-chart.service";
import { PatientService } from "./patient.service";

@Module({
  imports: [AuthModule],
  controllers: [PatientController],
  providers: [PatientService, PatientChartService],
  // Read by MedBot tools (Stage 5), which call it with the signed-in user.
  exports: [PatientService],
})
export class PatientModule {}