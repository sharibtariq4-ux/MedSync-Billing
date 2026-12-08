// API › Platform › search · module wiring · used by: staff portals (top bar search)
// What it does: Connects the search module's parts.
import { Module } from "@nestjs/common";
import { AuthModule } from "../../access/auth/auth.module";
import { SearchController } from "./search.controller";
import { SearchService } from "./search.service";

@Module({
  imports: [AuthModule],
  controllers: [SearchController],
  providers: [SearchService],
})
export class SearchModule {}
