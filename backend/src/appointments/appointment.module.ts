import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PatientRecordsModule } from "../patient-records/patient-records.module";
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
