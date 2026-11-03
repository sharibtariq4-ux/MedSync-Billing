import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { BillingConfigService } from "./billing-config.service";
import { BillingConfigController, ClaimController, DenialController, PaymentController } from "./billing.controller";
import { ClaimService } from "./claim.service";
import { DenialService } from "./denial.service";
import { PaymentService } from "./payment.service";
import { ReceivablesService } from "./receivables.service";

@Module({
  imports: [AuthModule],
  controllers: [BillingConfigController, ClaimController, PaymentController, DenialController],
  providers: [BillingConfigService, ClaimService, PaymentService, DenialService, ReceivablesService],
})
export class BillingModule {}
