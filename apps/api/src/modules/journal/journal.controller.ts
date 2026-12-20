import { Controller, Get, Post, Query, Res, UseGuards } from "@nestjs/common";

import { PRIVATE_NO_STORE } from "../eligibility/eligibility.controller.js";
import { OperatorGuard } from "../reconciliation/operator.guard.js";
import { JournalService } from "./journal.service.js";

type HttpResponse = { status(code: number): HttpResponse; setHeader(name: string, value: string): void; json(value: unknown): unknown; send(value: string): unknown };

function sendCsv(response: HttpResponse, filename: string, body: string): unknown {
  response.setHeader("Cache-Control", PRIVATE_NO_STORE);
  response.setHeader("Content-Type", "text/csv; charset=utf-8");
  response.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  return response.status(200).send(body);
}

/**
 * Operator-only journal of simulated trades (JRN-01, JRN-04). The class-level OperatorGuard fails closed with 404.
 * A write takes its parameters from the query, which the gateway signature covers; the request body is never read (D-01).
 */
@Controller("internal/journal")
@UseGuards(OperatorGuard)
export class JournalController {
  constructor(private readonly journal: JournalService) {}

  @Get()
  async read(@Query() query: Record<string, unknown>, @Res() response: HttpResponse): Promise<unknown> {
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    return response.status(200).json(await this.journal.read(query));
  }

  @Get("export/trades")
  async exportTrades(@Res() response: HttpResponse): Promise<unknown> {
    return sendCsv(response, "journal.csv", await this.journal.exportTrades());
  }

  @Get("export/forecasts")
  async exportForecasts(@Res() response: HttpResponse): Promise<unknown> {
    return sendCsv(response, "forecasts.csv", await this.journal.exportForecasts());
  }

  @Post("trades")
  async record(@Query() query: Record<string, unknown>, @Res() response: HttpResponse): Promise<unknown> {
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    const result = await this.journal.record(query);
    return response.status(result.created ? 201 : 200).json(result);
  }
}
