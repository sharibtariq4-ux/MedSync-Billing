// API › start-up. Starts the MedSync API: security headers, CORS, input checking, the /api/v1 prefix and the port.
import { ConsoleLogger, Logger, ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { HttpAdapterHost, NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { PackageLimitFilter } from "./platform/common/package-limit.filter";

/** Startup sources that print one line per route or module (hundreds), and nothing else. */
const STARTUP_NOISE = new Set(["RouterExplorer", "RoutesResolver", "InstanceLoader"]);

/**
 * In production the per-route and per-module startup lines are left out, so the host's log
 * limit isn't used up at every start. Their warnings and errors, and every other message, still print.
 */
class ProductionLogger extends ConsoleLogger {
  log(message: unknown, context?: string) {
    if (context && STARTUP_NOISE.has(context)) return;
    super.log(message, context);
  }
}

async function bootstrap() {
  const quietStartup = process.env.NODE_ENV === "production";
  // rawBody keeps the exact request bytes for webhook signature checks (Stripe).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
    ...(quietStartup ? { logger: new ProductionLogger() } : {}),
  });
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
  Logger.log(`MedSync API is ready on port ${config.get<number>("PORT", 4000)}.`, "Bootstrap");

  // The Next.js proxy reuses keep-alive connections. Node closes idle ones after
  // 5 seconds by default; if that happens just as the proxy reuses one, the
  // request fails with ECONNRESET (a random 500 in the browser). Keep idle
  // connections open longer than the proxy does.
  const server = app.getHttpServer() as import("node:http").Server;
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
}

void bootstrap();
