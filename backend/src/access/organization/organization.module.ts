import { Controller, Get, Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { OrganizationController } from "./organization.controller";
import { ExchangeRateService } from "./exchange-rate.service";
import { OrganizationService } from "./organization.service";

/** For the public website. Prices only. */
@Controller("package-prices")
export class PackagePricesController {
  constructor(private readonly rates: ExchangeRateService) {}

  @Get()
  prices() {
    return this.rates.packagePrices();
  }
}

@Module({
  imports: [AuthModule],
  controllers: [OrganizationController, PackagePricesController],
  providers: [OrganizationService, ExchangeRateService],
})
export class OrganizationModule {}
