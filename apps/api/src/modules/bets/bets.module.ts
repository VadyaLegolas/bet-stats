import { Module } from "@nestjs/common";

import { OperatorGuard } from "../reconciliation/operator.guard.js";
import { BetsController } from "./bets.controller.js";
import { BetsService } from "./bets.service.js";

@Module({ controllers: [BetsController], providers: [BetsService, OperatorGuard] })
export class BetsModule {}
