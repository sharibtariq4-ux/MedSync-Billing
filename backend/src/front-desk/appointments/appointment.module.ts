// API › Front desk › appointments · module wiring · used by: Receptionist, Doctor, Patient and Admin
// What it does: Connects the appointments module's parts.
import { Module } from "@nestjs/common";
import { AuthModule } from "../../access/auth/auth.module";
import { PatientRecordsModule } from "../../clinical-care/patient-records/patient-records.module";
import { AppointmentController } from "./appointment.controller";
import { AppointmentService } from "./appointment.service";

@Module({
  imports: [AuthModule, PatientRecordsModule],
  controllers: [AppointmentController],
  providers: [AppointmentService],
  // Read by MedBot tools (Stage 5), which call it with the signed-in user.
  exports: [AppointmentService],
})
export class AppointmentModule {}
