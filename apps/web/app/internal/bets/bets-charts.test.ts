import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { buildBetStats, type BetRecord } from "@bet-stats/domain/bets";

import { BetsCharts } from "./bets-charts";

const bet: BetRecord = { id: "3f0c9a52-8a1e-4a8e-9a3b-1f2d3c4b5a69", placedOn: "2026-12-01", selection: "", odds: "2.000", stake: "100.00", currency: "PLN", status: "WON", payout: null, closingOdds: null };

describe("BetsCharts", () => {
  it("keeps the scrollable months chart a named list reachable by keyboard", () => {
    const html = renderToStaticMarkup(createElement(BetsCharts, { stats: buildBetStats([bet]) }));
    expect(html).toContain(`<ol class="bets-months" aria-label="Итоги по месяцам" tabindex="0">`);
  });
});
