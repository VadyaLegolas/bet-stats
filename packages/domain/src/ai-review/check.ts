/**
 * Сверка сохранённого прогноза с итогом матча. Отдельный файл: правила расчёта рынков нужны только серверу
 * и не должны попадать в клиентскую часть, которая импортирует `./ai-review`.
 */
import { calibrationOutcomeIndex } from "../calibration/outcome.js";
import { SCORE_CLASS_ORDER, type ScoreMarket } from "../evaluation/scoring.js";
import type { AhResult } from "../markets/asian-handicap.js";
import type { MarketId } from "../markets/registry.js";
import { settleExtendedMarket } from "../markets/settlement.js";

import type { ReviewCheck, ReviewVerdict } from "./index.js";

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
