import { Module } from "@nestjs/common";

import { OperatorGuard } from "../reconciliation/operator.guard.js";
import { ResultsSyncModule } from "../fixtures/results-sync.module.js";
import { AiReviewController } from "./ai-review.controller.js";
import { AiReviewService } from "./ai-review.service.js";
import { ReviewResultsLoader } from "./review-results-loader.js";

@Module({ imports: [ResultsSyncModule], controllers: [AiReviewController], providers: [AiReviewService, ReviewResultsLoader, OperatorGuard] })
export class AiReviewModule {}
