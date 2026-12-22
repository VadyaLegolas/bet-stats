import { Module } from "@nestjs/common";

import { OperatorGuard } from "../reconciliation/operator.guard.js";
import { DisplaySettingsController, SettingsController } from "./settings.controller.js";
import { SettingsService } from "./settings.service.js";

@Module({ controllers: [SettingsController, DisplaySettingsController], providers: [SettingsService, OperatorGuard] })
export class SettingsModule {}
