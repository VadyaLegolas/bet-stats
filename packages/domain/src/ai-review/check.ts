/**
 * Сверка сохранённого прогноза с итогом матча. Отдельный файл: правила расчёта рынков нужны только серверу
 * и не должны попадать в клиентскую часть, которая импортирует `./ai-review`.
 */
import { calibrationOutcomeIndex } from "../calibration/outcome.js";
import { SCORE_CLASS_ORDER, type ScoreMarket } from "../evaluation/scoring.js";
import type { AhResult } from "../markets/asian-handicap.js";
import type { MarketId } from "../markets/registry.js";
import { settleExtendedMarket } from "../markets/settlement.js";

import type { ReviewCandidate, ReviewCheck, ReviewScore, ReviewVerdict } from "./index.js";

export interface ReviewFinalResult {
  readonly status: string;
  readonly homeGoals: number | null;
  readonly awayGoals: number | null;
}

const VOID_STATUSES = ["ABANDONED", "CANCELLED", "VOID"];
const EXTENDED: Readonly<Record<AhResult, ReviewVerdict>> = { WIN: "HIT", HALF_WIN: "HALF_HIT", PUSH: "PUSH", HALF_LOSS: "HALF_MISS", LOSS: "MISS" };

function verdictFor(market: string, selection: string, homeGoals: number, awayGoals: number): ReviewVerdict {
  if (Object.hasOwn(SCORE_CLASS_ORDER, market)) {
    const classes: readonly string[] = SCORE_CLASS_ORDER[market as ScoreMarket];
    if (!classes.includes(selection)) return "UNKNOWN";
    return classes[calibrationOutcomeIndex(market as ScoreMarket, homeGoals, awayGoals)] === selection ? "HIT" : "MISS";
  }
  try {
    return EXTENDED[settleExtendedMarket({ market: market as MarketId, selection, homeGoals, awayGoals }).result];
  } catch {
    return "UNKNOWN";
  }
}

export function checkPrediction(market: string, selection: string, result: ReviewFinalResult | null): ReviewCheck {
  if (result && VOID_STATUSES.includes(result.status)) return { verdict: "VOID", score: null };
  if (!result || result.status !== "FINISHED" || result.homeGoals === null || result.awayGoals === null) return { verdict: "PENDING", score: null };
  return { verdict: verdictFor(market, selection, result.homeGoals, result.awayGoals), score: `${result.homeGoals}:${result.awayGoals}` };
}

/** Разборы идут от старых к новым: у повторённого прогноза берётся первая оценка. Половинные исходы и возвраты не считаются. */
export function scoreReviews(reviews: readonly (readonly ReviewCandidate[])[], results: ReadonlyMap<string, ReviewFinalResult>): ReviewScore {
  const seen = new Set<string>();
  let decided = 0, hit = 0, expected = 0, pending = 0;
  for (const candidate of reviews.flat()) {
    const id = JSON.stringify([candidate.fixtureId, candidate.market, candidate.selection]);
    if (seen.has(id)) continue;
    seen.add(id);
    const { verdict } = checkPrediction(candidate.market, candidate.selection, results.get(candidate.fixtureId) ?? null);
    if (verdict === "PENDING") pending += 1;
    if (verdict !== "HIT" && verdict !== "MISS") continue;
    decided += 1;
    expected += candidate.probability;
    if (verdict === "HIT") hit += 1;
  }
  return { decided, hit, expected, pending };
}
