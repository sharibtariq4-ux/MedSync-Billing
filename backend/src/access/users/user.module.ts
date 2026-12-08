// API › Access › users · module wiring · used by: Admin › User Management
// What it does: Connects the users module's parts.
import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { UserController } from "./user.controller";
import { UserService } from "./user.service";

@Module({
  imports: [AuthModule],
  controllers: [UserController],
  providers: [UserService],
  // Read by MedBot tools (Stage 5), which call it with the signed-in user.
  exports: [UserService],
})
export class UserModule {}
