import { Module } from "@nestjs/common";
import { AuthModule } from "../../access/auth/auth.module";
import { SalesController } from "./sales.controller";
import { SalesService } from "./sales.service";

/** Stage 7f: point of sale and retail. */
@Module({
  imports: [AuthModule],
  controllers: [SalesController],
  providers: [SalesService],
  // Membership dues and balance reminders run as scheduled automations.
  exports: [SalesService],
})
export class SalesModule {}
