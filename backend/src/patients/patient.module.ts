import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PatientController } from "./patient.controller";
import { PatientService } from "./patient.service";

@Module({
  imports: [AuthModule],
  controllers: [PatientController],
  providers: [PatientService],
  // Read by MedBot tools (Stage 5), which call it with the signed-in user.
  exports: [PatientService],
})
export class PatientModule {}