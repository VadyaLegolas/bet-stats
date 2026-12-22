import { Controller, Get, Header, Post, Query, Res, UseGuards } from "@nestjs/common";

import { PRIVATE_NO_STORE } from "../eligibility/eligibility.controller.js";
import { OperatorGuard } from "../reconciliation/operator.guard.js";
import { SettingsService } from "./settings.service.js";

type HttpResponse = { status(code: number): HttpResponse; setHeader(name: string, value: string): void; json(value: unknown): unknown };

/** Owner-only settings. A write takes its parameters from the query, which the gateway signature covers. */
@Controller("internal/settings")
@UseGuards(OperatorGuard)
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  async read(@Res() response: HttpResponse): Promise<unknown> {
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    return response.status(200).json(await this.settings.read());
  }

  @Post()
  async write(@Query() query: Record<string, unknown>, @Res() response: HttpResponse): Promise<unknown> {
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    await this.settings.write(query);
    return response.status(200).json(await this.settings.read());
  }
}

/** The one setting every page needs. It says nothing private, so it is readable without the operator credential. */
@Controller("display-settings")
export class DisplaySettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async read(): Promise<{ timeZone: string }> {
    return { timeZone: await this.settings.timeZone() };
  }
}
