import { describe, expect, it } from "vitest";

import type { Match } from "../../scripts/strength-experiment/dataset.ts";
import { assertHoldoutAllowed, buildReport, openingMatches } from "../../scripts/strength-experiment/report.ts";
import { matchKey, type ModelId, type Prediction } from "../../scripts/strength-experiment/walk-forward.ts";

describe("holdout guard", () => {
  const ready = { parametersTracked: true, uncommitted: [], resultExists: false };

  it("allows a first run on committed parameters and code", () => {
    expect(() => assertHoldoutAllowed(ready)).not.toThrow();
  });

  it.each([
    ["a second run", { resultExists: true }, "STRENGTH_HOLDOUT_ALREADY_RUN"],
    ["parameters that were never committed", { parametersTracked: false }, "STRENGTH_PARAMETERS_NOT_COMMITTED"],
    ["changed parameters or code", { uncommitted: [" M scripts/strength-experiment/frozen-params.json"] }, "STRENGTH_UNCOMMITTED_CHANGES"],
  ])("refuses %s", (_name, change, code) => {
    expect(() => assertHoldoutAllowed({ ...ready, ...change })).toThrow(code);
  });
});

const matches: Match[] = Array.from({ length: 12 }, (_, index) => ({ league: "en.1", season: "2024-25", date: new Date(Date.UTC(2024, 7, 1 + index * 7)).toISOString().slice(0, 10), home: "a", away: "b", homeGoals: index % 3, awayGoals: 1 }));
const MODELS: ModelId[] = ["strength", "base-rate", "v1", "v2", "v1-full-history", "v2-full-history"];
const predictions: Prediction[] = MODELS.flatMap((model) => matches.map((match) => ({ matchKey: matchKey(match), league: match.league, season: match.season, date: match.date, model, oneXTwo: [0.4, 0.3, 0.3] as [number, number, number], over25: [0.5, 0.5] as [number, number], btts: [0.5, 0.5] as [number, number] })));

describe("holdout report", () => {
  const report = buildReport({ predictions, matches, excluded: [{ league: "en.1", season: "2024-25", date: "2025-05-01", home: "a", away: "b", reason: "NO_SCORE" }, { league: "en.1", season: "2019-20", date: "2020-05-01", home: "a", away: "b", reason: "CANCELLED" }], seasons: ["2024-25"], settings: { halfLifeDays: 180, ridge: 2 }, dataCommit: "data", manifestSha256: "manifest", codeCommit: "code", seed: 1, resamples: 100 });

  it("states the verdict honestly when a condition fails", () => {
    expect(report.data.verdict.passed).toBe(false);
    expect(report.markdown).toContain("не прошла");
    expect(report.markdown).not.toContain("**Вердикт: прошла");
  });

  it("carries every section the design asks for and marks the informational models", () => {
    for (const heading of ["## Критерий", "## Средние оценки", "## Все парные разности", "## Разбивки", "## Калибровка 1X2", "## Исключённые матчи", "первые пять туров", "v2-full-history (справочно)"]) expect(report.markdown).toContain(heading);
    expect(report.data.excluded).toHaveLength(1);
    expect(report.data.scores).toHaveLength(MODELS.length * 3);
    expect(report.data.differences.filter((entry) => !entry.deciding)).toHaveLength(2 * 3 * 2);
  });

  it("counts a match as opening while both clubs have played fewer than five", () => {
    expect(openingMatches(matches).size).toBe(5);
  });
});
