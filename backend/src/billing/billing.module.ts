import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { BillingConfigService } from "./billing-config.service";
import { BillingConfigController, ClaimController, DenialController, PaymentController, PortalController, ReportController, StatementController } from "./billing.controller";
import { ClaimReadinessService } from "./claim-readiness";
import { ClaimService } from "./claim.service";
import { DenialInsightsService } from "./denial-insights.service";
import { DenialService } from "./denial.service";
import { PaymentService } from "./payment.service";
import { ReceivablesService } from "./receivables.service";
import { ReportService } from "./report.service";
import { StatementService } from "./statement.service";

@Module({
  imports: [AuthModule],
  controllers: [BillingConfigController, ClaimController, PaymentController, DenialController, StatementController, PortalController, ReportController],
  providers: [BillingConfigService, ClaimReadinessService, DenialInsightsService, ClaimService, PaymentService, DenialService, ReceivablesService, StatementService, ReportService],
  // Read by MedBot tools (Stage 5), which call these with the signed-in user.
  exports: [ClaimService, DenialService, DenialInsightsService, ReceivablesService, StatementService, ReportService],
})
export class BillingModule {}
