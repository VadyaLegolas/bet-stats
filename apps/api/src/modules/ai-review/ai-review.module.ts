import { Module } from "@nestjs/common";

import { OperatorGuard } from "../reconciliation/operator.guard.js";
import { AiReviewController } from "./ai-review.controller.js";
import { AiReviewService } from "./ai-review.service.js";

@Module({ controllers: [AiReviewController], providers: [AiReviewService, OperatorGuard] })
export class AiReviewModule {}
