import { Controller, Get, Header, Param, UseGuards } from "@nestjs/common";

import { EligibilityGuard } from "../eligibility/eligibility.guard.js";
import { ExperimentalForecastService } from "./experimental-forecast.service.js";

@Controller("fixtures/:fixtureId/experimental-forecast")
@UseGuards(EligibilityGuard)
export class ExperimentalForecastController {
  constructor(private readonly forecasts: ExperimentalForecastService) {}

  @Get()
  @Header("Cache-Control", "private, no-store, max-age=0")
  get(@Param("fixtureId") fixtureId: string) { return this.forecasts.get(fixtureId); }
}

@Controller("experimental-forecasts")
@UseGuards(EligibilityGuard)
export class ExperimentalForecastListController {
  constructor(private readonly forecasts: ExperimentalForecastService) {}

  @Get()
  @Header("Cache-Control", "private, no-store, max-age=0")
  list() { return this.forecasts.list(); }
}
