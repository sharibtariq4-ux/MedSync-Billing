// API › Clinical care › clinical · module wiring · used by: Doctor and Patient (health record)
// What it does: Connects the clinical module's parts.
import { Module } from "@nestjs/common";
import { AuthModule } from "../../access/auth/auth.module";
import { ClinicalController } from "./clinical.controller";
import { HealthRecordController } from "./health-record.controller";
import { HealthRecordService } from "./health-record.service";
import { FamilyService } from "./family.service";
import { LettersService } from "./letters.service";
import { VitalsService } from "./vitals.service";
import { PhrasesService } from "./phrases.service";

/** Stage 7h: saved note phrases and family profiles. */
@Module({
  imports: [AuthModule],
  controllers: [ClinicalController, HealthRecordController],
  providers: [PhrasesService, FamilyService, VitalsService, LettersService, HealthRecordService],
  // Read by MedBot, which calls it as the signed-in user.
  exports: [HealthRecordService],
})
export class ClinicalModule {}
