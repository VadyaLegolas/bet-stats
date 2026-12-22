import { describe, expect, it } from "vitest";

import type { BetRecord } from "@bet-stats/domain/bets";

import { closingText, expectedPayout, filterByPeriod, formatMoney, formatOdds, todayIn, toCsv } from "./bets-model";

const bet = (patch: Partial<BetRecord>): BetRecord => ({
  id: "a", placedOn: "2026-12-13", selection: "", odds: "2.500", stake: "100.00", currency: "PLN", status: "PENDING", payout: null, closingOdds: null, ...patch,
});

describe("bets model", () => {
  it("formats money and odds", () => {
    expect(formatMoney("1234567.50", { signed: true })).toBe("+1 234 567,50 zł");
    expect(formatMoney("-100.00")).toBe("−100,00 zł");
    expect(formatMoney("0.00", { signed: true })).toBe("0,00 zł");
    expect(formatOdds("2.500")).toBe("2,50");
    expect(formatOdds("1.857")).toBe("1,857");
  });

  it("uses the Warsaw calendar day", () => {
    expect(todayIn("Europe/Warsaw", new Date("2026-12-12T23:30:00Z"))).toBe("2026-12-13");
  });

  it("suggests stake times odds, cut to grosze", () => {
    expect(expectedPayout("10.01", "1.857")).toBe("18.58");
  });

  it("filters by period", () => {
    const bets = [bet({ id: "new" }), bet({ id: "edge", placedOn: "2026-11-14" }), bet({ id: "old", placedOn: "2026-11-13" }), bet({ id: "last-year", placedOn: "2025-12-31" })];
    const ids = (period: Parameters<typeof filterByPeriod>[1]) => filterByPeriod(bets, period, "2026-12-13").map((entry) => entry.id);
    expect(ids("30d")).toEqual(["new", "edge"]);
    expect(ids("month")).toEqual(["new"]);
    expect(ids("year")).toEqual(["new", "edge", "old"]);
    expect(ids("all")).toHaveLength(4);
  });

  it("writes a cash out with the returned amount and the difference", () => {
    const csv = toCsv([bet({ status: "CASHOUT", payout: "60.00" })]);
    expect(csv).toContain("2026-12-13;;2,500;100,00;Cash out;60,00;-40,00;PLN;;");
  });

  it("compares the odds with the last ones", () => {
    expect(closingText(bet({}))).toBeNull();
    expect(closingText(bet({ closingOdds: "2.300" }))).toBe("Последний коэффициент 2,30: ваш выше на 8,7 %");
    expect(closingText(bet({ closingOdds: "2.800" }))).toBe("Последний коэффициент 2,80: ваш ниже на 10,7 %");
    expect(closingText(bet({ closingOdds: "2.500" }))).toBe("Последний коэффициент 2,50: такой же, как ваш");
    expect(toCsv([bet({ closingOdds: "2.800" })])).toContain("PLN;2,800;-10,7");
  });

  it("writes a CSV that Excel cannot run as a formula", () => {
    const csv = toCsv([bet({ selection: '=HYPERLINK("x");y', status: "LOST" })]);
    expect(csv.startsWith("﻿Дата;На что;")).toBe(true);
    expect(csv).toContain('2026-12-13;"\'=HYPERLINK(""x"");y";2,500;100,00;Проиграла;;-100,00;PLN;;');
  });
});
