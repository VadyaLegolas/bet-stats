import { Controller, Header, HttpCode, Post, UseGuards } from "@nestjs/common";

import { EligibilityGuard } from "../eligibility/eligibility.guard.js";
import { OperatorGuard } from "../reconciliation/operator.guard.js";
import { StsOddsService, type StsFixtureOdds } from "./sts-odds.service.js";

/** Owner-only, because every request spends the provider allowance; bookmaker prices also need the region and age check. */
@Controller("internal/sts-odds")
@UseGuards(OperatorGuard, EligibilityGuard)
export class StsOddsController {
  constructor(private readonly odds: StsOddsService) {}

  @Post()
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store, max-age=0")
  load(): Promise<{ readonly items: readonly StsFixtureOdds[] }> {
    return this.odds.load();
  }
}
