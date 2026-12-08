// API › Clinical care › encounters · module wiring · used by: Doctor and Biller
// What it does: Connects the encounters module's parts.
import { Module } from "@nestjs/common";
import { AuthModule } from "../../access/auth/auth.module";
import { CodeSetService } from "./code-set.service";
import { DiagnosisSuggestionService } from "./diagnosis-suggestions.service";
import { CodeSetController, EncounterController, FollowUpController } from "./encounter.controller";
import { EncounterService } from "./encounter.service";
import { FollowUpService } from "./follow-up.service";

@Module({
  imports: [AuthModule],
  controllers: [EncounterController, CodeSetController, FollowUpController],
  providers: [EncounterService, CodeSetService, FollowUpService, DiagnosisSuggestionService],
  exports: [EncounterService, CodeSetService, FollowUpService],
})
export class EncounterModule {}
