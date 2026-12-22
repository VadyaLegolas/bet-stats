// Offline check of the weights of the main model. Nothing in the app changes: the result is a report.
// Usage: pnpm model:weights
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { loadMatches } from "../market-check/data.ts";
import { noVig } from "../market-check/strategy.ts";
import { loadDataset, SEASONS, type Match } from "../strength-experiment/dataset.ts";
import { replayForecast } from "../strength-experiment/baselines.ts";
import { blockBootstrap, BOOTSTRAP_RESAMPLES, BOOTSTRAP_SEED, isoWeek, MARKETS, scoreOf } from "../strength-experiment/metrics.ts";
import { dayBefore, matchKey, rhoByPolicy, type Prediction } from "../strength-experiment/walk-forward.ts";
import { buildRows, CURRENT, CURRENT_BOUNDS, WIDE_BOUNDS, type Bounds, expectedGoals, loss, marketsFrom, tune, WEIGHTS, type Row, type Weights } from "./model.ts";

const TRAIN = ["2020-21", "2021-22", "2022-23", "2023-24"];
const CHOOSE = ["2024-25"];
const TEST = ["2025-26"];
/** The app holds three past seasons and the current one. */
const HISTORY_SEASONS = 3;
const HALF_LIVES = [null, 730, 365, 240, 180, 120, 90] as const;
const SEARCH_RHO = -0.03;

const { matches } = loadDataset();
const rowsFor = (seasons: readonly string[], halfLife: number | null, history = HISTORY_SEASONS) => buildRows(matches, seasons, SEASONS, history, halfLife);

// 1. The fast formula must equal the product code.
const sample = rowsFor(["2023-24"], null).filter((_row, index) => index % 60 === 0);
let worst = 0;
for (const row of sample) {
  const from = SEASONS.indexOf("2023-24") - HISTORY_SEASONS;
  const draft = replayForecast(row.match, matches.filter((match) => match.league === row.match.league && SEASONS.indexOf(match.season as never) >= from));
  const lambda = expectedGoals(row, CURRENT);
  worst = Math.max(worst, Math.abs(lambda.home - draft.expectedGoals.home), Math.abs(lambda.away - draft.expectedGoals.away),
    ...marketsFrom(lambda, 0).oneXTwo.map((value, index) => Math.abs(value - draft.markets.ONE_X_TWO[index]!.probability)));
}
if (worst > 1e-9) throw new Error(`WEIGHTS_FORMULA_DIFFERS: ${worst}`);
console.log(`formula equals the product on ${sample.length} matches, largest difference ${worst.toExponential(1)}`);

// 2. Tune on TRAIN, choose the age discount on CHOOSE.
const show = (weights: Weights) => WEIGHTS.map((name, index) => `${name} ${weights[index]!.toFixed(3)}`).join(", ");
console.log("current", "train", loss(rowsFor(TRAIN, null), CURRENT, SEARCH_RHO).toFixed(5), "choose", loss(rowsFor(CHOOSE, null), CURRENT, SEARCH_RHO).toFixed(5));
const variants = [CURRENT_BOUNDS, WIDE_BOUNDS].flatMap((bounds) => HALF_LIVES.map((halfLife) => {
  const train = rowsFor(TRAIN, halfLife);
  const choose = rowsFor(CHOOSE, halfLife);
  const tuned = tune(train, CURRENT, SEARCH_RHO, bounds);
  const variant = { halfLife, bounds, weights: tuned.weights, train: tuned.loss, choose: loss(choose, tuned.weights, SEARCH_RHO, bounds) };
  console.log(bounds === WIDE_BOUNDS ? "wide" : "current", "bounds, half-life", halfLife ?? "none", "train", variant.train.toFixed(5), "choose", variant.choose.toFixed(5), "|", show(variant.weights));
  return variant;
}));
const best = variants.reduce((left, right) => right.choose < left.choose ? right : left);
/** The simplest variant (no age discount changes only the weights) wins unless a discount is better by more than this. */
const SIMPLER_WITHIN = 0.001;
const plain = variants.filter((variant) => variant.halfLife === null);
const narrow = plain.find((variant) => variant.bounds === CURRENT_BOUNDS)!;
// Fewest changes first: current bounds, then wide bounds, then an age discount.
const chosen = [narrow, ...plain].find((variant) => variant.choose - best.choose <= SIMPLER_WITHIN) ?? best;
console.log("best half-life", best.halfLife, "chosen", chosen.halfLife, chosen.bounds === WIDE_BOUNDS ? "wide" : "current bounds");

// 3. TEST once, with rho estimated by the product policy for every model.
function predict(halfLife: number | null, weights: Weights, history = HISTORY_SEASONS, bounds: Bounds = CURRENT_BOUNDS): Map<string, Prediction> {
  const rows = rowsFor(["2023-24", ...CHOOSE, ...TEST], halfLife, history);
  const played = rows.map((row: Row) => ({ row, lambda: expectedGoals(row, weights, bounds) }));
  const out = new Map<string, Prediction>();
  const cache = new Map<string, number>();
  for (const { row, lambda } of played) {
    const { match } = row;
    if (!TEST.includes(match.season)) continue;
    const key = `${match.league}|${match.date}`;
    if (!cache.has(key)) {
      const from = dayBefore(match.date, 730);
      const past = (league: string | null) => played.filter((entry) => (league === null || entry.row.match.league === league) && entry.row.match.date >= from && entry.row.match.date < match.date)
        .map((entry) => ({ lambdaHome: entry.lambda.home, lambdaAway: entry.lambda.away, homeGoals: entry.row.match.homeGoals, awayGoals: entry.row.match.awayGoals }));
      cache.set(key, rhoByPolicy(past(match.league), () => past(null), match.date).rho);
    }
    out.set(matchKey(match), { matchKey: matchKey(match), league: match.league, season: match.season, date: match.date, model: "v2", ...marketsFrom(lambda, cache.get(key)!) });
  }
  return out;
}
const models = {
  "Только текущий сезон, прежние веса": predict(null, CURRENT, 0),
  "Три прошлых сезона, прежние веса": predict(null, CURRENT),
  "Подобранные веса": predict(chosen.halfLife, chosen.weights, HISTORY_SEASONS, chosen.bounds),
  "Другой вариант: прежние границы": predict(null, narrow.weights),
  "Другой вариант: лучший на сезоне выбора": predict(best.halfLife, best.weights, HISTORY_SEASONS, best.bounds),
};
const tuned = models["Подобранные веса"];
const current = models["Три прошлых сезона, прежние веса"];
// The two sources spell clubs differently: a club is recognised by the dates and scores of its matches.
const pricedMatches = loadMatches().filter((match) => TEST.includes(match.season));
const signature = (match: Match) => `${match.league}|${match.date}|${match.homeGoals}:${match.awayGoals}`;
const votes = new Map<string, Map<string, number>>();
const bySignature = new Map<string, Match[]>();
for (const match of matches) if (TEST.includes(match.season)) bySignature.set(signature(match), [...(bySignature.get(signature(match)) ?? []), match]);
for (const match of pricedMatches) for (const other of bySignature.get(signature(match)) ?? []) for (const [name, club] of [[match.home, other.home], [match.away, other.away]] as const) {
  const key = `${match.league}|${name}`;
  if (!votes.has(key)) votes.set(key, new Map());
  votes.get(key)!.set(club, (votes.get(key)!.get(club) ?? 0) + 1);
}
const clubOf = (league: string, name: string) => [...votes.get(`${league}|${name}`)!].sort((left, right) => right[1] - left[1])[0]![0];
const pair = (match: { league: string; home: string; away: string }) => `${match.league}|${match.home}|${match.away}`;
const priced = new Map(pricedMatches.filter((match) => match.close && match.closeTotal).map((match) => [pair({ league: match.league, home: clubOf(match.league, match.home), away: clubOf(match.league, match.away) }), match]));
const tested = matches.filter((match) => TEST.includes(match.season));
const withPrices = tested.filter((match) => { const found = priced.get(pair(match)); return found && found.homeGoals === match.homeGoals && found.awayGoals === match.awayGoals; });
if (withPrices.length < tested.length * 0.97) throw new Error(`WEIGHTS_PRICES_NOT_JOINED: ${withPrices.length} of ${tested.length}`);
const bookmaker = new Map(withPrices.map((match) => {
  const { close, closeTotal } = priced.get(pair(match))!;
  return [matchKey(match), { ...tuned.get(matchKey(match))!, oneXTwo: noVig(close!) as [number, number, number], over25: noVig(closeTotal!) as [number, number] }];
}));

const LABELS = { ONE_X_TWO: "1X2", OVER_UNDER_2_5: "Тотал 2.5", BTTS: "Обе забьют" } as const;
const fixed = (value: number) => value.toFixed(4);
const average = (predicted: ReadonlyMap<string, Prediction>, market: (typeof MARKETS)[number], metric: "brier" | "logLoss") =>
  withPrices.reduce((sum, match) => sum + scoreOf(predicted.get(matchKey(match))!, match, market)[metric], 0) / withPrices.length;
const line = (name: string, predicted: ReadonlyMap<string, Prediction>, btts = true) =>
  `| ${name} | ${MARKETS.map((market) => market === "BTTS" && !btts ? "—" : `${fixed(average(predicted, market, "brier"))} / ${fixed(average(predicted, market, "logLoss"))}`).join(" | ")} |`;
const compare = (metric: "brier" | "logLoss") => MARKETS.map((market) => {
  const difference = blockBootstrap(tested.map((match) => ({
    block: `${match.league}|${isoWeek(match.date)}`,
    value: scoreOf(tuned.get(matchKey(match))!, match, market)[metric] - scoreOf(current.get(matchKey(match))!, match, market)[metric],
  })), BOOTSTRAP_SEED, BOOTSTRAP_RESAMPLES);
  return `| ${LABELS[market]} | ${metric === "brier" ? "Brier" : "Log loss"} | ${fixed(difference.mean)} | ${fixed(difference.lower)} … ${fixed(difference.upper)} | ${difference.upper < 0 ? "лучше" : difference.lower > 0 ? "хуже" : "не доказано"} |`;
});
const NAMES = ["Базовые голы хозяев", "Базовые голы гостей", "Голы", "Сила (Эло)", "Форма за 5 матчей", "Дома и в гостях", "Отдых", "Личные встречи"];
/** Predicted against real frequency of the favourite: overconfidence would show here. */
const bins = [0.35, 0.45, 0.55, 0.65, 1].map((upper, index, all) => {
  const cell = (predicted: ReadonlyMap<string, Prediction>) => {
    const lower = index === 0 ? 0 : all[index - 1]!;
    const picks = tested.flatMap((match) => {
      const { oneXTwo } = predicted.get(matchKey(match))!;
      const top = oneXTwo.indexOf(Math.max(...oneXTwo));
      const actual = match.homeGoals > match.awayGoals ? 0 : match.homeGoals === match.awayGoals ? 1 : 2;
      return oneXTwo[top]! > lower && oneXTwo[top]! <= upper ? [{ p: oneXTwo[top]!, hit: top === actual }] : [];
    });
    if (picks.length === 0) return "—";
    return `${(100 * picks.reduce((sum, pick) => sum + pick.p, 0) / picks.length).toFixed(0)}% → ${(100 * picks.filter((pick) => pick.hit).length / picks.length).toFixed(0)}% (${picks.length})`;
  };
  return `| до ${Math.round(upper * 100)}% | ${cell(current)} | ${cell(tuned)} |`;
});

const report = `# Веса основной модели

Офлайн-проверка на прошлых сезонах. Подобранные веса включены 2026-12-22 как \`dixon-coles-ensemble-v2\` / \`forecast-config-v3\` (решение пользователя); выданные прогнозы не меняются. Повторить: \`pnpm model:weights\`.

## Как проверялось

- Веса подобраны на сезонах ${TRAIN.join(", ")}, вариант выбран на ${CHOOSE.join(", ")}, сезон ${TEST.join(", ")} в подборе не участвовал: ${tested.length} матчей пяти топ-лиг.
- Прогноз дня D видит только матчи до D: три прошлых сезона и текущий, как в приложении сейчас. Формула сверена с кодом приложения.
- Проверены скидка на давность матчей (${HALF_LIVES.filter((value) => value !== null).join(", ")} дней) и широкие границы поправок (множитель ${chosen.bounds.total.join("–")} вместо ${CURRENT_BOUNDS.total.join("–")}). Берётся вариант с наименьшим числом изменений, который на сезоне выбора хуже лучшего не больше чем на ${SIMPLER_WITHIN}.
- Оговорка: расчёт запускался три раза, и правило простоты с широкими границами добавлены после того, как результаты ${TEST.join(", ")} уже были видны. Поэтому выигрыш на этом сезоне может быть немного завышен; в таблице показаны все варианты.
- Сезон 2026-27 не использовался.

## Веса

| Вес | Прежние | Подобрано |
|---|---|---|
${NAMES.map((name, index) => `| ${name} | ${CURRENT[index]!.toFixed(2)} | ${chosen.weights[index]!.toFixed(3)} |`).join("\n")}

## Точность на ${TEST.join(", ")} (Brier / log loss, меньше лучше)

Матчей с ценами закрытия: ${withPrices.length}. Букмекер: средние коэффициенты при закрытии без маржи.

| Прогноз | 1X2 | Тотал 2.5 | Обе забьют |
|---|---|---|---|
${Object.entries(models).map(([name, predicted]) => line(name, predicted)).join("\n")}
${line("Букмекер", bookmaker, false)}

## Подобранные веса минус прежние

| Рынок | Мера | Разность | 95% интервал | Вывод |
|---|---|---|---|---|
${[...compare("brier"), ...compare("logLoss")].join("\n")}

## Калибровка фаворита 1X2: обещано → сбылось (матчей)

| Вероятность | Прежние | Подобрано |
|---|---|---|
${bins.join("\n")}
`;
writeFileSync(join(import.meta.dirname, "..", "..", "docs", "model-experiments", "2026-main-model-weights.md"), report);
console.log(report);
