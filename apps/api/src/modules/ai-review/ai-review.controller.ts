import { Controller, Get, Post, Query, Res, UseGuards } from "@nestjs/common";

import { PRIVATE_NO_STORE } from "../eligibility/eligibility.controller.js";
import { OperatorGuard } from "../reconciliation/operator.guard.js";
import { AiReviewService } from "./ai-review.service.js";

type HttpResponse = { status(code: number): HttpResponse; setHeader(name: string, value: string): void; json(value: unknown): unknown };

/** Owner-only: every request spends the free model allowance. A start takes its parameters from the signed query. */
@Controller("internal/ai-review")
@UseGuards(OperatorGuard)
export class AiReviewController {
  constructor(private readonly reviews: AiReviewService) {}

  @Get()
  async read(@Res() response: HttpResponse): Promise<unknown> {
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    return response.status(200).json(await this.reviews.list());
  }

  @Get("models")
  async models(@Res() response: HttpResponse): Promise<unknown> {
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    return response.status(200).json(await this.reviews.freeModels());
  }

  @Post()
  async start(@Query() query: Record<string, unknown>, @Res() response: HttpResponse): Promise<unknown> {
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    return response.status(202).json(await this.reviews.start(query));
  }
}
