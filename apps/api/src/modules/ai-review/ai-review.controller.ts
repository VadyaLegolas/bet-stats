import { Controller, Delete, Get, Param, Post, Query, Res, UseGuards } from "@nestjs/common";

import { PRIVATE_NO_STORE } from "../eligibility/eligibility.controller.js";
import { OperatorGuard } from "../reconciliation/operator.guard.js";
import { AiReviewService } from "./ai-review.service.js";
import { ReviewResultsLoader } from "./review-results-loader.js";

type HttpResponse = { status(code: number): HttpResponse; setHeader(name: string, value: string): void; json(value: unknown): unknown };

/** Owner-only: every request spends the free model allowance. A start takes its parameters from the signed query. */
@Controller("internal/ai-review")
@UseGuards(OperatorGuard)
export class AiReviewController {
  constructor(private readonly reviews: AiReviewService, private readonly resultsLoader: ReviewResultsLoader) {}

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

  @Get("score")
  async score(@Res() response: HttpResponse): Promise<unknown> {
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    return response.status(200).json(await this.reviews.score());
  }

  @Get(":id/check")
  async check(@Param("id") id: string, @Res() response: HttpResponse): Promise<unknown> {
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    return response.status(200).json(await this.reviews.check(id));
  }

  @Post(":id/results")
  async loadResults(@Param("id") id: string, @Res() response: HttpResponse): Promise<unknown> {
    const candidates = await this.reviews.resultCandidates(id);
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    return response.status(202).json(this.resultsLoader.start(id, candidates));
  }

  @Get(":id/results")
  async resultsStatus(@Param("id") id: string, @Res() response: HttpResponse): Promise<unknown> {
    await this.reviews.resultCandidates(id);
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    return response.status(200).json(this.resultsLoader.status(id));
  }

  @Delete(":id")
  async remove(@Param("id") id: string, @Res() response: HttpResponse): Promise<unknown> {
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    return response.status(200).json(await this.reviews.remove(id));
  }

  @Delete(":id/picks/:key")
  async removePick(@Param("id") id: string, @Param("key") key: string, @Res() response: HttpResponse): Promise<unknown> {
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    return response.status(200).json(await this.reviews.removePick(id, key));
  }

  @Post()
  async start(@Query() query: Record<string, unknown>, @Res() response: HttpResponse): Promise<unknown> {
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    return response.status(202).json(await this.reviews.start(query));
  }
}
