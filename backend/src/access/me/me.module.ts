// API › Access › me · module wiring · used by: all portals (own profile and settings)
// What it does: Connects the me module's parts.
import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AvatarStorage } from "./avatar.storage";
import { MeController, UserAvatarController } from "./me.controller";
import { MeService } from "./me.service";

@Module({
  imports: [AuthModule],
  controllers: [MeController, UserAvatarController],
  providers: [MeService, AvatarStorage],
})
export class MeModule {}
