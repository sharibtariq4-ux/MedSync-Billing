// API › Platform › search · HTTP routes (controller) · used by: staff portals (top bar search)
// What it does: HTTP routes under /api/v1/search. Each route checks sign-in and permissions, then calls the service.
import { Controller, Get, Query, Req, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Request } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { SearchQueryDto } from "./dto/search-query.dto";
import { SearchService } from "./search.service";

@Controller("search")
@UseGuards(AccessTokenGuard)
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  /** Limited per user IP to slow bulk enumeration of patient names. */
  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  search(
    @Query() query: SearchQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.searchService.search(query.q, user, request.ip);
  }
}
