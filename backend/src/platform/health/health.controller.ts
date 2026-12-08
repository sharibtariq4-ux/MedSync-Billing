// API › Platform › health · HTTP routes (controller) · used by: monitoring and Admin › System Monitoring
// What it does: HTTP routes under /api/v1/health. Each route checks sign-in and permissions, then calls the service.
import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: "ok", database: "connected" };
    } catch {
      throw new ServiceUnavailableException({
        status: "unavailable",
        database: "disconnected",
      });
    }
  }
}