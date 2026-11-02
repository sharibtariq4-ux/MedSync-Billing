import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { AuthController } from "./auth.controller";
import { AccessTokenGuard } from "./access-token.guard";
import { AuthService } from "./auth.service";
import { VerificationService } from "./verification.service";
import { PermissionsGuard } from "./permissions.guard";
import { RolesGuard } from "./roles.guard";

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
  controllers: [AuthController],
  providers: [AuthService, VerificationService, AccessTokenGuard, RolesGuard, PermissionsGuard],
  exports: [JwtModule, AccessTokenGuard, RolesGuard, PermissionsGuard],
})
export class AuthModule {}
