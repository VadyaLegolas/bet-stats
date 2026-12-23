import { Module } from "@nestjs/common";

import { EvidenceController } from "./modules/evidence/evidence.controller.js";
import { EvidenceService } from "./modules/evidence/evidence.service.js";
import { ExperimentalForecastModule } from "./modules/experimental-forecast/experimental-forecast.module.js";
import { FixturesController, FixturesInternalController } from "./modules/fixtures/fixtures.controller.js";
import { FixturesService } from "./modules/fixtures/fixtures.service.js";
import { FixturesSyncService } from "./modules/fixtures/fixtures-sync.service.js";
import { ResultsSyncService } from "./modules/fixtures/results-sync.service.js";
import { ForecastsModule } from "./modules/forecasts/forecasts.module.js";
import { OddsModule } from "./modules/odds/odds.module.js";
import { ValueModule } from "./modules/value/value.module.js";
import { EligibilityController } from "./modules/eligibility/eligibility.controller.js";
import { EligibilityGuard } from "./modules/eligibility/eligibility.guard.js";
import { HealthController } from "./modules/health/health.controller.js";
import { OperatorGuard } from "./modules/reconciliation/operator.guard.js";
import { ReconciliationController } from "./modules/reconciliation/reconciliation.controller.js";
import { ReconciliationService } from "./modules/reconciliation/reconciliation.service.js";
import { ReplayController } from "./modules/replay/replay.controller.js";
import { ReplayService } from "./modules/replay/replay.service.js";
import { AiReviewModule } from "./modules/ai-review/ai-review.module.js";
import { BetsModule } from "./modules/bets/bets.module.js";
import { ClosingOddsModule } from "./modules/closing-odds/closing-odds.module.js";
import { EvaluationModule } from "./modules/evaluation/evaluation.module.js";
import { ProvidersModule } from "./modules/providers/providers.module.js";
import { MediaModule } from "./modules/media/media.module.js";
import { OperationsModule } from "./modules/operations/operations.module.js";
import { PrivacyModule } from "./modules/privacy/privacy.module.js";
import { JournalModule } from "./modules/journal/journal.module.js";
import { SettingsModule } from "./modules/settings/settings.module.js";
import { StsOddsModule } from "./modules/sts-odds/sts-odds.module.js";

@Module({
  imports: [AiReviewModule, BetsModule, ClosingOddsModule, EvaluationModule, ExperimentalForecastModule, ForecastsModule, JournalModule, MediaModule, OddsModule, OperationsModule, PrivacyModule, ProvidersModule, SettingsModule, StsOddsModule, ValueModule],
  controllers: [EligibilityController, EvidenceController, FixturesController, FixturesInternalController, HealthController, ReconciliationController, ReplayController],
  providers: [EligibilityGuard, EvidenceService, FixturesService, FixturesSyncService, OperatorGuard, ReconciliationService, ReplayService, ResultsSyncService],
})
export class AppModule {}
