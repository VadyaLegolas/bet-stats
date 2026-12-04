// Chooses half-life and penalty on the tuning seasons only.
import type { Match } from "./dataset.ts";
import { meanScores } from "./metrics.ts";
import { matchKey, predictStrength, type Settings } from "./walk-forward.ts";

export const TUNING_SEASONS = ["2022-23", "2023-24"] as const;
export const HOLDOUT_SEASONS = ["2024-25", "2025-26"] as const;
export const HALF_LIVES = [90, 180, 365, 730] as const;
export const RIDGES = [0.5, 1, 2, 5, 10] as const;

export interface GridRow extends Settings { logLoss: number; brier: number; matches: number }

/** Drops every match from the holdout seasons before anything is computed. */
export function tuningMatches(matches: readonly Match[]): Match[] {
  const last = TUNING_SEASONS[TUNING_SEASONS.length - 1]!;
  return matches.filter((match) => match.season <= last);
}

/** Lowest mean 1X2 log loss; ties go to the larger penalty, then the longer half-life. */
export function chooseSettings(grid: readonly GridRow[]): GridRow {
  return [...grid].sort((left, right) => left.logLoss - right.logLoss || right.ridge - left.ridge || right.halfLifeDays - left.halfLifeDays)[0]!;
}

export function tune(all: readonly Match[], options: { halfLives?: readonly number[]; ridges?: readonly number[]; log?: (line: string) => void } = {}): { chosen: Settings; grid: GridRow[] } {
  const matches = tuningMatches(all);
  const outcomes = new Map(matches.map((match) => [matchKey(match), match]));
  const grid: GridRow[] = [];
  for (const halfLifeDays of options.halfLives ?? HALF_LIVES) {
    for (const ridge of options.ridges ?? RIDGES) {
      const predictions = predictStrength({ matches, seasons: TUNING_SEASONS, settings: { halfLifeDays, ridge } });
      const score = meanScores(predictions, outcomes, "ONE_X_TWO");
      grid.push({ halfLifeDays, ridge, logLoss: score.logLoss, brier: score.brier, matches: score.matches });
      options.log?.(`half-life ${halfLifeDays}, ridge ${ridge}: log loss ${score.logLoss.toFixed(5)}, brier ${score.brier.toFixed(5)}`);
    }
  }
  const best = chooseSettings(grid);
  return { chosen: { halfLifeDays: best.halfLifeDays, ridge: best.ridge }, grid };
}
