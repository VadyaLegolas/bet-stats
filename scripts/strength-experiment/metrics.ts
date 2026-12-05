// Proper scores, block bootstrap of paired differences and the declared pass criterion.
import { scoreCategoricalForecast, type ScoreMarket } from "@bet-stats/domain";

import type { Match } from "./dataset.ts";
import type { ModelId, Prediction } from "./walk-forward.ts";

export const BOOTSTRAP_SEED = 20_261_204;
export const BOOTSTRAP_RESAMPLES = 10_000;
export const MATERIALITY = 0.002;
export const DECIDING_BASELINES = ["base-rate", "v1", "v2"] as const;
export const MARKETS: readonly ScoreMarket[] = ["ONE_X_TWO", "OVER_UNDER_2_5", "BTTS"];

export interface Score { brier: number; logLoss: number }

const SELECTIONS = { ONE_X_TWO: ["HOME", "DRAW", "AWAY"], OVER_UNDER_2_5: ["OVER_2_5", "UNDER_2_5"], BTTS: ["YES", "NO"] } as const;

export function vectorOf(prediction: Prediction, market: ScoreMarket): readonly number[] {
  return market === "ONE_X_TWO" ? prediction.oneXTwo : market === "BTTS" ? prediction.btts : prediction.over25;
}

export function outcomeOf(match: Match, market: ScoreMarket): string {
  if (market === "ONE_X_TWO") return match.homeGoals > match.awayGoals ? "HOME" : match.homeGoals === match.awayGoals ? "DRAW" : "AWAY";
  if (market === "BTTS") return match.homeGoals > 0 && match.awayGoals > 0 ? "YES" : "NO";
  return match.homeGoals + match.awayGoals > 2 ? "OVER_2_5" : "UNDER_2_5";
}

export function scoreOf(prediction: Prediction, match: Match, market: ScoreMarket): Score {
  const raw = vectorOf(prediction, market).map((value) => Math.max(0, value));
  const total = raw.reduce((sum, value) => sum + value, 0);
  if (!(Math.abs(total - 1) < 1e-9)) throw new Error(`STRENGTH_INVALID_VECTOR: ${prediction.model} ${prediction.matchKey}`);
  const normalised = raw.map((value) => value / total);
  // The last class absorbs the rounding remainder so that the strict sum check of the product scorer holds.
  normalised[normalised.length - 1] = Math.max(0, 1 - normalised.slice(0, -1).reduce((sum, value) => sum + value, 0));
  const fact = scoreCategoricalForecast({
    settlementReceiptId: "experiment", forecastSnapshotId: "experiment", market, outcome: outcomeOf(match, market),
    probabilities: SELECTIONS[market].map((selection, index) => ({ selection, probability: normalised[index]! })),
  });
  return { brier: fact.brierScore, logLoss: fact.logLoss };
}

export function isoWeek(date: string): string {
  const day = new Date(`${date}T00:00:00.000Z`);
  const thursday = new Date(day.getTime() + (3 - ((day.getUTCDay() + 6) % 7)) * 86_400_000);
  const year = thursday.getUTCFullYear();
  const week = 1 + Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / (7 * 86_400_000));
  return `${year}-W${String(week).padStart(2, "0")}`;
}

function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Difference { mean: number; lower: number; upper: number; matches: number }

/** Mean paired difference with a 95% interval from resampling whole blocks. */
export function blockBootstrap(values: readonly { block: string; value: number }[], seed: number, resamples: number): Difference {
  if (values.length === 0) throw new Error("STRENGTH_NO_VALUES");
  const blocks = new Map<string, { sum: number; count: number }>();
  for (const entry of values) {
    const block = blocks.get(entry.block) ?? { sum: 0, count: 0 };
    block.sum += entry.value;
    block.count += 1;
    blocks.set(entry.block, block);
  }
  const ordered = [...blocks].sort(([left], [right]) => left.localeCompare(right)).map(([, block]) => block);
  const next = generator(seed);
  const means: number[] = [];
  for (let sample = 0; sample < resamples; sample += 1) {
    let sum = 0;
    let count = 0;
    for (let pick = 0; pick < ordered.length; pick += 1) {
      const block = ordered[Math.floor(next() * ordered.length)]!;
      sum += block.sum;
      count += block.count;
    }
    means.push(sum / count);
  }
  means.sort((left, right) => left - right);
  const quantile = (share: number) => means[Math.min(means.length - 1, Math.floor(share * means.length))]!;
  return { mean: values.reduce((total, entry) => total + entry.value, 0) / values.length, lower: quantile(0.025), upper: quantile(0.975), matches: values.length };
}

export function byModel(predictions: readonly Prediction[]): Map<ModelId, Map<string, Prediction>> {
  const models = new Map<ModelId, Map<string, Prediction>>();
  for (const prediction of predictions) {
    let entries = models.get(prediction.model);
    if (!entries) models.set(prediction.model, entries = new Map());
    if (entries.has(prediction.matchKey)) throw new Error(`STRENGTH_DUPLICATE_PREDICTION: ${prediction.model} ${prediction.matchKey}`);
    entries.set(prediction.matchKey, prediction);
  }
  const sets = [...models.values()];
  for (const entries of sets) {
    if (entries.size !== sets[0]!.size || [...entries.keys()].some((key) => !sets[0]!.has(key))) throw new Error("STRENGTH_MATCH_SETS_DIFFER");
  }
  return models;
}

export function pairedDifference(input: { left: ReadonlyMap<string, Prediction>; right: ReadonlyMap<string, Prediction>; outcomes: ReadonlyMap<string, Match>; market: ScoreMarket; metric: keyof Score; seed: number; resamples: number }): Difference {
  const values = [...input.left.keys()].sort().map((key) => {
    const match = input.outcomes.get(key);
    if (!match) throw new Error(`STRENGTH_MISSING_OUTCOME: ${key}`);
    const left = input.left.get(key)!;
    return { block: `${left.league}|${isoWeek(left.date)}`, value: scoreOf(left, match, input.market)[input.metric] - scoreOf(input.right.get(key)!, match, input.market)[input.metric] };
  });
  return blockBootstrap(values, input.seed, input.resamples);
}

export interface Condition { baseline: (typeof DECIDING_BASELINES)[number]; name: "ONE_X_TWO_BRIER" | "ONE_X_TWO_LOG_LOSS" | "OVER_UNDER_2_5_BRIER" | "BTTS_BRIER"; difference: Difference; met: boolean }
export interface Verdict { passed: boolean; conditions: Condition[] }

/** Differences are strength minus baseline: negative is better. */
export function conditionMet(name: Condition["name"], difference: Difference): boolean {
  if (name === "ONE_X_TWO_BRIER") return difference.mean <= -MATERIALITY && difference.upper < 0;
  if (name === "ONE_X_TWO_LOG_LOSS") return difference.mean < 0;
  return difference.mean <= MATERIALITY;
}

export function judge(input: { predictions: readonly Prediction[]; outcomes: ReadonlyMap<string, Match>; seed: number; resamples: number }): Verdict {
  const models = byModel(input.predictions);
  const strength = models.get("strength");
  if (!strength) throw new Error("STRENGTH_MISSING_MODEL: strength");
  const checks = [
    ["ONE_X_TWO_BRIER", "ONE_X_TWO", "brier"], ["ONE_X_TWO_LOG_LOSS", "ONE_X_TWO", "logLoss"],
    ["OVER_UNDER_2_5_BRIER", "OVER_UNDER_2_5", "brier"], ["BTTS_BRIER", "BTTS", "brier"],
  ] as const;
  const conditions = DECIDING_BASELINES.flatMap((baseline) => {
    const right = models.get(baseline);
    if (!right) throw new Error(`STRENGTH_MISSING_MODEL: ${baseline}`);
    return checks.map(([name, market, metric]): Condition => {
      const difference = pairedDifference({ left: strength, right, outcomes: input.outcomes, market, metric, seed: input.seed, resamples: input.resamples });
      return { baseline, name, difference, met: conditionMet(name, difference) };
    });
  });
  return { passed: conditions.every((condition) => condition.met), conditions };
}

export function meanScores(predictions: readonly Prediction[], outcomes: ReadonlyMap<string, Match>, market: ScoreMarket): Score & { matches: number } {
  const scores = predictions.map((prediction) => scoreOf(prediction, outcomes.get(prediction.matchKey)!, market));
  const mean = (pick: (score: Score) => number) => scores.reduce((sum, score) => sum + pick(score), 0) / scores.length;
  return { brier: mean((score) => score.brier), logLoss: mean((score) => score.logLoss), matches: scores.length };
}
