import { Module } from "@nestjs/common";

import { EligibilityGuard } from "../eligibility/eligibility.guard.js";
import { ExperimentalForecastController } from "./experimental-forecast.controller.js";
import { ExperimentalForecastService } from "./experimental-forecast.service.js";

@Module({ controllers: [ExperimentalForecastController], providers: [EligibilityGuard, ExperimentalForecastService] })
export class ExperimentalForecastModule {}
