import { describe, expect, it } from "vitest";

import { parseSeason } from "../../scripts/market-check/data.ts";
import { closingLineValue, noVig, summarize } from "../../scripts/market-check/strategy.ts";

const HEAD = "Div,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG,AvgH,AvgD,AvgA,MaxH,MaxD,MaxA,Avg>2.5,Avg<2.5,Max>2.5,Max<2.5,AvgCH,AvgCD,AvgCA,AvgC>2.5,AvgC<2.5";

describe("parseSeason", () => {
  it("reads date, score and prices, and skips a match without a score", () => {
    const rows = parseSeason(`\uFEFF${HEAD}\r\nE0,17/08/2024,12:30,A,B,2,1,2.0,3.5,4.0,2.1,3.6,4.2,1.9,1.95,2.0,2.0,1.8,3.6,4.5,1.85,2.0\r\nE0,18/08/2024,12:30,C,D,,,2,3,4,2,3,4,2,2,2,2,2,3,4,2,2\r\n`, "en.1", "2024-25");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ date: "2024-08-17", home: "A", homeGoals: 2, pre: [2, 3.5, 4], best: [2.1, 3.6, 4.2], closeTotal: [1.85, 2] });
  });
});

describe("strategy accounting", () => {
  it("removes the bookmaker margin so the probabilities sum to one", () => {
    const fair = noVig([1.9, 1.9]);
    expect(fair).toEqual([0.5, 0.5]);
  });

  it("is positive when the price taken beats the fair closing price", () => {
    expect(closingLineValue(2.2, 0.5)).toBeCloseTo(0.1);
  });

  it("settles flat one-unit bets", () => {
    const summary = summarize([
      { block: "a", odds: 2.5, won: true, clv: 0.1 },
      { block: "b", odds: 3, won: false, clv: -0.1 },
    ]);
    expect(summary).toMatchObject({ bets: 2, wins: 1, profit: 0.5, roi: 0.25 });
    expect(summary.clv).toBeCloseTo(0);
  });

  it("reports no interval and no ratios for an empty set", () => {
    expect(summarize([])).toEqual({ bets: 0, wins: 0, profit: 0, roi: null, lower: null, upper: null, clv: null });
  });
});
