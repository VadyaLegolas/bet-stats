import { Body, Controller, Get, Header, Param, Post, Query, UseGuards } from "@nestjs/common";

import { EligibilityGuard } from "../eligibility/eligibility.guard.js";
import { OddsService, type EnteredBookDto, type ManualOddsSnapshotDto } from "./odds.service.js";

@Controller("fixtures/:fixtureId/odds")
@UseGuards(EligibilityGuard)
export class OddsController {
  constructor(private readonly odds: OddsService) {}

  @Post()
  @Header("Cache-Control", "private, no-store, max-age=0")
  submit(@Param("fixtureId") fixtureId: string, @Body() body: Record<string, unknown>): Promise<ManualOddsSnapshotDto> {
    return this.odds.submit({ ...body, fixtureId });
  }

  @Get()
  @Header("Cache-Control", "private, no-store, max-age=0")
  list(@Param("fixtureId") fixtureId: string): Promise<{ items: ManualOddsSnapshotDto[] }> {
    return this.odds.list(fixtureId).then((items) => ({ items }));
  }

  @Get(":oddsSnapshotId")
  @Header("Cache-Control", "private, no-store, max-age=0")
  get(@Param("fixtureId") fixtureId: string, @Param("oddsSnapshotId") oddsSnapshotId: string): Promise<ManualOddsSnapshotDto> { return this.odds.get(fixtureId, oddsSnapshotId); }
}

/** Entered 1X2 books of the matches of a kickoff window: the match list shows the market next to the models. */
@Controller("entered-odds")
@UseGuards(EligibilityGuard)
export class EnteredOddsController {
  constructor(private readonly odds: OddsService) {}

  @Get()
  @Header("Cache-Control", "private, no-store, max-age=0")
  list(@Query("from") from?: string, @Query("to") to?: string): Promise<{ items: EnteredBookDto[] }> {
    return this.odds.entered(from, to).then((items) => ({ items }));
  }
}
