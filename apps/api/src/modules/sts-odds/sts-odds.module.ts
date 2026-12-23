import { Module } from "@nestjs/common";

import { EligibilityGuard } from "../eligibility/eligibility.guard.js";
import { OperatorGuard } from "../reconciliation/operator.guard.js";
import { StsOddsController } from "./sts-odds.controller.js";
import { StsOddsService } from "./sts-odds.service.js";

@Module({ controllers: [StsOddsController], providers: [EligibilityGuard, OperatorGuard, StsOddsService] })
export class StsOddsModule {}
