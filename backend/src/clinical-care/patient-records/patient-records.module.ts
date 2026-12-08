// API › Clinical care › patient-records · module wiring · used by: Receptionist, Doctor and Patient
// What it does: Connects the patient-records module's parts.
import { Module } from "@nestjs/common";
import { AuthModule } from "../../access/auth/auth.module";
import { DocumentsService } from "./documents.service";
import { FormsService } from "./forms.service";
import { PatientRecordsController, PortalRecordsController } from "./patient-records.controller";
import { WaitlistService } from "./waitlist.service";

/** Stage 7c: patient documents, intake/consent forms with signatures, and the waitlist. */
@Module({
  imports: [AuthModule],
  controllers: [PatientRecordsController, PortalRecordsController],
  providers: [DocumentsService, FormsService, WaitlistService],
  // Appointments send forms on booking and notify the waitlist on cancellation.
  exports: [FormsService, WaitlistService, DocumentsService],
})
export class PatientRecordsModule {}
