// API › root module. Joins every area (platform, access, front desk, clinical care, revenue cycle, practice operations, AI assistant), and adds the rate limiter and demo-hospital safety to every request.
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { DemoWorkInterceptor } from "./platform/common/demo-mode";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AccountsModule } from "./access/accounts/accounts.module";
import { PurchaseModule } from "./access/purchases/purchase.module";
import { ChatModule } from "./practice-operations/chat/chat.module";
import { AiModule } from "./ai-assistant/ai/ai.module";
import { WorkModule } from "./practice-operations/work/work.module";
import { AutomationModule } from "./platform/automation/automation.module";
import { FrontDeskModule } from "./front-desk/frontdesk/frontdesk.module";
import { PatientRecordsModule } from "./clinical-care/patient-records/patient-records.module";
import { PracticeModule } from "./practice-operations/practice/practice.module";
import { SalesModule } from "./revenue-cycle/sales/sales.module";
import { SchedulingModule } from "./front-desk/scheduling/scheduling.module";
import { ClinicalModule } from "./clinical-care/clinical/clinical.module";
import { BusinessModule } from "./practice-operations/business/business.module";
import { CasesModule } from "./practice-operations/cases/cases.controller";
import { AppointmentModule } from "./front-desk/appointments/appointment.module";
import { AuditModule } from "./platform/audit/audit.controller";
import { AuthModule } from "./access/auth/auth.module";
import { BillingModule } from "./revenue-cycle/billing/billing.module";
import { ContactModule } from "./platform/contact/contact.module";
import { MailModule } from "./platform/mail/mail.module";
import { IntegrationsModule } from "./platform/integrations/integrations.module";
import { MessageModule } from "./practice-operations/messages/message.module";
import { OperationsModule } from "./practice-operations/operations/operations.module";
import { DashboardModule } from "./practice-operations/dashboard/dashboard.module";
import { EncounterModule } from "./clinical-care/encounters/encounter.module";
import { HealthController } from "./platform/health/health.controller";
import { InvitationModule } from "./access/invitations/invitation.module";
import { MeModule } from "./access/me/me.module";
import { NotificationCoreModule } from "./platform/notifications/notification-core.module";
import { NotificationModule } from "./platform/notifications/notification.module";
import { OrganizationModule } from "./access/organization/organization.module";
import { PatientModule } from "./clinical-care/patients/patient.module";
import { PrismaModule } from "./platform/prisma/prisma.module";
import { ProviderModule } from "./front-desk/providers/provider.module";
import { SearchModule } from "./platform/search/search.module";
import { UserModule } from "./access/users/user.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // Baseline per-IP limit; credential endpoints apply stricter limits.
    ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: 300 }]),
    PrismaModule,
    NotificationCoreModule,
    MailModule,
    IntegrationsModule,
    AuthModule,
    ContactModule,
    InvitationModule,
    NotificationModule,
    MeModule,
    OrganizationModule,
    PatientModule,
    ProviderModule,
    AppointmentModule,
    PatientRecordsModule,
    PracticeModule,
    SalesModule,
    SchedulingModule,
    ClinicalModule,
    BusinessModule,
    CasesModule,
    EncounterModule,
    BillingModule,
    ChatModule,
    AccountsModule,
    PurchaseModule,
    MessageModule,
    OperationsModule,
    UserModule,
    AuditModule,
    DashboardModule,
    SearchModule,
    AiModule,
    WorkModule,
    AutomationModule,
    FrontDeskModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    // Requests from the public demo hospital never send emails or texts.
    { provide: APP_INTERCEPTOR, useClass: DemoWorkInterceptor },
  ],
})
export class AppModule {}
