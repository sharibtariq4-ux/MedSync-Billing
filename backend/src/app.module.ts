import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { DemoWorkInterceptor } from "./common/demo-mode";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AccountsModule } from "./accounts/accounts.module";
import { PurchaseModule } from "./purchases/purchase.module";
import { ChatModule } from "./chat/chat.module";
import { AiModule } from "./ai/ai.module";
import { WorkModule } from "./work/work.module";
import { AutomationModule } from "./automation/automation.module";
import { FrontDeskModule } from "./frontdesk/frontdesk.module";
import { PatientRecordsModule } from "./patient-records/patient-records.module";
import { PracticeModule } from "./practice/practice.module";
import { SalesModule } from "./sales/sales.module";
import { SchedulingModule } from "./scheduling/scheduling.module";
import { ClinicalModule } from "./clinical/clinical.module";
import { BusinessModule } from "./business/business.module";
import { CasesModule } from "./cases/cases.controller";
import { AppointmentModule } from "./appointments/appointment.module";
import { AuditModule } from "./audit/audit.controller";
import { AuthModule } from "./auth/auth.module";
import { BillingModule } from "./billing/billing.module";
import { ContactModule } from "./contact/contact.module";
import { MailModule } from "./mail/mail.module";
import { IntegrationsModule } from "./integrations/integrations.module";
import { MessageModule } from "./messages/message.module";
import { OperationsModule } from "./operations/operations.module";
import { DashboardModule } from "./dashboard/dashboard.module";
import { EncounterModule } from "./encounters/encounter.module";
import { HealthController } from "./health/health.controller";
import { InvitationModule } from "./invitations/invitation.module";
import { MeModule } from "./me/me.module";
import { NotificationCoreModule } from "./notifications/notification-core.module";
import { NotificationModule } from "./notifications/notification.module";
import { OrganizationModule } from "./organization/organization.module";
import { PatientModule } from "./patients/patient.module";
import { PrismaModule } from "./prisma/prisma.module";
import { ProviderModule } from "./providers/provider.module";
import { SearchModule } from "./search/search.module";
import { UserModule } from "./users/user.module";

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
