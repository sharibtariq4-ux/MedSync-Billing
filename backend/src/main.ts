import { ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { HttpAdapterHost, NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { PackageLimitFilter } from "./common/package-limit.filter";

async function bootstrap() {
  // rawBody keeps the exact request bytes for webhook signature checks (Stripe).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  const config = app.get(ConfigService);

  if (config.getOrThrow<string>("JWT_ACCESS_SECRET").length < 32) {
    throw new Error("JWT_ACCESS_SECRET must be at least 32 characters.");
  }

  // The Next.js app forwards /api/v1 to this server; trust its X-Forwarded-For
  // only from loopback so client IPs used for rate limiting and audit are correct.
  // A number (e.g. 2 behind Railway and Vercel) means "this many proxies in front".
  const trustProxy = String(config.get<string>("TRUST_PROXY", "loopback")).trim();
  app.set("trust proxy", /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);
  // HSTS and upgrade-insecure-requests only make sense when the site is served over
  // HTTPS. On a plain-http development server they can make browsers insist on
  // https://localhost ("can't provide a secure connection"), so they are
  // production-only.
  const production = config.get<string>("NODE_ENV") === "production";
  app.use(
    helmet({
      strictTransportSecurity: production,
      contentSecurityPolicy: { directives: { upgradeInsecureRequests: production ? [] : null } },
    }),
  );
  app.setGlobalPrefix("api/v1");
  app.enableCors({
    origin: config.get<string>("FRONTEND_ORIGIN", "http://localhost:3000"),
    credentials: true,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new PackageLimitFilter(app.get(HttpAdapterHost).httpAdapter));
  app.enableShutdownHooks();

  await app.listen(config.get<number>("PORT", 4000), config.get<string>("HOST", "127.0.0.1"));

  // The Next.js proxy reuses keep-alive connections. Node closes idle ones after
  // 5 seconds by default; if that happens just as the proxy reuses one, the
  // request fails with ECONNRESET (a random 500 in the browser). Keep idle
  // connections open longer than the proxy does.
  const server = app.getHttpServer() as import("node:http").Server;
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
}

void bootstrap();
