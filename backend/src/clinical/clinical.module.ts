import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ClinicalController } from "./clinical.controller";
import { FamilyService } from "./family.service";
import { LettersService } from "./letters.service";
import { VitalsService } from "./vitals.service";
import { PhrasesService } from "./phrases.service";

/** Stage 7h: saved note phrases and family profiles. */
@Module({
  imports: [AuthModule],
  controllers: [ClinicalController],
  providers: [PhrasesService, FamilyService, VitalsService, LettersService],
})
export class ClinicalModule {}
