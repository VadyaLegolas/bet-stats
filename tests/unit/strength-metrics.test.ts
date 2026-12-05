import { describe, expect, it } from "vitest";

import type { Match } from "../../scripts/strength-experiment/dataset.ts";
import { blockBootstrap, byModel, conditionMet, isoWeek, judge, scoreOf } from "../../scripts/strength-experiment/metrics.ts";
import { matchKey, type ModelId, type Prediction } from "../../scripts/strength-experiment/walk-forward.ts";

const matches: Match[] = Array.from({ length: 40 }, (_, index) => ({ league: "en.1", season: "2024-25", date: new Date(Date.UTC(2024, 7, 1 + index * 4)).toISOString().slice(0, 10), home: `h${index}`, away: `a${index}`, homeGoals: 3, awayGoals: 0 }));
const outcomes = new Map(matches.map((match) => [matchKey(match), match]));
const predictions = (model: ModelId, home: number): Prediction[] => matches.map((match) => ({ matchKey: matchKey(match), league: match.league, season: match.season, date: match.date, model, oneXTwo: [home, (1 - home) / 2, (1 - home) / 2], over25: [home, 1 - home], btts: [1 - home, home] }));

describe("scoring", () => {
  it("uses the product Brier and log loss", () => {
    const score = scoreOf(predictions("strength", 0.6)[0]!, matches[0]!, "ONE_X_TWO");
    expect(score.brier).toBeCloseTo(0.16 + 0.04 + 0.04, 12);
    expect(score.logLoss).toBeCloseTo(-Math.log(0.6), 12);
  });

  it("refuses a vector that does not sum to one", () => {
    expect(() => scoreOf({ ...predictions("strength", 0.6)[0]!, oneXTwo: [0.6, 0.6, 0.1] }, matches[0]!, "ONE_X_TWO")).toThrow("STRENGTH_INVALID_VECTOR");
  });

  it("refuses models that were scored on different matches", () => {
    expect(() => byModel([...predictions("strength", 0.6), ...predictions("v1", 0.5).slice(1)])).toThrow("STRENGTH_MATCH_SETS_DIFFER");
  });
});

describe("block bootstrap", () => {
  const values = Array.from({ length: 60 }, (_, index) => ({ block: `b${index % 12}`, value: (index % 7) - 3 }));

  it("is reproducible and brackets the mean", () => {
    const first = blockBootstrap(values, 1, 500);
    expect(blockBootstrap([...values].reverse(), 1, 500)).toEqual(first);
    expect(first.lower).toBeLessThanOrEqual(first.mean);
    expect(first.upper).toBeGreaterThanOrEqual(first.mean);
  });

  it("names ISO weeks across the year boundary", () => {
    expect(isoWeek("2024-12-30")).toBe("2025-W01");
    expect(isoWeek("2027-01-01")).toBe("2026-W53");
  });
});

describe("pass criterion", () => {
  const difference = (mean: number, upper = mean) => ({ mean, upper, lower: mean, matches: 1 });

  it.each([
    ["ONE_X_TWO_BRIER", -0.0021, -0.0001, true], ["ONE_X_TWO_BRIER", -0.0019, -0.0001, false], ["ONE_X_TWO_BRIER", -0.01, 0.0001, false],
    ["ONE_X_TWO_LOG_LOSS", -0.00001, 0.1, true], ["ONE_X_TWO_LOG_LOSS", 0, 0, false],
    ["OVER_UNDER_2_5_BRIER", 0.0019, 1, true], ["OVER_UNDER_2_5_BRIER", 0.0021, 1, false],
    ["BTTS_BRIER", -0.5, 0, true], ["BTTS_BRIER", 0.0021, 1, false],
  ] as const)("%s with mean %f and upper %f is %s", (name, mean, upper, met) => {
    expect(conditionMet(name, difference(mean, upper))).toBe(met);
  });

  const run = (strength: number) => judge({ predictions: [...predictions("strength", strength), ...predictions("base-rate", 0.5), ...predictions("v1", 0.5), ...predictions("v2", 0.5), ...predictions("v1-full-history", 0.99)], outcomes, seed: 1, resamples: 200 });

  it("passes only when every condition holds against every deciding baseline", () => {
    const better = run(0.8);
    expect(better.conditions).toHaveLength(12);
    expect(better.passed).toBe(true);
    expect(run(0.5).passed).toBe(false);
  });

  it("requires all three deciding baselines", () => {
    expect(() => judge({ predictions: predictions("strength", 0.8), outcomes, seed: 1, resamples: 10 })).toThrow("STRENGTH_MISSING_MODEL");
  });
});
