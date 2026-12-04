import { describe, expect, it } from "vitest";

import { predictBaseRate, predictProductModels } from "../../scripts/strength-experiment/baselines.ts";
import type { Match } from "../../scripts/strength-experiment/dataset.ts";
import { byModel } from "../../scripts/strength-experiment/metrics.ts";
import { chooseSettings, tune, tuningMatches } from "../../scripts/strength-experiment/tune.ts";
import { predictStrength } from "../../scripts/strength-experiment/walk-forward.ts";

const day = (start: string, offset: number) => new Date(Date.parse(`${start}T00:00:00.000Z`) + offset * 86_400_000).toISOString().slice(0, 10);

function season(label: string, start: string, clubs: readonly string[], seed: number): Match[] {
  const matches: Match[] = [];
  let state = seed;
  const goals = () => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor((state / 2147483648) * 4); };
  let offset = 0;
  for (const home of clubs) for (const away of clubs) {
    if (home === away) continue;
    matches.push({ league: "en.1", season: label, date: day(start, offset), home, away, homeGoals: goals(), awayGoals: goals() });
    offset += 3;
  }
  return matches;
}

const matches = [
  ...season("2021-22", "2021-08-01", ["a", "b", "c", "d"], 1),
  ...season("2022-23", "2022-08-01", ["a", "b", "c", "e"], 2),
  ...season("2023-24", "2023-08-01", ["a", "b", "e", "f"], 3),
  ...season("2024-25", "2024-08-01", ["a", "b", "e", "f"], 4),
];
const SEASONS = ["2023-24"];
const settings = { halfLifeDays: 365, ridge: 2 };
const everything = (all: readonly Match[]) => [
  ...predictStrength({ matches: all, seasons: SEASONS, settings }),
  ...predictBaseRate(all, SEASONS),
  ...predictProductModels({ matches: all, seasons: SEASONS, warmUp: ["2022-23"], fullHistory: false }),
  ...predictProductModels({ matches: all, seasons: SEASONS, warmUp: ["2022-23"], fullHistory: true }),
];

describe("walk-forward replay", () => {
  const base = everything(matches);

  it("scores every model on the same matches with probabilities that sum to one", () => {
    const models = byModel(base);
    expect([...models.keys()].sort()).toEqual(["base-rate", "strength", "v1", "v1-full-history", "v2", "v2-full-history"]);
    expect(models.get("strength")!.size).toBe(12);
    for (const prediction of base) for (const vector of [prediction.oneXTwo, prediction.over25, prediction.btts]) {
      expect(vector.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 9);
      expect(Math.min(...vector)).toBeGreaterThanOrEqual(0);
    }
  });

  it("never lets a result of a date or later reach the forecasts of that date, for any model", () => {
    const boundary = matches.filter((match) => match.season === "2023-24")[6]!.date;
    const tampered = matches.map((match) => match.date >= boundary ? { ...match, homeGoals: 7 - match.homeGoals, awayGoals: match.awayGoals + 5 } : match);
    const until = (all: ReturnType<typeof everything>) => all.filter((prediction) => prediction.date <= boundary);
    expect(until(base).length).toBeGreaterThan(0);
    expect(until(everything(tampered))).toEqual(until(base));
  });

  it("gives the same numbers on a second run", () => {
    expect(everything(matches)).toEqual(base);
  });
});

describe("tuning", () => {
  it("drops the holdout seasons before computing anything", () => {
    expect([...new Set(tuningMatches(matches).map((match) => match.season))]).toEqual(["2021-22", "2022-23", "2023-24"]);
    const options = { halfLives: [365], ridges: [2] };
    const tampered = matches.map((match) => match.season === "2024-25" ? { ...match, homeGoals: 9 } : match);
    expect(tune(tampered, options)).toEqual(tune(matches, options));
    expect(tune(matches, options).grid[0]!.matches).toBe(24);
  });

  it("prefers the lowest log loss, then the larger penalty, then the longer half-life", () => {
    const row = (halfLifeDays: number, ridge: number, logLoss: number) => ({ halfLifeDays, ridge, logLoss, brier: 0, matches: 1 });
    expect(chooseSettings([row(90, 1, 1), row(180, 1, 0.9)])).toMatchObject({ halfLifeDays: 180 });
    expect(chooseSettings([row(90, 1, 0.9), row(90, 5, 0.9)])).toMatchObject({ ridge: 5 });
    expect(chooseSettings([row(90, 5, 0.9), row(730, 5, 0.9)])).toMatchObject({ halfLifeDays: 730 });
  });
});
