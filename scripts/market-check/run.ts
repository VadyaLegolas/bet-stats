// Offline check of the product model V2 and of the value rule against bookmaker prices.
// Usage: pnpm model:market   (after node scripts/market-check/fetch.ts)
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { decideValue, normalizeOddsBook, VALUE_POLICY } from "@bet-stats/domain";

import { predictBaseRate, predictProductModels } from "../strength-experiment/baselines.ts";
import { blockBootstrap, BOOTSTRAP_RESAMPLES, BOOTSTRAP_SEED, isoWeek, MARKETS, outcomeOf, scoreOf } from "../strength-experiment/metrics.ts";
import { matchKey, type Prediction } from "../strength-experiment/walk-forward.ts";
import { loadMatches, type PricedMatch } from "./data.ts";
import { closingLineValue, noVig, summarize, type Bet, type Summary } from "./strategy.ts";

const EVALUATED = ["2024-25", "2025-26"];
const WARM_UP = ["2023-24"];
/** The threshold of the large-edge warning on the site. */
const LARGE_EDGE = 0.1;

const SELECTIONS = {
  ONE_X_TWO: ["HOME", "DRAW", "AWAY"],
  OVER_UNDER_2_5: ["OVER_2_5", "UNDER_2_5"],
} as const;
type Market = keyof typeof SELECTIONS;
const PRICE_SETS = {
  average: { ONE_X_TWO: (match: PricedMatch) => match.pre, OVER_UNDER_2_5: (match: PricedMatch) => match.preTotal },
  best: { ONE_X_TWO: (match: PricedMatch) => match.best, OVER_UNDER_2_5: (match: PricedMatch) => match.bestTotal },
};
const CLOSING = { ONE_X_TWO: (match: PricedMatch) => match.close, OVER_UNDER_2_5: (match: PricedMatch) => match.closeTotal };

type Candidate = Bet & { market: Market; league: string; season: string; edge: number };

const matches = loadMatches();
const byKey = new Map(matches.map((match) => [matchKey(match), match]));
const candidates: Record<keyof typeof PRICE_SETS, Candidate[]> = { average: [], best: [] };
const outcomes = new Map<string, number>();

const predictions = predictProductModels({
  matches, seasons: EVALUATED, warmUp: WARM_UP, fullHistory: false,
  onDraft: (played, _model, draft) => {
    const match = byKey.get(matchKey(played))!;
    for (const set of Object.keys(PRICE_SETS) as (keyof typeof PRICE_SETS)[]) {
      for (const market of Object.keys(SELECTIONS) as Market[]) {
        const prices = PRICE_SETS[set][market](match);
        if (!prices) continue;
        const odds = normalizeOddsBook({
          fixtureId: draft.fixtureId, oddsSnapshotId: "replay", market, sourceLabel: set, capturedAt: `${match.date}T00:00:00.000Z`,
          selections: SELECTIONS[market].map((selection, index) => ({ selection, decimalOdds: String(prices[index]) })),
        });
        const closing = CLOSING[market](match);
        const fair = closing ? noVig(closing) : null;
        SELECTIONS[market].forEach((selection, index) => {
          const decision = decideValue({ selection, forecast: draft, odds });
          if (set === "average") outcomes.set(decision.outcome, (outcomes.get(decision.outcome) ?? 0) + 1);
          if (decision.outcome !== "VALUE_CANDIDATE") return;
          candidates[set].push({
            market, league: match.league, season: match.season, edge: Number(decision.edge),
            block: `${match.league}|${isoWeek(match.date)}`, odds: prices[index]!, won: outcomeOf(match, market) === selection,
            clv: fair ? closingLineValue(prices[index]!, fair[index]!) : null,
          });
        });
      }
    }
  },
});

const evaluated = matches.filter((match) => EVALUATED.includes(match.season) && match.close && match.closeTotal && match.pre && match.preTotal);
const marketPrediction = (match: PricedMatch, prices: readonly number[], total: readonly number[]): Prediction => {
  const [home, draw, away] = noVig(prices) as [number, number, number];
  const [over, under] = noVig(total) as [number, number];
  return { matchKey: matchKey(match), league: match.league, season: match.season, date: match.date, model: "base-rate", oneXTwo: [home, draw, away], over25: [over, under], btts: [0.5, 0.5] };
};
const indexed = (list: readonly Prediction[]) => new Map(list.map((prediction) => [prediction.matchKey, prediction]));
const models: Record<string, Map<string, Prediction>> = {
  "Приложение (V2)": indexed(predictions.filter((prediction) => prediction.model === "v2")),
  "Букмекеры до матча": indexed(evaluated.map((match) => marketPrediction(match, match.pre!, match.preTotal!))),
  "Букмекеры при закрытии": indexed(evaluated.map((match) => marketPrediction(match, match.close!, match.closeTotal!))),
  "Средние частоты лиги": indexed(predictBaseRate(matches, EVALUATED)),
};

const LABELS = { ONE_X_TWO: "1X2", OVER_UNDER_2_5: "Тотал 2.5", BTTS: "Обе забьют" } as const;
const PRICED = MARKETS.filter((market) => market !== "BTTS") as Market[];
const fixed = (value: number) => value.toFixed(5);
const accuracy = Object.entries(models).flatMap(([name, predicted]) => PRICED.map((market) => {
  const scores = evaluated.map((match) => scoreOf(predicted.get(matchKey(match))!, match, market));
  const mean = (pick: "brier" | "logLoss") => scores.reduce((sum, score) => sum + score[pick], 0) / scores.length;
  return `| ${name} | ${LABELS[market]} | ${fixed(mean("brier"))} | ${fixed(mean("logLoss"))} |`;
}));
const gaps = PRICED.map((market) => {
  const difference = blockBootstrap(evaluated.map((match) => ({
    block: `${match.league}|${isoWeek(match.date)}`,
    value: scoreOf(models["Приложение (V2)"]!.get(matchKey(match))!, match, market).brier - scoreOf(models["Букмекеры при закрытии"]!.get(matchKey(match))!, match, market).brier,
  })), BOOTSTRAP_SEED, BOOTSTRAP_RESAMPLES);
  return `| ${LABELS[market]} | ${fixed(difference.mean)} | ${fixed(difference.lower)} … ${fixed(difference.upper)} |`;
});

const percent = (value: number | null) => value === null ? "—" : `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;
const row = (name: string, summary: Summary) => `| ${name} | ${summary.bets} | ${summary.bets === 0 ? "—" : percent(summary.wins / summary.bets).slice(1)} | ${percent(summary.roi)} | ${percent(summary.lower)} … ${percent(summary.upper)} | ${percent(summary.clv)} |`;
const TABLE = ["| Выборка | Ставок | Сыграло | ROI | 95% интервал ROI | CLV |", "|---|---|---|---|---|---|"];
const groups = (list: readonly Candidate[]) => [
  ["Все кандидаты", list],
  ...PRICED.map((market) => [`Рынок: ${LABELS[market]}`, list.filter((bet) => bet.market === market)] as const),
  ["Перевес меньше 10 п.п.", list.filter((bet) => bet.edge < LARGE_EDGE)],
  ["Перевес 10 п.п. и больше", list.filter((bet) => bet.edge >= LARGE_EDGE)],
  ...EVALUATED.map((season) => [`Сезон ${season}`, list.filter((bet) => bet.season === season)] as const),
  ...["en.1", "es.1", "de.1", "it.1", "fr.1"].map((league) => [`Лига ${league}`, list.filter((bet) => bet.league === league)] as const),
] as const;

const all = summarize(candidates.average);
const verdict = all.upper !== null && all.upper < 0 ? "Стратегия value по правилу сайта **убыточна** на этих сезонах: весь 95% интервал ROI ниже нуля."
  : all.lower !== null && all.lower > 0 ? "Стратегия value по правилу сайта была прибыльной на этих сезонах: весь 95% интервал ROI выше нуля."
    : "Преимущество стратегии value **не доказано**: 95% интервал ROI накрывает ноль.";

const report = `# Модель приложения против букмекеров

${verdict}

Это проверка на прошлом, а не обещание результата. Ставок на сайте нет.

## Что считалось

- Сезоны оценки: ${EVALUATED.join(", ")}; разогрев: ${WARM_UP.join(", ")}. Матчей с ценами: ${evaluated.length}, пять топ-лиг.
- Коэффициенты: football-data.co.uk (средние и лучшие по букмекерам, до матча и при закрытии). «Обе забьют» там нет и не проверялось.
- Модель: V2 приложения, воспроизведённая тем же кодом. Прогноз даты D видит только матчи до D; доказательства, как в прогоне фазы 17, берутся из текущего сезона.
- Правило: ${VALUE_POLICY.version} (перевес от ${VALUE_POLICY.thresholds.minimumEdge}, ожидаемая выгода от ${VALUE_POLICY.thresholds.minimumExpectedValue}, уверенность от ${VALUE_POLICY.thresholds.minimumConfidence}). Одна ставка в 1 юнит на каждого кандидата.
- Исходы сравнения по средним ценам: ${[...outcomes].map(([key, count]) => `${key} ${count}`).join(", ")}.

## Точность вероятностей (меньше лучше)

| Прогноз | Рынок | Brier | Log loss |
|---|---|---|---|
${accuracy.join("\n")}

Разность Brier «приложение минус букмекеры при закрытии» (положительная значит, что приложение хуже):

| Рынок | Разность | 95% интервал |
|---|---|---|
${gaps.join("\n")}

## Ставки по средней цене рынка

${TABLE.join("\n")}
${groups(candidates.average).map(([name, list]) => row(name, summarize(list))).join("\n")}

## Ставки по лучшей цене (верхняя граница: всегда лучший букмекер)

${TABLE.join("\n")}
${groups(candidates.best).map(([name, list]) => row(name, summarize(list))).join("\n")}

CLV: ожидаемая выгода взятой цены по вероятности закрытия без маржи. Отрицательный CLV значит, что цена, по которой модель видела выгоду, была хуже итоговой оценки рынка.
`;

const target = join(import.meta.dirname, "..", "..", "docs", "model-experiments", "2026-market-check.md");
writeFileSync(target, report);
console.log(report);
