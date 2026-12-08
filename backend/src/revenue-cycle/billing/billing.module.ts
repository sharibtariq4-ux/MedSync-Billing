// API › Revenue cycle › billing · module wiring · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Connects the billing module's parts.
import { Module } from "@nestjs/common";
import { AuthModule } from "../../access/auth/auth.module";
import { AutopayService } from "./autopay.service";
import { BillingConfigService } from "./billing-config.service";
import { BillingEdiController } from "./billing-edi.controller";
import { BillingOpsController } from "./billing-ops.controller";
import { ContractService } from "./contract.service";
import { EdiInboundService } from "./edi-inbound.service";
import { PatientAccountService } from "./patient-account.service";
import { BillingToolsService } from "./billing-tools.service";
import { BillingConfigController, ClaimController, DenialController, PaymentController, PortalAutopayController, PortalController, ReportController, StatementController } from "./billing.controller";
import { ClaimAttachmentService } from "./claim-attachment.service";
import { ClaimReadinessService } from "./claim-readiness";
import { ClaimService } from "./claim.service";
import { DenialInsightsService } from "./denial-insights.service";
import { DenialService } from "./denial.service";
import { EdiService } from "./edi.service";
import { PaymentService } from "./payment.service";
import { PriorAuthService } from "./prior-auth.service";
import { ReceivablesService } from "./receivables.service";
import { PerformanceReportService } from "./performance-report.service";
import { ReportService } from "./report.service";
import { StatementService } from "./statement.service";

@Module({
  imports: [AuthModule],
  controllers: [BillingConfigController, ClaimController, PaymentController, DenialController, StatementController, PortalAutopayController, PortalController, ReportController, BillingEdiController, BillingOpsController],
  providers: [
    BillingConfigService, ClaimReadinessService, DenialInsightsService, ClaimService, PerformanceReportService, PaymentService, DenialService,
    ReceivablesService, StatementService, ReportService, EdiService, PriorAuthService, ClaimAttachmentService, BillingToolsService,
    EdiInboundService, PatientAccountService, ContractService, AutopayService,
  ],
  // Read by MedBot tools (Stage 5), which call these with the signed-in user.
  exports: [AutopayService, ClaimService, DenialService, DenialInsightsService, ReceivablesService, StatementService, ReportService, PerformanceReportService],
})
export class BillingModule {}
