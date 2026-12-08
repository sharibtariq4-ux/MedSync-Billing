// API › Platform › prisma · module wiring · used by: all portals
// What it does: Connects the prisma module's parts.
import { Global, Module } from "@nestjs/common";
import { PrismaService } from "./prisma.service";

@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}