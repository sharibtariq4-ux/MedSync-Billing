// API › Access › auth · module wiring · used by: all portals (sign-in)
// What it does: Connects the auth module's parts.
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { AuthController } from "./auth.controller";
import { AccessTokenGuard } from "./access-token.guard";
import { AuthService } from "./auth.service";
import { LoginNoticeService } from "./login-notice.service";
import { SuperAdminBootstrap } from "./super-admin-bootstrap";
import { TwoFactorAdminController, TwoFactorController } from "./two-factor.controller";
import { TwoFactorService } from "./two-factor.service";
import { VerificationService } from "./verification.service";
import { ProfilesService } from "./profiles.service";
import { PermissionsGuard } from "./permissions.guard";
import { RolesGuard } from "./roles.guard";
import { QrSignInController, SignInQrController } from "./sign-in-qr.controller";
import { SignInQrService } from "./sign-in-qr.service";

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>("JWT_ACCESS_SECRET"),
        signOptions: {
          expiresIn: config.get<string>("JWT_ACCESS_TTL", "15m") as "15m",
        },
      }),
    }),
  ],
  controllers: [AuthController, TwoFactorController, TwoFactorAdminController, SignInQrController, QrSignInController],
  providers: [AuthService, LoginNoticeService, SignInQrService, SuperAdminBootstrap, ProfilesService, VerificationService, TwoFactorService, AccessTokenGuard, RolesGuard, PermissionsGuard],
  exports: [JwtModule, AuthService, LoginNoticeService, ProfilesService, VerificationService, AccessTokenGuard, RolesGuard, PermissionsGuard, TwoFactorService],
})
export class AuthModule {}
