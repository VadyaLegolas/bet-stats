import { Controller, Get, Post, Query, Res, UseGuards } from "@nestjs/common";

import { PRIVATE_NO_STORE } from "../eligibility/eligibility.controller.js";
import { OperatorGuard } from "../reconciliation/operator.guard.js";
import { BetsService } from "./bets.service.js";

type HttpResponse = { status(code: number): HttpResponse; setHeader(name: string, value: string): void; json(value: unknown): unknown };

/**
 * Owner-only history of real bets. The class-level OperatorGuard fails closed with 404. A write takes its parameters
 * from the query, which the gateway signature covers; the request body is never read.
 */
@Controller("internal/bets")
@UseGuards(OperatorGuard)
export class BetsController {
  constructor(private readonly bets: BetsService) {}

  @Get()
  async read(@Res() response: HttpResponse): Promise<unknown> {
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    return response.status(200).json(await this.bets.list());
  }

  @Post()
  async write(@Query() query: Record<string, unknown>, @Res() response: HttpResponse): Promise<unknown> {
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    await this.bets.write(query);
    return response.status(200).json(await this.bets.list());
  }
}
